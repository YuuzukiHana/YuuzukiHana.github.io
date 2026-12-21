# AI Wallpaper Studio 人工维护说明

本指南用于在 ChatGPT / Gemini / Antigravity / DeepSeek Harness 改版、客户端更新、小红车目录变更或 Pixiv 接口调整时，快速定位并修复问题。项目采用**逻辑与选择器解耦**设计：绝大多数官方改版**无需重新编译 EXE**，只需修改同级目录下的 `config/selectors.json`。

## 1. 整体架构与目录说明

首次运行 `AI_Wallpaper_Studio.exe` 后，程序会在 EXE 同级目录自动释放并维护以下结构：

| 路径 | 作用 | 是否需要人工维护 |
| :--- | :--- | :--- |
| `AI_Wallpaper_Studio.exe` | 主程序（单页控制面板 + 本地媒体/WS 服务 + CDP 注入器） | 仅底层逻辑大改时需重新打包 |
| `config/selectors.json` | ChatGPT / Gemini / Antigravity / DeepSeek Harness 内部透明化与毛玻璃 CSS 选择器规则 | **最常维护**（官网或客户端改版时更新） |
| `extension/` | Chrome / Edge 内部 DOM 注入扩展（支持网页端与 PWA 端） | 仅增减域名或升级通信协议时修改 |
| `data/settings.json` | 当前全局默认壁纸、分 AI 独立壁纸（`target_wallpapers`）、字体自适配模式（`text_adapt`）、透明度、滤镜、比例、倍速与场景开关（原子写入） | 自动保存，异常时可删除重置 |
| `data/history.json` | 用户历史使用过的壁纸列表 | 自动保存 |
| `data/pixiv_cache/` | 从 Pixiv 拉取缓存的原图 | 可按需定期清理释放磁盘空间 |
| `data/studio.log` | 仅在启动或运行异常时自动记录堆栈日志（自动截断上限 256 KB） | 排障时查看，正常运行时不会生成 |

## 2. 首次部署与接入步骤（真正内部 DOM 注入，非顶层贴图）

### 2.1 网页端 GPT / Gemini & 客户端 Gemini（PWA）
1. 运行 `AI_Wallpaper_Studio.exe`，点击顶部「打开扩展目录」。
2. 在 Chrome 或 Edge 地址栏打开 `chrome://extensions`（或 `edge://extensions`），开启右上角**开发者模式**。
3. 点击**加载已解压的扩展程序**，选择 `extension` 文件夹。
4. 刷新 `chatgpt.com` 或 `gemini.google.com`，控制端顶部绿灯亮起即完成内部注入。
5. 若使用 Edge/Chrome 将 Gemini 安装为桌面应用（PWA），PWA 会自动继承浏览器扩展，无需额外配置。

### 2.2 一键启动本地客户端（ChatGPT / Gemini / Antigravity / DeepSeek Harness，无需命令行窗口）
现在无需再维护额外的 `.bat` 或 `.ps1` 启动脚本，也无需保持任何黑色命令行窗口常驻：
- 直接打开 `AI_Wallpaper_Studio.exe`，在中间「3. 选择应用场景与一键启动」的对应客户端卡片上点击 **`▶ 启动`** 即可：
  - **客户端 GPT**：自动检测本机系统代理并注入 `HTTPS_PROXY` / `NODE_USE_ENV_PROXY` / `NO_PROXY`（保障 ChatGPT Work 本机执行器正常连接），以独立脱离进程方式带 `--remote-debugging-port=9222` 启动或唤醒前台，并自动注入壁纸。
  - **客户端 Gemini**：独立脱离启动 Edge 应用窗口（专用 Profile + CDP `9223`）并自动注入壁纸。
  - **客户端 Antigravity**：以独立脱离进程方式带 `--lang=zh-CN --remote-debugging-port=9224` 启动或唤醒前台，自动注入壁纸并在检测到本机 `Antigravity-Hans` 时同步注入主界面与 Swarm 面板中文汉化（保留右上角最小化/最大化/关闭按钮）。
  - **DeepSeek Harness**：自动拉起本地 `127.0.0.1:3080` 服务（含 V8 编译缓存加速）并打开独立 Edge 应用窗口（CDP `9225`）自动注入壁纸；也可按需安装原生 DSH 插件 `%USERPROFILE%\Documents\deepseek-harness\default-workspace\ai-wallpaper-studio-bridge`。
- 所有被启动的客户端均与控制端完全进程脱离（`DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP`），**关闭 AI Wallpaper Studio 也不会关闭已打开的 AI 客户端**。
- **全端字体对比度自适配**：支持图片与动态循环视频的实时亮度采样，在浅色壁纸下自动切换深色文字与浅色毛玻璃、在深色壁纸下自动提亮灰字并按画面反差叠加微描边保护，也可在控制端右侧手动切换为强制深色字、强制浅色字或关闭。
- **单实例保护与自愈启动**：内置 Windows 命名互斥锁防止重复双击抢占端口；若历史进程异常卡在无窗口状态占住 `23333` 端口，再次双击会自动清理旧僵死进程并恢复正常界面。

## 3. 高频问题人工维护手册

### 场景 A：ChatGPT 或 Gemini 改版后，壁纸被纯白/纯黑底板挡住
这是最常见的维护场景，原因是官方修改了容器的 CSS 类名或主题变量。

1. 在 `chatgpt.com` 或 `gemini.google.com` 按 `F12` 打开开发者工具。
2. 用左上角元素选择器点击挡住壁纸的纯色背景块，查看右侧 `Styles` 面板中是什么选择器或 CSS 变量（如 `--main-surface-primary`、`--gem-sys-color--surface`）赋予了不透明背景。
3. 打开 EXE 同级目录的 `config/selectors.json`，将新类名添加到对应站点的 `transparent_selectors` 数组，或将新变量覆盖规则写入 `custom_css`（设置为 `transparent !important`）。
4. 保存文件，在控制端点击顶部**「重载 DOM 规则」**，网页与客户端会立即热更新，**无需重启 EXE 或重新打包**。

### 场景 B：小红车（Wallpaper Engine）扫描不到壁纸或部分壁纸呈灰色
- **扫描不到目录**：默认自动解析 `C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf` 与常见盘符的 `steamapps\workshop\content\431960`。若 Steam 装在自定义路径，直接在控制端「小红车」输入框粘贴 `...\steamapps\workshop\content\431960` 完整路径再点击扫描。
- **部分壁纸显示 `PKG场景` 呈灰色**：Wallpaper Engine 的 `Scene` 类型壁纸封装在专有 `.pkg` 中，依赖其闭源渲染引擎，浏览器内核无法直接解码。如需使用该类壁纸，可用录屏工具（如 OBS）将其录成 10–30 秒循环 `MP4/WebM` 后，通过「本机文件」导入。

### 场景 C：Pixiv 拉取失败或超时
- **网络/代理问题**：在控制端 Pixiv 面板的代理栏填写本地代理地址（例如 `http://127.0.0.1:7890`）。
- **Pixiv Ajax 接口变动**：若 `https://www.pixiv.net/ajax/illust/{pid}` 返回结构变更，检查 `app.py` 中 `api_pixiv_fetch` 函数的 `illust["urls"]["original"]` 字段路径，或改为国内常用反代域名（如 `i.pixiv.re`）后重新打包。
- **R-18 或登录可见作品**：未登录接口仅支持全年龄公开作品；如需拉取受限作品，可在 `app.py` 的 `headers` 中补充你本人的 `Cookie: PHPSESSID=...`（注意妥善保管，勿外泄）。

### 场景 D：端口冲突（23333 / 9222 / 9223 / 9224 / 9225 被占用）
- 若本地 `23333` 端口被其他软件占用，修改 `app.py` 顶部 `PORT = 23333` 以及 `extension/content.js` 顶部的 `SERVER_HTTP` / `SERVER_WS`，然后重新打包并刷新扩展。
- 若客户端 CDP 端口改用其他数值，同步修改 `app.py` 顶部 `CDP_PORT = 9222` / `CDP_PORT_GEMINI = 9223` / `CDP_PORT_ANTIGRAVITY = 9224` / `CDP_PORT_DSH = 9225` 以及对应启动脚本中的端口号。

### 场景 E：如果前端想替换为 Flutter（或其他框架）
本项目采用**前后端完全解耦**架构：
- 前端只通过 `http://127.0.0.1:23333/api/*` 与后端通信。
- 如果你后续希望用 **Flutter Desktop** 重写 UI 壳，后端 `app.py` 与 `extension/`、CDP 注入逻辑**一行都不用改**，只需让 Flutter 页面调用同一套 HTTP API 即可。

## 4. 在 Windows 上重新打包为单文件 EXE

当你修改了 `app.py` 或 `frontend/index.html` 后，在源码目录双击运行 `build_exe.bat` 即可自动安装依赖并生成单文件 `dist\AI_Wallpaper_Studio.exe`：

```bat
python -m pip install -r requirements.txt
pyinstaller --noconfirm --onefile --windowed ^
  --name "AI_Wallpaper_Studio" ^
  --icon "assets\app.ico" ^
  --add-data "frontend;frontend" ^
  --add-data "config;config" ^
  --add-data "extension;extension" ^
  --add-data "assets;assets" ^
  app.py
```
