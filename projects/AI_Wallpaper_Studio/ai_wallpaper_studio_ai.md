# AI Wallpaper Studio 使用文档（人工操作指南 + AI 助手提示词）

本文档分为两部分：**第一部分**供日常手动操作与快速排障；**第二部分**为可直接复制给 **Codex / Antigravity / dsh** 等本地 AI 助手执行的标准化提示词，用于自动部署、接入修复与后续维护。

---

## 第一部分：人工操作与使用指南

### 1. 目录与核心原理

运行打包好的 `AI_Wallpaper_Studio.exe` 后，程序会在同级目录自动维护以下文件：

| 路径 | 作用 |
| :--- | :--- |
| `AI_Wallpaper_Studio.exe` | 单页控制端 + 本地媒体/WebSocket 服务（`127.0.0.1:23333`）+ CDP 注入器 |
| `extension/` | Chrome / Edge 浏览器扩展（负责将壁纸直接注入网页端与 Edge 应用模式内部 DOM） |
| `config/selectors.json` | ChatGPT / Gemini 页面透明化与去遮挡 CSS 规则（官网改版时只需改此文件，无需重编 EXE） |
| `data/settings.json` | 当前生效的壁纸、场景开关、透明度、滤镜与倍速参数（自动保存） |
| `data/history.json` | 历史使用过的壁纸记录 |
| `data/pixiv_cache/` | 从 Pixiv 拉取缓存的原图 |

本工具采用**内部 DOM 注入**而非窗口顶层贴图，不遮挡鼠标点击、文字选中、滚轮和输入框焦点。

### 2. 四种场景的接入方式速查

| 使用场景 | 接入方式 | 是否需要 9222 端口 | 首次配置要点 |
| :--- | :--- | :--- | :--- |
| **网页端 GPT** (`chatgpt.com`) | 浏览器扩展 (`extension/`) | 否 | Chrome/Edge 加载已解压的 `extension/` |
| **网页端 Gemini** (`gemini.google.com`) | 浏览器扩展 (`extension/`) | 否 | 同上，共用同一个扩展 |
| **客户端 Gemini** | Edge 应用模式快捷方式 (`--app=...`) | 否 | 用带官方图标的 Edge 应用快捷方式打开，避免改动官方签名版 `Gemini.exe` |
| **客户端 GPT** (Windows Electron) | CDP 内部注入 (`--remote-debugging-port=9222`) | 是 | 需彻底关闭后台 `ChatGPT.exe` 后，通过桌面壁纸版启动脚本打开 |

### 3. 日常手动使用步骤

#### A. 启动控制端（所有场景共用）
1. 双击打开 **`AI_Wallpaper_Studio.exe`**（使用期间保持后台运行，最小化到任务栏即可）。
2. 在左侧选壁纸：
   - **本机文件**：支持 `.jpg / .png / .webp / .gif / .mp4 / .webm`。
   - **小红车（Wallpaper Engine）**：点「扫描」自动读取 Steam `431960` 工坊目录中的视频/图片壁纸；标注 `PKG场景` 的专有场景包无法被浏览器内核直接解码，如需使用可用 OBS 录制成循环 MP4 后从「本机文件」导入。
   - **Pixiv**：填入作品 ID 或链接（国内网络环境在代理栏填入本地代理如 `http://127.0.0.1:7890`）。
3. 在中间第 3 步勾选需要生效的场景（**蓝框 = 已启用，右侧绿点 = 已成功连上**）。
4. 在右侧实时调节**透明度、文字可读暗度遮罩、亮度/对比度/饱和度/色相/模糊、适配比例、缩放、视频播放速度**，所有页面毫秒级同步。

#### B. 日常打开 Gemini（网页端 / 客户端）
1. 确保 `AI_Wallpaper_Studio.exe` 正在运行，且「网页端 Gemini」/「客户端 Gemini」已点亮蓝框。
2. 直接打开浏览器访问 `https://gemini.google.com`，或双击桌面的 **Gemini（Edge 应用模式）快捷方式**。
3. 壁纸自动加载并恢复上次参数，无需点击 CDP 注入。

#### C. 日常打开客户端 GPT
1. 确保 `AI_Wallpaper_Studio.exe` 正在运行，且「客户端 GPT」已点亮蓝框。
2. 若 ChatGPT 客户端已在普通模式下运行，先彻底退出（包括右下角托盘）。
3. 双击桌面的 **`启动ChatGPT(壁纸版).bat`**（带 `--remote-debugging-port=9222` 启动）。
4. 回到 `AI_Wallpaper_Studio.exe`，点右上角 **「注入客户端 (CDP)」**，看到绿灯亮起即生效。

### 4. 常见异常人工速查

- **顶部一直显示「等待扩展或客户端接入」**：
  - 网页端/Gemini：检查浏览器扩展页是否已启用 `AI Wallpaper Studio Bridge`，然后刷新页面。
  - 客户端 GPT：确认已通过带 `9222` 端口的脚本重启 ChatGPT（后台无残留进程），再点「注入客户端 (CDP)」。
- **绿灯亮了但页面还是纯黑/纯白**：通常是官网改版新增了不透明底板，或客户端 CSP 拦截了本地媒体，直接把第二部分的**提示词 4**发给 AI 助手自动修复。
- **壁纸很糊但模糊度设的是 `0px`**：通常是页面某层容器带了 `backdrop-filter: blur(...)` 或误加载了低分辨率缩略图，使用**提示词 4**一键排查修复。
- **修改 `config/selectors.json` 后如何生效**：直接点软件右上角 **「重载 DOM 规则」** 即可热更新，无需重启 EXE。

---

## 第二部分：AI 助手专属提示词（Codex / Antigravity / dsh）

直接复制对应场景的提示词发给本地 AI 助手即可执行。

### 提示词 1：首次部署与一键打包单文件 EXE

```text
我已经在桌面解压了 AI_Wallpaper_Studio 项目（路径通常在 %USERPROFILE%\Desktop\AI_Wallpaper_Studio，如多套了一层请自动定位到包含 app.py 和 build_exe.bat 的目录）。请你帮我完成部署并汇报每一步结果：

1. 检查本机 Python 3.10+ 与 pip 环境，缺失则提示或协助安装。
2. 进入项目目录，执行 `python -m pip install -r requirements.txt` 并运行 `build_exe.bat` 打包单文件 `dist\AI_Wallpaper_Studio.exe`（若报错请直接排查修复）。
3. 将生成的 `dist\AI_Wallpaper_Studio.exe` 复制到桌面新建目录 `AI_Wallpaper_Studio_App` 中并运行一次，确认同级目录已自动释放 `config\selectors.json` 与 `extension\`，且 `http://127.0.0.1:23333` 正常响应。
4. 把 `extension` 文件夹的完整绝对路径发给我，方便我在 Chrome/Edge 扩展页加载。
```

### 提示词 2：配置 Windows 客户端 GPT（CDP 端口 + 启动脚本 + 绕过 CSP）

```text
请帮我配置 Windows 版 ChatGPT 客户端，使其支持 AI Wallpaper Studio 的内部 DOM 壁纸注入：

1. 彻底结束所有正在运行的 ChatGPT.exe 进程（含系统托盘残留）。
2. 查找本机 ChatGPT 客户端的实际可执行路径（检查 Get-AppxPackage *ChatGPT* 的 InstallLocation 或 %LOCALAPPDATA%\Microsoft\WindowsApps 别名）。
3. 检查源码 `app.py` 的 `api_desktop_inject`，确保通过 CDP 注入前已发送 `{"id": 0, "method": "Page.setBypassCSP", "params": {"enabled": true}}` 以防媒体被 CSP 拦截；如修改了源码请重新打包并替换运行目录的 EXE。
4. 在桌面创建 `启动ChatGPT(壁纸版).bat`，内容为先结束旧进程再带 `--remote-debugging-port=9222` 启动 ChatGPT，并运行该脚本验证 `http://127.0.0.1:9222/json` 能正常返回目标列表。
```

### 提示词 3：配置客户端 Gemini（Edge 独立应用模式，不破坏官方签名）

```text
请帮我把 Gemini 配置为「类原生客户端」的壁纸可用形态，不要修改官方签名的 Gemini.exe 或 app.asar：

1. 在桌面创建一个指向 `msedge.exe --app=https://gemini.google.com` 的快捷方式（命名为 Gemini 壁纸版），必须使用我当前已登录 Google 账号且已加载 `AI Wallpaper Studio Bridge` 扩展的默认 Edge Profile（不要新建隔离的 --user-data-dir）。
2. 如果本机安装了官方 Gemini.exe，从中提取官方图标应用到这个桌面快捷方式上；若未安装则使用合适的 Gemini 图标。
3. 在 `AI_Wallpaper_Studio_App\config\selectors.json` 的 `targets.gemini.custom_css` 中补充样式，隐藏页面里「下载桌面应用」等推广条，使窗口外观更像原生客户端。
4. 调用 `POST http://127.0.0.1:23333/api/selectors/reload` 热更新规则并验证效果。
```

### 提示词 4：官网/客户端改版后，一键修复「黑底遮挡」或「画面发糊」

```text
AI Wallpaper Studio 已连上目标页面（绿灯亮起），但画面出现被纯色底板遮挡、壁纸不显示或画面异常模糊（控制端模糊已设为 0px）的问题。请帮我现场诊断并热修复：

1. 若是客户端 GPT，通过 `http://127.0.0.1:9222/json` 连入渲染进程；若是网页端/Gemini，检查当前页面 DOM 与 `AI_Wallpaper_Studio_App\config\selectors.json`。
2. 排查媒体本体：检查 `#ai-wp-media-host` 内 `<video>`/`<img>` 的 `src`、实际分辨率（`videoWidth x videoHeight` / `naturalWidth x naturalHeight`）、是否被 CSP 拦截、以及 `getComputedStyle(el).filter`。若误加载了低分辨率缩略图（如 preview.jpg），修正为原视频/原图。
3. 排查遮挡与模糊：从画面中心元素（`document.elementFromPoint(innerWidth/2, innerHeight/2)`）沿祖先链向上遍历到 `html`，找出所有仍带不透明 `backgroundColor` 或非 `none` 的 `backdropFilter` 的元素。
4. 更新 `AI_Wallpaper_Studio_App\config\selectors.json` 对应站点的 `transparent_selectors` 和 `custom_css`（主画布透明且去模糊，仅保留输入框与侧边栏的清晰可读底色），然后调用 `POST http://127.0.0.1:23333/api/selectors/reload` 热更新生效，并向我汇报具体根因。
```

### 提示词 5：运行异常巡检与无损重置

```text
AI Wallpaper Studio 目前无法正常工作，请帮我做一次快速巡检并修复：

1. 检查本地端口 `23333`（壁纸服务）和 `9222`（客户端 GPT CDP）的监听状态与占用进程，若有端口冲突请报告占用进程。
2. 检查 `AI_Wallpaper_Studio_App\config\selectors.json` 和 `data\settings.json` 是否为合法 JSON，若损坏则先备份原文件再恢复默认结构。
3. 检查 `http://127.0.0.1:23333/api/state` 返回的 `connected` 列表、当前激活壁纸路径是否存在以及历史记录是否有效。
4. 汇总检查结果并直接修复发现的问题。
```
