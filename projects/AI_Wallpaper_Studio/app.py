import asyncio
import hashlib
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path
from typing import Any, Dict, List, Optional

from aiohttp import ClientSession, WSMsgType, web

PORT = 23333
CDP_PORT = 9222
# The Windows ChatGPT client exposes CDP on 9222. Google's own Gemini desktop app
# refuses to start with any debugging switch, so Gemini runs as an Edge app-mode
# window on its own profile and gets a second port instead.
CDP_PORT_GEMINI = 9223
CDP_PORTS = (CDP_PORT, CDP_PORT_GEMINI)

VIDEO_EXTS = {".mp4", ".webm", ".mkv", ".mov"}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"}


def resource_path(rel: str) -> Path:
    """Path to bundled read-only resources (works in dev & PyInstaller --onefile)."""
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    return base / rel


def app_dir() -> Path:
    """Writable directory next to the executable (or script in dev)."""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def ensure_runtime_files() -> None:
    """On first launch of single-file EXE, extract editable config & browser extension."""
    root = app_dir()
    (root / "data" / "pixiv_cache").mkdir(parents=True, exist_ok=True)
    for folder in ("config", "extension"):
        dst = root / folder
        src = resource_path(folder)
        if not dst.exists() and src.exists():
            shutil.copytree(src, dst)


DEFAULT_SETTINGS: Dict[str, Any] = {
    "active_wallpaper": None,
    "scenes": {
        "web_gpt": True,
        "web_gemini": True,
        "desktop_gpt": True,
        "desktop_gemini": True,
    },
    "opacity": 0.85,
    "scrim_opacity": 0.25,
    "surface_blur": 8,
    "brightness": 100,
    "contrast": 100,
    "saturate": 100,
    "hue": 0,
    "blur": 0,
    "fit": "cover",
    "scale": 1.0,
    "pos_x": 50,
    "pos_y": 50,
    "playback_rate": 1.0,
    "paused": False,
}


class StudioState:
    def __init__(self) -> None:
        self.data_dir = app_dir() / "data"
        self.settings_file = self.data_dir / "settings.json"
        self.history_file = self.data_dir / "history.json"
        self.selectors_file = app_dir() / "config" / "selectors.json"
        self.settings: Dict[str, Any] = self._load_json(self.settings_file, DEFAULT_SETTINGS.copy())
        self.history: List[Dict[str, Any]] = self._load_json(self.history_file, [])
        self.selectors: Dict[str, Any] = self._load_json(self.selectors_file, {})
        self.ws_clients: Dict[web.WebSocketResponse, str] = {}
        self.allowed_files: Dict[str, Path] = {}
        self._rebuild_allowed_files()

    def _load_json(self, path: Path, default: Any) -> Any:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except Exception:
                return default
        return default

    def save(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.settings_file.write_text(json.dumps(self.settings, ensure_ascii=False, indent=2), encoding="utf-8")
        self.history_file.write_text(json.dumps(self.history, ensure_ascii=False, indent=2), encoding="utf-8")

    def reload_selectors(self) -> None:
        self.selectors = self._load_json(self.selectors_file, {})

    def register_file(self, file_path: Path) -> str:
        resolved = file_path.resolve()
        token = hashlib.sha256(str(resolved).encode("utf-8")).hexdigest()[:16]
        self.allowed_files[token] = resolved
        return f"/media/file/{token}{resolved.suffix.lower()}"

    def _rebuild_allowed_files(self) -> None:
        for item in self.history:
            fp = item.get("file_path")
            if fp and Path(fp).exists():
                item["media_url"] = self.register_file(Path(fp))
            tp = item.get("thumb_path")
            if tp and Path(tp).exists():
                item["thumb_url"] = self.register_file(Path(tp))
        aw = self.settings.get("active_wallpaper")
        if aw and aw.get("file_path") and Path(aw["file_path"]).exists():
            aw["media_url"] = self.register_file(Path(aw["file_path"]))

    def add_wallpaper(self, title: str, file_path: Path, source: str, source_label: str, thumb_path: Optional[Path] = None) -> Dict[str, Any]:
        ext = file_path.suffix.lower()
        media_type = "video" if ext in VIDEO_EXTS else "image"
        wp_id = hashlib.md5(f"{source}:{file_path.resolve()}".encode("utf-8")).hexdigest()[:12]
        media_url = self.register_file(file_path)
        thumb_url = self.register_file(thumb_path) if (thumb_path and thumb_path.exists()) else (media_url if media_type == "image" else "")
        item = {
            "id": wp_id,
            "title": title,
            "source": source,
            "source_label": source_label,
            "media_type": media_type,
            "file_path": str(file_path.resolve()),
            "thumb_path": str(thumb_path.resolve()) if (thumb_path and thumb_path.exists()) else "",
            "media_url": media_url,
            "thumb_url": thumb_url,
            "used_at": int(time.time()),
        }
        self.history = [h for h in self.history if h.get("id") != wp_id]
        self.history.insert(0, item)
        self.history = self.history[:40]
        self.settings["active_wallpaper"] = item
        self.save()
        return item

    async def broadcast(self) -> None:
        payload = json.dumps(
            {"type": "state", "data": {"settings": self.settings, "selectors": self.selectors}},
            ensure_ascii=False,
        )
        dead = []
        for ws in list(self.ws_clients.keys()):
            try:
                await ws.send_str(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.ws_clients.pop(ws, None)


def find_wallpaper_engine_dirs(custom_dir: str = "") -> List[Path]:
    candidates: List[Path] = []
    if custom_dir:
        p = Path(custom_dir)
        if p.exists():
            candidates.append(p)
            return candidates

    steam_roots = [
        Path(r"C:\Program Files (x86)\Steam"),
        Path(r"C:\Program Files\Steam"),
        Path(r"D:\SteamLibrary"),
        Path(r"E:\SteamLibrary"),
        Path(r"F:\SteamLibrary"),
    ]
    # Parse libraryfolders.vdf if present
    vdf = Path(r"C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf")
    if vdf.exists():
        try:
            text = vdf.read_text(encoding="utf-8", errors="ignore")
            for m in re.findall(r'"path"\s+"([^"]+)"', text):
                steam_roots.append(Path(m.replace("\\\\", "\\")))
        except Exception:
            pass

    seen = set()
    for root in steam_roots:
        wp_dir = root / "steamapps" / "workshop" / "content" / "431960"
        if wp_dir.exists() and str(wp_dir.resolve()) not in seen:
            seen.add(str(wp_dir.resolve()))
            candidates.append(wp_dir)
    return candidates


def create_web_app(state: StudioState) -> web.Application:
    app = web.Application()

    async def index(_request: web.Request) -> web.Response:
        html = resource_path("frontend/index.html").read_text(encoding="utf-8")
        return web.Response(text=html, content_type="text/html")

    async def api_state(_request: web.Request) -> web.Response:
        return web.json_response({
            "settings": state.settings,
            "history": state.history,
            "connected": sorted(set(state.ws_clients.values())),
        })

    async def api_settings(request: web.Request) -> web.Response:
        patch = await request.json()
        for k, v in patch.items():
            state.settings[k] = v
        state.save()
        await state.broadcast()
        return web.json_response({"ok": True, "settings": state.settings})

    async def api_local_path(request: web.Request) -> web.Response:
        body = await request.json()
        raw = str(body.get("path", "")).strip().strip('"')
        p = Path(raw)
        if not p.exists() or not p.is_file():
            return web.json_response({"ok": False, "error": "文件不存在，请检查路径"})
        if p.suffix.lower() not in (VIDEO_EXTS | IMAGE_EXTS):
            return web.json_response({"ok": False, "error": f"不支持的文件格式: {p.suffix}"})
        state.add_wallpaper(p.name, p, "local", "本机")
        await state.broadcast()
        return web.json_response({"ok": True})

    async def api_local_pick(_request: web.Request) -> web.Response:
        def _pick() -> Optional[str]:
            try:
                import tkinter as tk
                from tkinter import filedialog
                root = tk.Tk()
                root.withdraw()
                root.attributes("-topmost", True)
                path = filedialog.askopenfilename(
                    title="选择壁纸图片或视频",
                    filetypes=[("壁纸文件", "*.mp4 *.webm *.jpg *.jpeg *.png *.webp *.gif")],
                )
                root.destroy()
                return path or None
            except Exception:
                return None

        loop = asyncio.get_running_loop()
        chosen = await loop.run_in_executor(None, _pick)
        if not chosen:
            return web.json_response({"ok": False, "error": ""})
        p = Path(chosen)
        state.add_wallpaper(p.name, p, "local", "本机")
        await state.broadcast()
        return web.json_response({"ok": True})

    async def api_we_scan(request: web.Request) -> web.Response:
        custom_dir = request.query.get("dir", "").strip()
        dirs = find_wallpaper_engine_dirs(custom_dir)
        items = []
        for base in dirs:
            for sub in base.iterdir():
                pj = sub / "project.json"
                if not pj.exists():
                    continue
                try:
                    meta = json.loads(pj.read_text(encoding="utf-8", errors="ignore"))
                except Exception:
                    continue
                wp_type = str(meta.get("type", "")).lower()
                title = meta.get("title") or sub.name
                rel_file = meta.get("file") or ""
                preview_rel = meta.get("preview") or ""
                preview_path = sub / preview_rel if preview_rel else None
                thumb_url = state.register_file(preview_path) if (preview_path and preview_path.exists()) else ""
                target_file = sub / rel_file if rel_file else None
                ext = target_file.suffix.lower() if target_file else ""
                supported = bool(target_file and target_file.exists() and ext in (VIDEO_EXTS | IMAGE_EXTS))
                media_type = "video" if ext in VIDEO_EXTS else "image"
                items.append({
                    "title": title,
                    "type": wp_type,
                    "supported": supported,
                    "media_type": media_type,
                    "file_path": str(target_file.resolve()) if (target_file and target_file.exists()) else "",
                    "thumb_path": str(preview_path.resolve()) if (preview_path and preview_path.exists()) else "",
                    "thumb_url": thumb_url,
                })
        items.sort(key=lambda x: (not x["supported"], x["title"]))
        msg = "" if items else "未找到 Steam 431960 目录，请手动填入 Wallpaper Engine 工坊路径。"
        return web.json_response({"ok": True, "items": items[:120], "message": msg})

    async def api_we_select(request: web.Request) -> web.Response:
        item = await request.json()
        fp = Path(item.get("file_path", ""))
        tp = Path(item.get("thumb_path", "")) if item.get("thumb_path") else None
        if not fp.exists():
            return web.json_response({"ok": False, "error": "壁纸文件已移动或不存在"})
        state.add_wallpaper(item.get("title", fp.name), fp, "we", "小红车", tp)
        await state.broadcast()
        return web.json_response({"ok": True})

    async def api_pixiv_fetch(request: web.Request) -> web.Response:
        body = await request.json()
        query = str(body.get("query", "")).strip()
        proxy = str(body.get("proxy", "")).strip() or None
        m = re.search(r"(\d{6,12})", query)
        if not m:
            return web.json_response({"ok": False, "error": "请输入有效的 Pixiv 作品 ID 或链接"})
        pid = m.group(1)
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Referer": "https://www.pixiv.net/",
        }
        try:
            async with ClientSession(headers=headers) as session:
                meta_url = f"https://www.pixiv.net/ajax/illust/{pid}"
                async with session.get(meta_url, proxy=proxy, timeout=15) as resp:
                    data = await resp.json()
                if data.get("error"):
                    return web.json_response({"ok": False, "error": data.get("message") or "Pixiv 接口返回错误"})
                illust = data["body"]
                orig_url = illust["urls"].get("original") or illust["urls"].get("regular")
                title = illust.get("title") or f"Pixiv_{pid}"
                ext = Path(urllib.parse.urlparse(orig_url).path).suffix or ".jpg"
                cache_file = app_dir() / "data" / "pixiv_cache" / f"{pid}{ext}"
                async with session.get(orig_url, proxy=proxy, timeout=25) as img_resp:
                    if img_resp.status != 200:
                        return web.json_response({"ok": False, "error": f"图片下载失败 (HTTP {img_resp.status})"})
                    cache_file.write_bytes(await img_resp.read())
            state.add_wallpaper(f"{title} ({pid})", cache_file, "pixiv", "Pixiv")
            await state.broadcast()
            return web.json_response({"ok": True})
        except Exception as e:
            return web.json_response({"ok": False, "error": f"Pixiv 拉取失败: {e}"})

    async def api_history_select(request: web.Request) -> web.Response:
        body = await request.json()
        hid = body.get("id")
        for item in state.history:
            if item.get("id") == hid:
                fp = Path(item.get("file_path", ""))
                if not fp.exists():
                    return web.json_response({"ok": False, "error": "该壁纸原文件已被移除"})
                item["media_url"] = state.register_file(fp)
                item["used_at"] = int(time.time())
                state.settings["active_wallpaper"] = item
                state.save()
                await state.broadcast()
                return web.json_response({"ok": True})
        return web.json_response({"ok": False, "error": "未找到该历史记录"})

    async def api_history_delete(request: web.Request) -> web.Response:
        body = await request.json()
        hid = body.get("id")
        state.history = [h for h in state.history if h.get("id") != hid]
        if state.settings.get("active_wallpaper", {}).get("id") == hid:
            state.settings["active_wallpaper"] = None
        state.save()
        await state.broadcast()
        return web.json_response({"ok": True})

    async def api_desktop_inject(_request: web.Request) -> web.Response:
        """Inject content.js into the ChatGPT desktop client / Edge PWA via CDP (port 9222).

        Two findings drive this implementation:

        1. The Windows client renders its UI on an ``app://`` shell, so its target URL
           never contains ``chatgpt.com``. Matching host names alone therefore misses the
           real window and only hits the ``chatgpt.com/api/auth/session`` helper webview
           (which produces a green light while nothing is actually painted).
        2. That shell ships ``default-src 'none'``, which blocks ``ws://127.0.0.1`` and
           the ``http://127.0.0.1`` media URLs. ``Page.setBypassCSP`` only applies to
           documents created *after* it is called, so the already-loaded shell has to be
           reloaded once; the script registered for new documents then re-runs there.
        """
        content_script = (app_dir() / "extension" / "content.js").read_text(encoding="utf-8")
        wrapped = "window.__AI_WP_FORCE_DESKTOP__ = true;\n" + content_script
        injected: List[str] = []
        confirmed = 0
        mid = 0

        async def cdp_call(ws, method: str, params: Optional[Dict[str, Any]] = None, timeout: float = 8.0) -> Dict[str, Any]:
            """Send one CDP command and wait for its matching reply id."""
            nonlocal mid
            mid += 1
            current = mid
            await ws.send_json({"id": current, "method": method, "params": params or {}})
            deadline = time.time() + timeout
            while True:
                left = deadline - time.time()
                if left <= 0:
                    raise asyncio.TimeoutError(method)
                msg = await ws.receive(timeout=left)
                if msg.type == WSMsgType.TEXT:
                    data = json.loads(msg.data)
                    if data.get("id") == current:
                        if "error" in data:
                            raise RuntimeError(f"{method}: {data['error']}")
                        return data.get("result") or {}
                elif msg.type in (WSMsgType.CLOSE, WSMsgType.CLOSED, WSMsgType.ERROR):
                    raise RuntimeError(f"{method}: CDP 连接已关闭")

        try:
            async with ClientSession() as session:
                # Both the ChatGPT client (9222) and the Edge app-mode Gemini window
                # (9223) expose CDP; a single hard-coded port would silently skip one.
                targets: List[Dict[str, Any]] = []
                reachable: List[int] = []
                for port in CDP_PORTS:
                    try:
                        async with session.get(f"http://127.0.0.1:{port}/json", timeout=3) as resp:
                            targets.extend(await resp.json())
                        reachable.append(port)
                    except Exception:
                        continue
                if not reachable:
                    return web.json_response({
                        "ok": False,
                        "message": "未检测到调试端口 %s，请按《人工维护说明》带 --remote-debugging-port 启动客户端"
                                   % " / ".join(str(p) for p in CDP_PORTS),
                    })
                for t in targets:
                    url = str(t.get("url") or "")
                    ws_url = t.get("webSocketDebuggerUrl")
                    if not ws_url or "/api/" in url:
                        continue  # auth/session helper webviews carry no UI
                    is_shell = url.startswith("app://")
                    is_web = any(h in url for h in ("chatgpt.com", "chat.openai.com", "gemini.google.com"))
                    if not (is_shell or is_web):
                        continue
                    try:
                        async with session.ws_connect(ws_url, timeout=8, max_msg_size=0) as cdp_ws:
                            await cdp_call(cdp_ws, "Page.enable")
                            await cdp_call(cdp_ws, "Page.setBypassCSP", {"enabled": True})
                            await cdp_call(cdp_ws, "Page.addScriptToEvaluateOnNewDocument", {"source": wrapped})
                            probe = await cdp_call(cdp_ws, "Runtime.evaluate", {
                                "expression": "({injected: window.__AI_WALLPAPER_STUDIO_INJECTED__ === true, mediaOK: window.__AI_WP_MEDIA_OK__ === true})",
                                "returnByValue": True,
                            })
                            state = (probe.get("result") or {}).get("value") or {}
                            if state.get("mediaOK"):
                                confirmed += 1
                            else:
                                # Bypass only affects documents created afterwards, so reload
                                # once. Mark the current document first: the mark disappears in
                                # the fresh one, which is how we know the reload really happened.
                                # This session must stay open until the new document has run the
                                # registered script -- closing earlier drops the registration and
                                # would leave the reloaded page uninjected.
                                mark = "aiwp-%d" % int(time.time() * 1000)
                                await cdp_call(cdp_ws, "Runtime.evaluate", {
                                    "expression": "window.__AI_WP_RELOAD_MARK__ = '%s'" % mark,
                                    "returnByValue": True,
                                })
                                await cdp_call(cdp_ws, "Runtime.evaluate", {"expression": wrapped, "returnByValue": True})
                                await cdp_call(cdp_ws, "Page.reload", {"ignoreCache": False}, timeout=10)
                                for _ in range(40):
                                    await asyncio.sleep(0.4)
                                    try:
                                        chk = await cdp_call(cdp_ws, "Runtime.evaluate", {
                                            "expression": "({mark: window.__AI_WP_RELOAD_MARK__ || null, "
                                                          "root: !!document.getElementById('ai-wp-bg-root'), "
                                                          "mediaOK: window.__AI_WP_MEDIA_OK__ === true})",
                                            "returnByValue": True,
                                        }, timeout=4)
                                    except Exception:
                                        continue
                                    info = (chk.get("result") or {}).get("value") or {}
                                    if info.get("mark") is None and info.get("mediaOK") is True:
                                        confirmed += 1
                                        break
                            injected.append(url)
                    except Exception:
                        continue
            if injected:
                if confirmed == len(injected):
                    return web.json_response({
                        "ok": True,
                        "message": "已注入 %d 个窗口并确认壁纸渲染成功: %s" % (len(injected), ", ".join(injected)),
                    })
                return web.json_response({
                    "ok": True,
                    "message": "已注入 %d 个窗口，其中 %d 个确认出图（其余可能未选择壁纸或仍在加载）: %s"
                               % (len(injected), confirmed, ", ".join(injected)),
                })
            return web.json_response({"ok": False, "message": "调试端口已连通，但未发现 ChatGPT/Gemini 窗口"})
        except Exception as exc:
            return web.json_response({
                "ok": False,
                "message": "注入失败（%s）；调试端口：%s"
                           % (exc, " / ".join(str(p) for p in CDP_PORTS)),
            })

    async def api_open_ext(_request: web.Request) -> web.Response:
        ext_dir = app_dir() / "extension"
        try:
            if sys.platform.startswith("win"):
                os.startfile(str(ext_dir))  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["xdg-open", str(ext_dir)])
            return web.json_response({"ok": True, "message": f"扩展目录: {ext_dir}"})
        except Exception:
            return web.json_response({"ok": True, "message": f"请手动打开: {ext_dir}"})

    async def api_reload_selectors(_request: web.Request) -> web.Response:
        state.reload_selectors()
        await state.broadcast()
        return web.json_response({"ok": True, "message": "已重新加载 config/selectors.json 并推送"})

    async def media_file(request: web.Request) -> web.StreamResponse:
        token_name = request.match_info["token"]
        token = token_name.split(".")[0]
        p = state.allowed_files.get(token)
        if not p or not p.exists():
            raise web.HTTPNotFound()
        ctype, _ = mimetypes.guess_type(str(p))
        resp = web.FileResponse(path=p)
        if ctype:
            resp.content_type = ctype
        resp.headers["Access-Control-Allow-Origin"] = "*"
        return resp

    async def ws_handler(request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse(heartbeat=20)
        await ws.prepare(request)
        state.ws_clients[ws] = "unknown"
        try:
            await ws.send_str(json.dumps({
                "type": "state",
                "data": {"settings": state.settings, "selectors": state.selectors}
            }, ensure_ascii=False))
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    try:
                        data = json.loads(msg.data)
                        if data.get("type") == "hello":
                            state.ws_clients[ws] = str(data.get("target", "unknown"))
                    except Exception:
                        pass
        finally:
            state.ws_clients.pop(ws, None)
        return ws

    app.router.add_get("/", index)
    app.router.add_get("/api/state", api_state)
    app.router.add_post("/api/settings", api_settings)
    app.router.add_post("/api/wallpaper/local", api_local_path)
    app.router.add_post("/api/wallpaper/local/pick", api_local_pick)
    app.router.add_get("/api/wallpaper/we/scan", api_we_scan)
    app.router.add_post("/api/wallpaper/we/select", api_we_select)
    app.router.add_post("/api/wallpaper/pixiv/fetch", api_pixiv_fetch)
    app.router.add_post("/api/history/select", api_history_select)
    app.router.add_post("/api/history/delete", api_history_delete)
    app.router.add_post("/api/desktop/inject", api_desktop_inject)
    app.router.add_post("/api/open_extension_folder", api_open_ext)
    app.router.add_post("/api/selectors/reload", api_reload_selectors)
    app.router.add_get("/media/file/{token}", media_file)
    app.router.add_get("/ws", ws_handler)
    return app


def start_server_thread(state: StudioState) -> None:
    def _run() -> None:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        app = create_web_app(state)
        web.run_app(app, host="127.0.0.1", port=PORT, handle_signals=False, print=None)

    t = threading.Thread(target=_run, daemon=True)
    t.start()


def main() -> None:
    ensure_runtime_files()
    state = StudioState()
    start_server_thread(state)
    time.sleep(0.6)
    url = f"http://127.0.0.1:{PORT}"
    try:
        import webview
        webview.create_window(
            "AI Wallpaper Studio",
            url,
            width=1320,
            height=820,
            min_size=(960, 660),
        )
        webview.start()
    except Exception:
        webbrowser.open(url)
        print(f"AI Wallpaper Studio 运行中: {url} (按 Ctrl+C 退出)")
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
