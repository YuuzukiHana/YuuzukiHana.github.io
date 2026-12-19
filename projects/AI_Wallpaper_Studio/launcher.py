"""Console-free, detached Windows launchers for desktop AI clients.

Supports:
- gpt         : Windows ChatGPT (MSIX OpenAI.Codex) with local Work proxy + CDP 9222
- gemini      : Edge app-mode Gemini window with dedicated profile + CDP 9223
- antigravity : Windows Antigravity desktop (Electron) with CDP 9224
- dsh         : Local DeepSeek Harness web server (with V8 compile cache) + Edge app-mode CDP 9225
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

from aiohttp import ClientSession, CookieJar

if sys.platform.startswith("win"):
    import ctypes
    import winreg

DETACHED_PROCESS = 0x00000008
CREATE_NEW_PROCESS_GROUP = 0x00000200
CREATE_BREAKAWAY_FROM_JOB = 0x01000000
CREATE_NO_WINDOW = 0x08000000


def spawn_detached(
    exe: str,
    args: List[str],
    cwd: Optional[str] = None,
    env: Optional[Dict[str, str]] = None,
    *,
    no_window: bool = False,
    stdout_file: Optional[Any] = None,
    stderr_file: Optional[Any] = None,
) -> subprocess.Popen:
    """Spawn a process completely detached from any console or parent lifecycle."""
    cmd = [exe, *args]
    stdout_target = stdout_file if stdout_file is not None else subprocess.DEVNULL
    stderr_target = stderr_file if stderr_file is not None else subprocess.DEVNULL
    base_flags = (CREATE_NO_WINDOW if no_window else DETACHED_PROCESS) | CREATE_NEW_PROCESS_GROUP

    if sys.platform.startswith("win"):
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        si.wShowWindow = 0 if no_window else 1  # SW_HIDE vs SW_SHOWNORMAL
        for flags in (base_flags | CREATE_BREAKAWAY_FROM_JOB, base_flags):
            try:
                return subprocess.Popen(
                    cmd,
                    cwd=cwd,
                    env=env,
                    stdin=subprocess.DEVNULL,
                    stdout=stdout_target,
                    stderr=stderr_target,
                    startupinfo=si,
                    creationflags=flags,
                    close_fds=True,
                )
            except PermissionError:
                continue
    return subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=stdout_target,
        stderr=stderr_target,
        close_fds=True,
    )


def _run_hidden_ps(script: str, timeout: float = 12.0) -> Tuple[int, str]:
    """Run a short PowerShell snippet completely hidden with UTF-8 stdout."""
    ps = os.path.join(
        os.environ.get("SystemRoot", r"C:\Windows"),
        r"System32\WindowsPowerShell\v1.0\powershell.exe",
    )
    wrapped = "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)\n" + script
    proc = subprocess.run(
        [ps, "-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", wrapped],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        creationflags=CREATE_NO_WINDOW if sys.platform.startswith("win") else 0,
    )
    return proc.returncode, (proc.stdout or "").strip()


def _get_live_pids(proc_name: str) -> List[int]:
    """Return PIDs of live processes with Threads.Count > 0 (ignoring 0-thread Windows zombies)."""
    safe_name = proc_name.replace("'", "''")
    rc, out = _run_hidden_ps(
        f"@(Get-Process -Name '{safe_name}' -ErrorAction SilentlyContinue | "
        f"Where-Object {{ try {{ $_.Threads.Count -gt 0 }} catch {{ $false }} }} | "
        f"Select-Object -ExpandProperty Id) -join ','"
    )
    if rc != 0 or not out:
        return []
    pids: List[int] = []
    for tok in out.split(","):
        tok = tok.strip()
        if tok.isdigit():
            pids.append(int(tok))
    return pids


def _activate_windows_by_name(proc_name: str) -> bool:
    """Restore and bring any visible/minimized top-level window of proc_name to foreground."""
    if not sys.platform.startswith("win"):
        return False
    pids = set(_get_live_pids(proc_name))
    if not pids:
        return False
    try:
        user32 = ctypes.windll.user32
        SW_RESTORE = 9
        SW_SHOW = 5
        found_hwnds: List[int] = []

        @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
        def enum_cb(hwnd, _lparam):
            pid = ctypes.c_ulong()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            if pid.value in pids and user32.GetWindow(hwnd, 4) == 0:  # GW_OWNER == 0
                length = user32.GetWindowTextLengthW(hwnd)
                if length > 0:
                    found_hwnds.append(int(hwnd))
            return True

        user32.EnumWindows(enum_cb, 0)
        for hwnd in found_hwnds:
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, SW_RESTORE)
            else:
                user32.ShowWindow(hwnd, SW_SHOW)
            user32.SetForegroundWindow(hwnd)
        return bool(found_hwnds)
    except Exception:
        return False


def _stop_live_processes(proc_name: str, extra_orphan_root: Optional[str] = None) -> Tuple[bool, str]:
    """Gracefully close live processes first, then force-stop remaining tray/helper ones."""
    safe_name = proc_name.replace("'", "''")
    orphan_block = ""
    if extra_orphan_root:
        esc_root = extra_orphan_root.replace("'", "''")
        orphan_block = f"""
Start-Sleep -Milliseconds 1000
$esc = [Regex]::Escape('{esc_root}')
$orphans = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {{
    $_.ThreadCount -gt 0 -and
    $_.Name -in @('codex.exe','codex-code-mode-host.exe','codex-computer-use-swift.exe') -and
    $_.ExecutablePath -match "^$esc"
}})
foreach ($o in $orphans) {{
    try {{ Stop-Process -Id $o.ProcessId -Force -ErrorAction SilentlyContinue }} catch {{}}
}}
if ($orphans.Count) {{ Start-Sleep -Milliseconds 600 }}
"""
    ps_script = f"""
function Get-Live {{
    @(Get-Process -Name '{safe_name}' -ErrorAction SilentlyContinue |
      Where-Object {{ try {{ $_.Threads.Count -gt 0 }} catch {{ $false }} }})
}}
$procs = Get-Live
if (!$procs.Count) {{ Write-Output 'NONE'; exit 0 }}
foreach ($p in $procs) {{
    try {{ if ($p.MainWindowHandle -ne [IntPtr]::Zero) {{ [void]$p.CloseMainWindow() }} }} catch {{}}
}}
for ($i = 0; $i -lt 6; $i++) {{
    Start-Sleep -Milliseconds 450
    if (!(Get-Live).Count) {{ break }}
}}
$rem = Get-Live
if ($rem.Count) {{
    $rem | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
}}
$rem = Get-Live
if ($rem.Count) {{
    foreach ($p in $rem) {{
        & taskkill.exe /F /T /PID $p.Id 2>$null | Out-Null
    }}
}}
for ($i = 0; $i -lt 16; $i++) {{
    if (!(Get-Live).Count) {{ break }}
    Start-Sleep -Milliseconds 400
}}
if ((Get-Live).Count) {{ Write-Output 'FAILED'; exit 1 }}
{orphan_block}
Write-Output 'STOPPED'
"""
    rc, out = _run_hidden_ps(ps_script, timeout=30.0)
    if rc != 0 or "FAILED" in out:
        return False, f"无法自动结束现有 {proc_name} 进程（可能以管理员权限运行），请先从系统托盘手动退出后重试。"
    return True, out


def _is_port_listening(port: int) -> bool:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(0.4)
    try:
        return s.connect_ex(("127.0.0.1", port)) == 0
    finally:
        s.close()


def _find_edge_exe() -> Optional[str]:
    candidates = [
        os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), r"Microsoft\Edge\Application\msedge.exe"),
        os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), r"Microsoft\Edge\Application\msedge.exe"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), r"Microsoft\Edge\Application\msedge.exe"),
    ]
    for p in candidates:
        if p and Path(p).exists():
            return p
    return shutil.which("msedge")


def _find_antigravity_exe() -> Optional[str]:
    candidates = [
        os.path.join(os.environ.get("LOCALAPPDATA", ""), r"Programs\antigravity\Antigravity.exe"),
        os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), r"Antigravity\Antigravity.exe"),
        os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), r"Antigravity\Antigravity.exe"),
    ]
    for p in candidates:
        if p and Path(p).exists():
            return p
    return None


def _get_work_proxy_env() -> Tuple[Optional[Dict[str, str]], str]:
    """Read Windows HKCU system proxy (127.0.0.1:<port>) for ChatGPT Work local executor."""
    if not sys.platform.startswith("win"):
        return os.environ.copy(), ""
    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
        ) as key:
            proxy_enable, _ = winreg.QueryValueEx(key, "ProxyEnable")
            proxy_server, _ = winreg.QueryValueEx(key, "ProxyServer")
    except Exception:
        return None, "无法读取 Windows 系统代理设置，请确认本机代理已开启。"

    if not proxy_enable or not isinstance(proxy_server, str):
        return None, "请先开启本机系统代理（127.0.0.1 端口模式），以保证 ChatGPT Work 正常连接。"
    m = re.match(r"^127\.0\.0\.1:(\d{1,5})$", proxy_server.strip())
    if not m:
        return None, f"当前系统代理（{proxy_server}）不是 127.0.0.1:端口 模式，请先开启本机代理软件。"

    port = int(m.group(1))
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(2.0)
    try:
        if s.connect_ex(("127.0.0.1", port)) != 0:
            return None, f"本机代理 127.0.0.1:{port} 未就绪，请先启动代理软件。"
    finally:
        s.close()

    proxy_url = f"http://127.0.0.1:{port}"
    env = os.environ.copy()
    env["HTTPS_PROXY"] = proxy_url
    env["HTTP_PROXY"] = proxy_url
    env["NODE_USE_ENV_PROXY"] = "1"
    existing_no = [x.strip() for x in env.get("NO_PROXY", "").split(",") if x.strip()]
    for host in ("localhost", "127.0.0.1", "::1", "[::1]"):
        if host not in existing_no:
            existing_no.append(host)
    env["NO_PROXY"] = ",".join(existing_no)
    return env, proxy_url


def _get_chatgpt_pkg_info() -> Tuple[Optional[Dict[str, str]], str]:
    alias_path = os.path.join(
        os.environ.get("LOCALAPPDATA", ""),
        r"Microsoft\WindowsApps\chatgpt-desktop.exe",
    )
    if not Path(alias_path).exists():
        return None, "未找到 chatgpt-desktop.exe，请在 Windows 应用执行别名中启用它。"
    rc, out = _run_hidden_ps(
        "$pkg = Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1; "
        "if ($pkg) { @{InstallLocation=$pkg.InstallLocation; PackageFamilyName=$pkg.PackageFamilyName; Version=[string]$pkg.Version} | ConvertTo-Json -Compress }"
    )
    if rc != 0 or not out:
        return None, "未找到 ChatGPT (OpenAI.Codex) 安装包。"
    try:
        info = json.loads(out)
        info["AliasPath"] = alias_path
        info["ExePath"] = os.path.join(info["InstallLocation"], r"app\ChatGPT.exe")
        return info, ""
    except Exception as exc:
        return None, f"解析 ChatGPT 安装信息失败: {exc}"


def _check_chatgpt_work_state(pkg_info: Dict[str, str]) -> str:
    """Check whether ChatGPT's live main process has connected its Local Work executor.

    Returns ASCII token: 'CONNECTED', 'DISCONNECTED', 'PENDING', or 'STOPPED'.
    """
    esc_exe = pkg_info["ExePath"].replace("'", "''")
    script = (
        "$main = Get-CimInstance Win32_Process -Filter \"Name='ChatGPT.exe'\" -ErrorAction SilentlyContinue | "
        f"Where-Object {{ $_.ThreadCount -gt 0 -and (!$_.ExecutablePath -or $_.ExecutablePath -eq '{esc_exe}') -and (!$_.CommandLine -or $_.CommandLine -notmatch ' --type=') }} | "
        "Select-Object -First 1; "
        "if ($main) { Write-Output ($main.ProcessId.ToString() + '|' + $main.CreationDate.ToUniversalTime().ToString('yyyy/MM/dd') + '|' + [int][DateTimeOffset]::new($main.CreationDate).ToUnixTimeSeconds()) }"
    )
    rc, out = _run_hidden_ps(script, timeout=8.0)
    if rc != 0 or not out or "|" not in out:
        return "STOPPED"
    parts = out.splitlines()[-1].strip().split("|")
    main_pid = parts[0]
    created_day = parts[1].replace("/", os.sep)
    created_ts = int(parts[2]) if len(parts) > 2 and parts[2].isdigit() else 0

    local_app = Path(os.environ.get("LOCALAPPDATA", ""))
    pfn = pkg_info["PackageFamilyName"]
    log_roots = [
        local_app / "Packages" / pfn / "LocalCache" / "Local" / "Codex" / "Logs",
        local_app / "Codex" / "Logs",
    ]
    today_day = time.strftime(f"%Y{os.sep}%m{os.sep}%d", time.gmtime())
    days = list(dict.fromkeys([today_day, created_day]))
    pat = re.compile(
        r"\[tpp-local-executor\] Local Work executor (connected to rendezvous|rendezvous unavailable|exited|spawned|connection observation connectedMs=)"
    )

    found_line = ""
    for root in log_roots:
        for day in days:
            d = root / day
            if not d.exists():
                continue
            candidates = sorted(
                d.glob(f"codex-desktop-*-{main_pid}-t0-*.log"),
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            )
            for f in candidates:
                try:
                    if created_ts and f.stat().st_mtime < created_ts - 3:
                        continue
                    # Read tail 256 KB in pure Python (instant!)
                    with open(f, "rb") as fp:
                        fp.seek(0, os.SEEK_END)
                        size = fp.tell()
                        fp.seek(max(0, size - 262144))
                        chunk = fp.read().decode("utf-8", errors="ignore")
                    matches = [ln for ln in chunk.splitlines() if pat.search(ln)]
                    if matches:
                        last = matches[-1]
                        if last > found_line:
                            found_line = last
                        break
                except Exception:
                    continue

    if re.search(r"connected to rendezvous|connectedMs=[1-9]", found_line):
        return "CONNECTED"
    if re.search(r"rendezvous unavailable|connectedMs=0\b|executor exited", found_line):
        return "DISCONNECTED"
    return "PENDING"


WORK_STATE_LABELS = {
    "CONNECTED": "已连接",
    "DISCONNECTED": "尚未连通",
    "PENDING": "等待连接记录",
    "STOPPED": "未启动",
}


async def _cdp_has_target(port: int, predicate: Callable[[Dict[str, Any]], bool]) -> bool:
    try:
        async with ClientSession(trust_env=False) as session:
            async with session.get(f"http://127.0.0.1:{port}/json", timeout=2) as resp:
                if resp.status != 200:
                    return False
                items = await resp.json()
                return any(predicate(t) for t in items)
    except Exception:
        return False


def _is_chatgpt_cdp(t: Dict[str, Any]) -> bool:
    url = str(t.get("url") or "")
    return bool(t.get("webSocketDebuggerUrl")) and url.startswith("app://")


def _is_gemini_cdp(t: Dict[str, Any]) -> bool:
    url = str(t.get("url") or "")
    return bool(t.get("webSocketDebuggerUrl")) and "gemini.google.com" in url and "/api/" not in url


def _is_antigravity_cdp(t: Dict[str, Any], studio_port: int) -> bool:
    if t.get("type") not in (None, "", "page"):
        return False
    url = str(t.get("url") or "")
    if not t.get("webSocketDebuggerUrl") or "/api/" in url:
        return False
    parsed = urllib.parse.urlparse(url)
    return (
        parsed.scheme in ("http", "https")
        and parsed.hostname in ("127.0.0.1", "localhost")
        and parsed.port != studio_port
    )


def _is_dsh_cdp(t: Dict[str, Any]) -> bool:
    if t.get("type") not in (None, "", "page"):
        return False
    url = str(t.get("url") or "")
    if not t.get("webSocketDebuggerUrl"):
        return False
    parsed = urllib.parse.urlparse(url)
    return parsed.scheme in ("http", "https") and parsed.hostname in ("127.0.0.1", "localhost") and parsed.port == 3080


async def _check_dsh_http_ok(url: str) -> bool:
    try:
        jar = CookieJar(unsafe=True)
        async with ClientSession(cookie_jar=jar, trust_env=False) as session:
            async with session.get(url, timeout=2.5) as resp:
                return resp.status == 200
    except Exception:
        return False


def _read_dsh_url(runtime_dir: Path) -> Optional[str]:
    for fname in ("startup.log", "server-errors.log"):
        p = runtime_dir / fname
        if not p.exists():
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="ignore")
            matches = re.findall(r"dsh web:\s*(http://127\.0\.0\.1:3080/\S+)", text)
            if matches:
                return matches[-1]
        except Exception:
            continue
    return None


def _find_dsh_dir() -> Optional[Path]:
    candidates = [
        Path(r"D:\AI-Work\Codex\2026-12-03\new-chat-2\outputs\DeepSeek-Harness"),
        Path(os.environ.get("USERPROFILE", "")) / r"Documents\Codex\2026-12-03\new-chat-2\outputs\DeepSeek-Harness",
    ]
    for p in candidates:
        if (p / "node_modules" / "@deepseek-ai" / "dsh" / "lib" / "bin.js").exists():
            return p
    return None


def _find_node_exe() -> Optional[str]:
    for p in (r"D:\node.exe", shutil.which("node"), shutil.which("node.exe")):
        if p and Path(p).exists():
            return str(p)
    return None


async def launch_chatgpt(
    inject_port_cb: Callable[[int], Awaitable[Dict[str, Any]]],
    cdp_port: int = 9222,
) -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    env, proxy_info = await loop.run_in_executor(None, _get_work_proxy_env)
    if env is None:
        return {"ok": False, "message": proxy_info}

    pkg_info, err = await loop.run_in_executor(None, _get_chatgpt_pkg_info)
    if pkg_info is None:
        return {"ok": False, "message": err}

    live_pids = await loop.run_in_executor(None, _get_live_pids, "ChatGPT")
    cdp_ready = await _cdp_has_target(cdp_port, _is_chatgpt_cdp)
    work_state = await loop.run_in_executor(None, _check_chatgpt_work_state, pkg_info) if live_pids else "STOPPED"

    if live_pids and cdp_ready and work_state == "CONNECTED":
        # Already healthy: wake/bring existing window to front (even from tray) without killing Work!
        spawn_detached(pkg_info["AliasPath"], [], cwd=str(Path(pkg_info["ExePath"]).parent), env=env)
        await loop.run_in_executor(None, _activate_windows_by_name, "ChatGPT")
        inj = await inject_port_cb(cdp_port)
        inj_note = "壁纸已同步" if inj.get("ok") else "壁纸待注入"
        return {
            "ok": True,
            "message": f"ChatGPT 已唤醒到前台（代理 {proxy_info} · CDP {cdp_port} 就绪 · Work 已连接 · {inj_note}）",
        }

    if live_pids:
        ok_stop, stop_msg = await loop.run_in_executor(
            None, _stop_live_processes, "ChatGPT", pkg_info["InstallLocation"]
        )
        if not ok_stop:
            return {"ok": False, "message": stop_msg}
        for _ in range(10):
            if not _is_port_listening(cdp_port):
                break
            await asyncio.sleep(0.4)

    if _is_port_listening(cdp_port):
        return {"ok": False, "message": f"端口 {cdp_port} 正被其他程序占用，请先释放后再试。"}

    spawn_detached(
        pkg_info["AliasPath"],
        [f"--remote-debugging-address=127.0.0.1", f"--remote-debugging-port={cdp_port}"],
        cwd=str(Path(pkg_info["ExePath"]).parent),
        env=env,
    )

    deadline = time.time() + 55.0
    injected = False
    while time.time() < deadline:
        await asyncio.sleep(1.5)
        if not cdp_ready:
            cdp_ready = await _cdp_has_target(cdp_port, _is_chatgpt_cdp)
        if cdp_ready and not injected:
            inj = await inject_port_cb(cdp_port)
            injected = bool(inj.get("ok"))
        work_state = await loop.run_in_executor(None, _check_chatgpt_work_state, pkg_info)
        if cdp_ready and work_state == "CONNECTED":
            break

    if cdp_ready and not injected:
        inj = await inject_port_cb(cdp_port)
        injected = bool(inj.get("ok"))

    await loop.run_in_executor(None, _activate_windows_by_name, "ChatGPT")
    work_label = WORK_STATE_LABELS.get(work_state, work_state)
    if cdp_ready and work_state == "CONNECTED":
        return {
            "ok": True,
            "message": f"ChatGPT 已启动（代理 {proxy_info} · CDP {cdp_port} 就绪 · Work 已连接 · {'壁纸已注入' if injected else '可点击注入'}）",
        }
    if cdp_ready:
        return {
            "ok": True,
            "message": f"ChatGPT 已启动且 CDP {cdp_port} 就绪（Work 当前状态：{work_label}，请稍候或在客户端内查看）",
        }
    return {"ok": False, "message": f"ChatGPT 启动超时（CDP {cdp_port} 未就绪，Work：{work_label}）"}


async def launch_gemini(
    inject_port_cb: Callable[[int], Awaitable[Dict[str, Any]]],
    cdp_port: int = 9223,
) -> Dict[str, Any]:
    edge = _find_edge_exe()
    if not edge:
        return {"ok": False, "message": "未找到 Microsoft Edge，请先安装 Edge。"}

    profile = Path(os.environ.get("LOCALAPPDATA", "")) / "AI_Wallpaper_Studio" / "edge-gemini-profile"
    profile.mkdir(parents=True, exist_ok=True)

    spawn_detached(
        edge,
        [
            "--remote-debugging-address=127.0.0.1",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={profile}",
            "--no-first-run",
            "--no-default-browser-check",
            "--app=https://gemini.google.com/app",
        ],
    )

    deadline = time.time() + 22.0
    ready = False
    while time.time() < deadline:
        await asyncio.sleep(0.8)
        if await _cdp_has_target(cdp_port, _is_gemini_cdp):
            ready = True
            break

    if ready:
        inj = await inject_port_cb(cdp_port)
        return {
            "ok": True,
            "message": f"Gemini 独立窗口已打开（CDP {cdp_port} 就绪 · {'壁纸已注入' if inj.get('ok') else '等待登录/加载'}）",
        }
    return {"ok": True, "message": f"已启动 Gemini 窗口；若首次使用请先登录 Google 账号后点「注入客户端 (CDP)」。"}


async def launch_antigravity(
    inject_port_cb: Callable[[int], Awaitable[Dict[str, Any]]],
    cdp_port: int = 9224,
    studio_port: int = 23333,
) -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    exe = _find_antigravity_exe()
    if not exe:
        return {"ok": False, "message": "未找到 Antigravity.exe，请确认已安装 Antigravity。"}

    live_pids = await loop.run_in_executor(None, _get_live_pids, "Antigravity")
    cdp_ready = await _cdp_has_target(cdp_port, lambda t: _is_antigravity_cdp(t, studio_port))

    if live_pids and cdp_ready:
        spawn_detached(exe, [], cwd=str(Path(exe).parent))
        await loop.run_in_executor(None, _activate_windows_by_name, "Antigravity")
        inj = await inject_port_cb(cdp_port)
        return {
            "ok": True,
            "message": f"Antigravity 已唤醒到前台（CDP {cdp_port} 就绪 · {'壁纸已同步' if inj.get('ok') else '可点击注入'}）",
        }

    if live_pids:
        ok_stop, stop_msg = await loop.run_in_executor(None, _stop_live_processes, "Antigravity", None)
        if not ok_stop:
            return {"ok": False, "message": stop_msg}
        for _ in range(10):
            if not _is_port_listening(cdp_port):
                break
            await asyncio.sleep(0.4)

    if _is_port_listening(cdp_port):
        return {"ok": False, "message": f"端口 {cdp_port} 正被其他程序占用，请先释放后再试。"}

    spawn_detached(
        exe,
        ["--remote-debugging-address=127.0.0.1", f"--remote-debugging-port={cdp_port}"],
        cwd=str(Path(exe).parent),
    )

    deadline = time.time() + 45.0
    ready = False
    while time.time() < deadline:
        await asyncio.sleep(1.0)
        if await _cdp_has_target(cdp_port, lambda t: _is_antigravity_cdp(t, studio_port)):
            ready = True
            break

    if ready:
        inj = await inject_port_cb(cdp_port)
        return {
            "ok": True,
            "message": f"Antigravity 已启动（CDP {cdp_port} 就绪 · {'壁纸已注入' if inj.get('ok') else '可点击注入'}）",
        }
    return {"ok": False, "message": f"Antigravity 启动超时，未检测到 CDP {cdp_port} 主窗口。"}


async def launch_dsh(
    inject_port_cb: Callable[[int], Awaitable[Dict[str, Any]]],
    cdp_port: int = 9225,
) -> Dict[str, Any]:
    dsh_dir = _find_dsh_dir()
    if not dsh_dir:
        return {"ok": False, "message": "未找到本地 DeepSeek Harness 目录。"}
    edge = _find_edge_exe()
    if not edge:
        return {"ok": False, "message": "未找到 Microsoft Edge，无法打开 DeepSeek Harness 窗口。"}

    runtime_dir = Path(os.environ.get("LOCALAPPDATA", "")) / "DeepSeek-Harness-Local"
    profile_dir = runtime_dir / "profile"
    cache_dir = runtime_dir / "node-compile-cache"
    workspace_dir = Path(os.environ.get("USERPROFILE", "")) / "Documents" / "DeepSeek Workspace"
    for d in (runtime_dir, profile_dir, cache_dir, workspace_dir):
        d.mkdir(parents=True, exist_ok=True)

    url = _read_dsh_url(runtime_dir)
    if not (url and await _check_dsh_http_ok(url)):
        node = _find_node_exe()
        if not node:
            return {"ok": False, "message": "未找到 node.exe，无法启动 DeepSeek Harness 服务。"}

        bin_js = dsh_dir / "node_modules" / "@deepseek-ai" / "dsh" / "lib" / "bin.js"
        patch_yml = dsh_dir / "long-read.yml"
        flush_hook = dsh_dir / "compile-cache-flush.mjs"

        env = os.environ.copy()
        env["DSH_HOME"] = str(profile_dir)
        env["DSH_LAUNCH_DIR"] = str(workspace_dir)
        env["NODE_COMPILE_CACHE"] = str(cache_dir)

        args: List[str] = []
        if flush_hook.exists():
            args.extend(["--import", flush_hook.as_uri()])
        args.extend([
            str(bin_js),
            "web",
            "--patch",
            str(patch_yml),
            "--host",
            "127.0.0.1",
            "--port",
            "3080",
            "--no-open",
        ])

        out_f = open(runtime_dir / "startup.log", "w", encoding="utf-8")
        err_f = open(runtime_dir / "server-errors.log", "w", encoding="utf-8")
        try:
            proc = spawn_detached(
                node,
                args,
                cwd=str(workspace_dir),
                env=env,
                no_window=True,
                stdout_file=out_f,
                stderr_file=err_f,
            )
            (runtime_dir / "child.pid").write_text(str(proc.pid), encoding="ascii")
        finally:
            out_f.close()
            err_f.close()

        url = None
        deadline = time.time() + 45.0
        while time.time() < deadline:
            await asyncio.sleep(0.35)
            candidate = _read_dsh_url(runtime_dir)
            if candidate and await _check_dsh_http_ok(candidate):
                url = candidate
                break

        if not url:
            return {"ok": False, "message": f"DeepSeek Harness 服务在 45 秒内未就绪，请检查 {runtime_dir / 'server-errors.log'}"}

    edge_profile = Path(os.environ.get("LOCALAPPDATA", "")) / "AI_Wallpaper_Studio" / "edge-dsh-profile"
    edge_profile.mkdir(parents=True, exist_ok=True)
    spawn_detached(
        edge,
        [
            "--remote-debugging-address=127.0.0.1",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={edge_profile}",
            "--no-first-run",
            "--no-default-browser-check",
            f"--app={url}",
        ],
    )

    deadline = time.time() + 18.0
    ready = False
    while time.time() < deadline:
        await asyncio.sleep(0.6)
        if await _cdp_has_target(cdp_port, _is_dsh_cdp):
            ready = True
            break

    if ready:
        inj = await inject_port_cb(cdp_port)
        return {
            "ok": True,
            "message": f"DeepSeek Harness 已启动（127.0.0.1:3080 · {'壁纸已注入' if inj.get('ok') else '可点击注入'}）",
        }
    return {"ok": True, "message": "DeepSeek Harness 窗口已打开（127.0.0.1:3080）。"}
