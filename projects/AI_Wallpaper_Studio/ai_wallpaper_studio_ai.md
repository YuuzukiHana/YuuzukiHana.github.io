# AI Wallpaper Studio Ver 1.3 使用文档（人工操作指南 + AI 助手提示词）

本文档分为两部分：**第一部分**供日常手动操作与快速排障；**第二部分**为可直接复制给 **Codex / Antigravity / dsh** 等本地 AI 助手执行的标准化提示词，用于自动部署、接入修复与后续维护。

---

## 第一部分：人工操作与使用指南

### 1. 目录与核心原理

运行打包好的 `AI_Wallpaper_Studio.exe` 后，程序会在同级目录自动释放并维护以下文件：

| 路径 | 作用 |
| :--- | :--- |
| `AI_Wallpaper_Studio.exe` | 单页控制端 + 本地媒体/WebSocket 服务（`127.0.0.1:23333`）+ 无黑框脱离启动器 + CDP 注入器 |
| `extension/` | Chrome / Edge 浏览器扩展（`Ver 1.2`，负责将壁纸注入 ChatGPT、Gemini 与 DeepSeek Harness 网页端内部 DOM） |
| `config/selectors.json` | ChatGPT / Gemini / Antigravity / DeepSeek Harness 透明化与毛玻璃 CSS 规则（改版只需改此文件，无需重编 EXE） |
| `data/settings.json` | 全局默认壁纸、分 AI 独立壁纸（`target_wallpapers`）、字体自适配（`text_adapt`）、场景开关、透明度、滤镜与倍速参数（原子保存） |
| `data/history.json` | 历史使用过的壁纸记录（最多 40 条） |
| `data/pixiv_cache/` | 从 Pixiv 拉取缓存的原图 |
| `data/studio.log` | 仅在启动或运行报错时自动记录诊断日志 |

本工具采用**内部 DOM 注入**而非窗口顶层贴图，不遮挡鼠标点击、文字选中、滚轮和输入框焦点。

### 2. 六种场景的接入方式速查

| 使用场景 | 接入方式 | 调试端口 | 启动与配置要点 |
| :--- | :--- | :--- | :--- |
| **网页端 GPT** (`chatgpt.com` / `chat.openai.com`) | 浏览器扩展 (`extension/`) | 否 | Chrome/Edge 加载已解压的 `extension/` |
| **网页端 Gemini** (`gemini.google.com`) | 浏览器扩展 (`extension/`) | 否 | 同上，共用同一个扩展（已修复加号弹层显示问题） |
| **客户端 GPT** (Windows Electron) | 控制端 `▶ 启动` + CDP | `9222` | 自动注入系统代理保障 ChatGPT Work 连通，无黑框独立进程启动 |
| **客户端 Gemini** | 控制端 `▶ 启动` + Edge 应用模式 + CDP | `9223` | 使用独立 Edge Profile 窗口启动并自动注入壁纸 |
| **客户端 Antigravity** (Windows Electron) | 控制端 `▶ 启动` + CDP | `9224` | 独立进程启动并自动注入壁纸；检测到本机 `Antigravity-Hans` 时自动加载主界面与 Swarm 中文汉化，保留右上角窗口按钮 |
| **DeepSeek Harness** (`127.0.0.1:3080`) | 控制端 `▶ 启动` + 本地服务 + CDP / 扩展 | `9225` | 自动拉起本地 `3080` 服务（含 V8 编译缓存加速）并打开 Edge 应用窗口注入 |

> 所有通过 `▶ 启动` 拉起的桌面客户端均与控制端完全进程脱离（`DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP`），关闭 `AI_Wallpaper_Studio.exe` 不会关闭已打开的 AI 客户端。

### 3. 日常手动使用步骤

1. 双击打开 **`AI_Wallpaper_Studio.exe`**（调参或切换壁纸期间保持运行，最小化即可）。
2. 在左侧第 1 步顶部选择配置对象：**全局默认**，或单独选择 **ChatGPT / Gemini / Antigravity / DeepSeek** 为单个 AI 配图。
3. 选择壁纸来源：
   - **本机文件**：支持 `.jpg / .png / .webp / .gif / .bmp / .mp4 / .webm / .mkv / .mov`，可点选或粘贴绝对路径载入。
   - **小红车（Wallpaper Engine）**：点「扫描」自动解析 Steam `431960` 工坊目录；标灰的 `PKG场景` 专有包无法直接解码，可用 OBS 录成循环 MP4 后从本机文件导入。
   - **Pixiv**：填入作品 ID 或链接（国内网络在代理栏填入本地代理如 `http://127.0.0.1:7890`）。
4. 在中间第 3 步勾选需要生效的场景（**蓝框 = 已启用，右侧绿点 = 已成功连上**）；四个桌面客户端直接点卡片上的 **`▶ 启动`** 即可自动打开并注入壁纸，无需任何 `.bat` 命令行脚本。
5. 在右侧第 4 步套用快捷预设（原色通透 / 暗调护眼 / 二次元鲜明 / 柔和雾面），选择 **字体颜色自适配**（默认自动根据图片/视频壁纸明暗切换深/浅高对比度字色与毛玻璃，彻底解决浅色壁纸下灰字看不清问题，也支持强制深色/浅色或关闭），或微调透明度、可读遮罩、亮度/对比度/饱和度/色相/模糊、适配比例、缩放与视频倍速，所有页面毫秒级同步。

### 4. 常见异常人工速查

- **顶部一直显示「等待连接目标页面」**：
  - 网页端：检查浏览器扩展页是否已启用 `AI Wallpaper Studio Bridge`，然后刷新页面。
  - 桌面客户端：直接在控制端卡片点击 **`▶ 启动`**，或点击右上角「注入客户端 (CDP)」。
- **绿灯亮了但页面还是纯黑/纯白**：通常是官网或客户端改版新增了不透明底板，编辑 `config/selectors.json` 后点顶部 **「重载 DOM 规则」** 即可热更新；也可直接把第二部分的**提示词 4**发给 AI 助手自动修复。
- **壁纸很糊但模糊度设的是 `0px`**：检查是否误加载低分辨率缩略图，或页面容器带了额外 `backdrop-filter: blur(...)`，使用**提示词 4**一键排查。

---

## 第二部分：AI 助手专属提示词（Codex / Antigravity / dsh）

直接复制对应场景的提示词发给本地 AI 助手即可执行。

### 提示词 1：首次部署与一键打包单文件 EXE

```text
我已经在桌面解压了 AI_Wallpaper_Studio 项目（路径通常在 %USERPROFILE%\Desktop\AI_Wallpaper_Studio，如多套了一层请自动定位到包含 app.py 和 build_exe.bat 的目录）。请你帮我完成部署并汇报每一步结果：

1. 检查本机 Python 3.10+ 与 pip 环境，缺失则提示或协助安装。
2. 进入项目目录，执行 `python -m pip install -r requirements.txt` 并运行 `build_exe.bat` 打包单文件 `dist\AI_Wallpaper_Studio.exe`（若报错请直接排查修复）。
3. 将生成的 `dist\AI_Wallpaper_Studio.exe` 复制到运行目录（如桌面 `AI_Wallpaper_Studio_App`）并启动一次，确认同级目录已自动释放 `config\selectors.json` 与 `extension\`，且 `http://127.0.0.1:23333` 正常响应。
4. 把 `extension` 文件夹的完整绝对路径发给我，方便我在 Chrome/Edge 扩展页加载。
```

### 提示词 2：排查桌面客户端一键启动与 CDP 注入（9222 / 9223 / 9224 / 9225）

```text
AI Wallpaper Studio 内置的一键启动客户端（ChatGPT:9222 / Gemini:9223 / Antigravity:9224 / DeepSeek Harness:9225）未能正常拉起或注入失败。请帮我排查修复：

1. 检查 `launcher.py` 对目标客户端可执行文件路径与本机代理环境的探测逻辑是否匹配当前机器。
2. 检查目标调试端口（9222/9223/9224/9225）是否被旧进程占用，必要时提示或清理僵尸进程。
3. 验证 `http://127.0.0.1:<port>/json` 返回页面目标后，调用 `POST http://127.0.0.1:23333/api/desktop/inject` 确认注入结果。
4. 若修改了 `app.py` 或 `launcher.py`，重新运行 `build_exe.bat` 并更新运行目录的 `AI_Wallpaper_Studio.exe`。
```

### 提示词 3：为新 AI 站点或桌面应用新增壁纸适配

```text
我想让 AI Wallpaper Studio 支持一个新的 AI 网页端或 Electron 桌面客户端。请按现有解耦架构帮我接入：

1. 在 `config/selectors.json` 中新增对应目标键，配置 `host_patterns`、`transparent_selectors`、`surface_blur_selectors` 与 `custom_css`（主画布透明、侧栏/输入框单层毛玻璃、代码区与弹窗保持清晰可读）。
2. 如是网页端，同步将域名加入 `extension/manifest.json` 的 `host_permissions` 与 `content_scripts.matches` 并在 `extension/content.js` 注册站点识别。
3. 如是 Electron 客户端，在 `launcher.py` 与 `app.py` 分配独立 CDP 端口并接入一键脱离启动与控制端场景卡片。
4. 调用 `POST http://127.0.0.1:23333/api/selectors/reload` 热更新并验证效果。
```

### 提示词 4：官网/客户端改版后，一键修复「黑底遮挡」或「画面发糊」

```text
AI Wallpaper Studio 已连上目标页面（绿灯亮起），但画面出现被纯色底板遮挡、壁纸不显示或画面异常模糊（控制端模糊已设为 0px）的问题。请帮我现场诊断并热修复：

1. 若是桌面客户端，通过对应 CDP 端口（9222/9223/9224/9225）连入渲染进程；若是网页端，检查当前页面 DOM 与 `config/selectors.json`。
2. 排查媒体本体：检查 `#ai-wp-media-host` 内 `<video>`/`<img>` 的 `src`、实际分辨率（`videoWidth x videoHeight` / `naturalWidth x naturalHeight`）、是否被 CSP 拦截、以及 `getComputedStyle(el).filter`。
3. 排查遮挡与模糊：从画面中心元素（`document.elementFromPoint(innerWidth/2, innerHeight/2)`）沿祖先链向上遍历到 `html`，找出所有仍带不透明 `backgroundColor` 或非 `none` 的 `backdropFilter` 的元素（注意不要破坏顶层弹窗、终端、编辑器和窗口控制按钮）。
4. 更新 `config/selectors.json` 对应站点的 `transparent_selectors` 和 `custom_css`，调用 `POST http://127.0.0.1:23333/api/selectors/reload` 热更新生效并汇报具体根因。
```

### 提示词 5：运行异常巡检与无损重置

```text
AI Wallpaper Studio 目前无法正常工作，请帮我做一次快速巡检并修复：

1. 检查本地端口 `23333`（壁纸服务）、`3080`（DeepSeek Harness）以及 `9222–9225`（桌面端 CDP）的监听状态与占用进程，若有冲突请报告占用进程。
2. 检查运行目录下的 `config/selectors.json` 和 `data/settings.json` 是否为合法 JSON，若损坏则先备份原文件再恢复默认结构。
3. 检查 `http://127.0.0.1:23333/api/state` 返回的 `connected` 列表、全局与分 AI 壁纸路径是否存在以及历史记录是否有效。
4. 汇总检查结果并直接修复发现的问题。
```
