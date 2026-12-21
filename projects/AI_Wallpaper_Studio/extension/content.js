(function () {
  const STUDIO_VERSION = "2026.12.7";
  if (window.__AI_WALLPAPER_STUDIO_INJECTED__ && window.__AI_WP_VERSION__ === STUDIO_VERSION) return;
  if (typeof window.__AI_WP_CLEANUP__ === "function") {
    try { window.__AI_WP_CLEANUP__(); } catch (e) {}
  }
  window.__AI_WALLPAPER_STUDIO_INJECTED__ = true;
  window.__AI_WP_VERSION__ = STUDIO_VERSION;

  const SERVER_HTTP = "http://127.0.0.1:23333";
  const SERVER_WS = "ws://127.0.0.1:23333/ws";

  const forcedTarget = String(window.__AI_WP_FORCE_TARGET__ || "").toLowerCase();
  const host = location.hostname;
  // The Windows ChatGPT client renders its UI on an app:// shell
  // (app://-/index.html), where location.hostname is just "-" and none of the
  // chatgpt.com checks below would match. Treat that shell as the GPT desktop app.
  const isAntigravity = forcedTarget === "antigravity";
  const isDSH =
    !isAntigravity &&
    (forcedTarget === "dsh" ||
      ((host === "127.0.0.1" || host === "localhost") && location.port === "3080"));
  const isAppShell =
    !isAntigravity && !isDSH && (location.protocol === "app:" || host === "-" || host === "");
  const isGemini = !isAntigravity && !isDSH && host.includes("gemini.google.com");
  const isGPT =
    !isAntigravity &&
    !isDSH &&
    !isGemini &&
    (host.includes("chatgpt.com") ||
      host.includes("chat.openai.com") ||
      isAppShell);
  if (!isGPT && !isGemini && !isAntigravity && !isDSH) return;

  const isStandalone =
    isAntigravity ||
    isDSH ||
    isAppShell ||
    window.matchMedia("(display-mode: standalone)").matches ||
    navigator.userAgent.includes("Electron") ||
    window.__AI_WP_FORCE_DESKTOP__ === true;

  const sceneKey = isAntigravity
    ? "desktop_antigravity"
    : isDSH
    ? "desktop_dsh"
    : isGPT
    ? isStandalone
      ? "desktop_gpt"
      : "web_gpt"
    : isStandalone
    ? "desktop_gemini"
    : "web_gemini";

  const siteType = isAntigravity
    ? "antigravity"
    : isDSH
    ? "dsh"
    : isGPT
    ? "gpt"
    : "gemini";

  window.__AI_WP_WS_OK__ = false;
  window.__AI_WP_WS_ERROR__ = false;
  window.__AI_WP_MEDIA_OK__ = false;
  window.__AI_WP_MEDIA_ERROR__ = false;
  window.__AI_WP_SCENE_ENABLED__ = true;
  window.__AI_WP_INK_MODE__ = "off";
  window.__AI_WP_LUMA__ = null;

  let ws = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let currentMediaKey = "";
  let autoScanTimer = null;
  let autoObserver = null;
  let lastTargetCfg = null;
  let autoActive = false;
  let detectedTheme = null;
  let lastSettings = {};
  let lastRawLuma = null;
  let currentInkMode = "";
  let videoSampleTimer = null;
  let sampleCanvas = null;
  let sampleCtx = null;

  function parseRgba(colorStr) {
    if (!colorStr || colorStr === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    const m = colorStr.match(
      /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/i
    );
    if (!m) return { r: 0, g: 0, b: 0, a: 0 };
    let a = 1;
    if (m[4] !== undefined) {
      a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    }
    return {
      r: parseFloat(m[1]),
      g: parseFloat(m[2]),
      b: parseFloat(m[3]),
      a: Number.isFinite(a) ? a : 1,
    };
  }

  function detectThemeTone() {
    const html = document.documentElement;
    const body = document.body;
    const classStr = `${html ? html.className : ""} ${body ? body.className : ""}`.toLowerCase();
    const dataTheme =
      (html && (html.getAttribute("data-theme") || html.getAttribute("data-color-scheme"))) ||
      (body && (body.getAttribute("data-theme") || body.getAttribute("data-color-scheme"))) ||
      "";
    if (body && body.hasAttribute("data-ds-dark-theme")) return "dark";
    if (/\bdark\b/.test(classStr) || /dark/i.test(dataTheme)) return "dark";
    if (/\blight\b/.test(classStr) || /light/i.test(dataTheme)) return "light";
    for (const el of [body, html]) {
      if (!el) continue;
      const bg = parseRgba(getComputedStyle(el).backgroundColor);
      if (bg.a >= 0.5) {
        const lum = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b;
        return lum < 140 ? "dark" : "light";
      }
      const fg = parseRgba(getComputedStyle(el).color);
      if (fg.a >= 0.5) {
        const fgLum = 0.2126 * fg.r + 0.7152 * fg.g + 0.0722 * fg.b;
        return fgLum > 140 ? "dark" : "light";
      }
    }
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  }

  function stopVideoSampler() {
    if (videoSampleTimer) {
      clearInterval(videoSampleTimer);
      videoSampleTimer = null;
    }
  }

  function clearAdaptiveInk() {
    stopVideoSampler();
    currentInkMode = "";
    lastRawLuma = null;
    window.__AI_WP_INK_MODE__ = "off";
    window.__AI_WP_LUMA__ = null;
    if (document.documentElement) {
      document.documentElement.removeAttribute("data-ai-wp-ink");
      document.documentElement.removeAttribute("data-ai-wp-busy");
    }
  }

  function sampleMediaLuminance(mediaEl) {
    if (!mediaEl) return null;
    const isVideo = mediaEl.tagName === "VIDEO";
    if (isVideo) {
      if (mediaEl.readyState < 2 || !mediaEl.videoWidth || !mediaEl.videoHeight) return null;
    } else {
      if (!mediaEl.complete || !mediaEl.naturalWidth || !mediaEl.naturalHeight) return null;
    }
    try {
      if (!sampleCanvas) {
        sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = 32;
        sampleCanvas.height = 32;
        sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
      }
      if (!sampleCtx) return null;
      sampleCtx.clearRect(0, 0, 32, 32);
      sampleCtx.drawImage(mediaEl, 0, 0, 32, 32);
      const data = sampleCtx.getImageData(0, 0, 32, 32).data;
      let sum = 0;
      let sumSq = 0;
      let wSum = 0;
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const i = (y * 32 + x) * 4;
          const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          // Give 2x weight to the main chat reading area (center-right)
          const w = x >= 7 && x <= 30 && y >= 3 && y <= 28 ? 2 : 1;
          sum += lum * w;
          sumSq += lum * lum * w;
          wSum += w;
        }
      }
      const mean = sum / wSum;
      const std = Math.sqrt(Math.max(0, sumSq / wSum - mean * mean));
      return { mean, std };
    } catch (e) {
      return null;
    }
  }

  function updateAdaptiveInk(mediaEl) {
    const html = document.documentElement;
    if (!html) return;
    const s = lastSettings || {};
    const mode = String(s.text_adapt || "auto").toLowerCase();
    const scrim = document.getElementById("ai-wp-scrim");
    const scrimAlpha = Number(s.scrim_opacity ?? 0.25);

    if (mode === "off") {
      currentInkMode = "";
      html.removeAttribute("data-ai-wp-ink");
      html.removeAttribute("data-ai-wp-busy");
      window.__AI_WP_INK_MODE__ = "off";
      if (scrim) scrim.style.backgroundColor = `rgba(10, 12, 18, ${scrimAlpha})`;
      return;
    }

    if (mediaEl) {
      const sampled = sampleMediaLuminance(mediaEl);
      if (sampled) lastRawLuma = sampled;
    }

    const opacity = Number(s.opacity ?? 0.85);
    const brightness = Number(s.brightness ?? 100);
    const contrast = Number(s.contrast ?? 100);
    const baseLuma = (detectedTheme || detectThemeTone()) === "light" ? 244 : 16;

    let effectiveLuma = null;
    let busy = "normal";
    if (lastRawLuma) {
      const l1 = Math.max(
        0,
        Math.min(255, (((lastRawLuma.mean / 255 - 0.5) * (contrast / 100) + 0.5) * (brightness / 100)) * 255)
      );
      effectiveLuma = l1 * opacity + baseLuma * (1 - opacity);
      const effStd = lastRawLuma.std * (contrast / 100) * opacity;
      busy = effStd >= 40 ? "high" : "normal";
    }

    let ink = mode === "dark" || mode === "light" ? mode : currentInkMode;
    if (mode === "auto") {
      if (effectiveLuma !== null) {
        if (scrimAlpha >= 0.5) {
          const lAfterDarkScrim = effectiveLuma * (1 - scrimAlpha) + 12 * scrimAlpha;
          ink = lAfterDarkScrim >= 140 ? "dark" : "light";
        } else if (currentInkMode === "dark") {
          ink = effectiveLuma >= 128 ? "dark" : "light";
        } else if (currentInkMode === "light") {
          ink = effectiveLuma > 142 ? "dark" : "light";
        } else {
          ink = effectiveLuma >= 136 ? "dark" : "light";
        }
      } else {
        // Fallback before first frame decodes: match base theme polarity
        ink = (detectedTheme || detectThemeTone()) === "light" ? "dark" : "light";
      }
    }

    currentInkMode = ink;
    html.setAttribute("data-ai-wp-ink", ink);
    html.setAttribute("data-ai-wp-busy", busy);
    window.__AI_WP_INK_MODE__ = ink;
    window.__AI_WP_LUMA__ = lastRawLuma
      ? {
          rawMean: Number(lastRawLuma.mean.toFixed(1)),
          rawStd: Number(lastRawLuma.std.toFixed(1)),
          effectiveLuma: Number((effectiveLuma ?? 0).toFixed(1)),
          busy,
        }
      : null;

    if (scrim) {
      if (ink === "dark") {
        // Soft bright veil preserves light wallpaper aesthetics while keeping dark ink crisp
        scrim.style.backgroundColor = `rgba(248, 250, 252, ${(scrimAlpha * 0.68).toFixed(3)})`;
      } else {
        scrim.style.backgroundColor = `rgba(10, 12, 18, ${scrimAlpha})`;
      }
    }
  }

  function clearAutoTransparency() {
    autoActive = false;
    if (autoScanTimer) {
      clearTimeout(autoScanTimer);
      autoScanTimer = null;
    }
    if (autoObserver) {
      autoObserver.disconnect();
      autoObserver = null;
    }
    document
      .querySelectorAll("[data-ai-wp-transparent], [data-ai-wp-frosted]")
      .forEach((el) => {
        el.removeAttribute("data-ai-wp-transparent");
        el.removeAttribute("data-ai-wp-frosted");
      });
    if (document.documentElement) {
      document.documentElement.removeAttribute("data-ai-wp-theme");
    }
  }

  function isExcludedElement(el, excludeSelector) {
    if (!el || el.nodeType !== 1) return true;
    if (el.id === "ai-wp-bg-root" || el.closest("#ai-wp-bg-root")) return true;
    const tag = el.tagName;
    if (
      tag === "SCRIPT" ||
      tag === "STYLE" ||
      tag === "LINK" ||
      tag === "SVG" ||
      tag === "IMG" ||
      tag === "VIDEO" ||
      tag === "CANVAS" ||
      tag === "IFRAME" ||
      tag === "WEBVIEW" ||
      tag === "BUTTON" ||
      tag === "INPUT" ||
      tag === "SELECT" ||
      tag === "PRE" ||
      tag === "CODE"
    ) {
      return true;
    }
    if (excludeSelector) {
      try {
        if (el.matches(excludeSelector) || el.closest(excludeSelector)) return true;
      } catch (e) {}
    }
    return false;
  }

  function scanAutoSurfaces() {
    if (!autoActive || !lastTargetCfg || !lastTargetCfg.auto_surface_transparent) return;
    if (!document.body) return;

    if (!detectedTheme) {
      detectedTheme = detectThemeTone();
    }
    document.documentElement.setAttribute("data-ai-wp-theme", detectedTheme);

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const excludeSelector = (lastTargetCfg.exclude_selectors || []).join(", ");
    const sidebarSelector = (
      lastTargetCfg.sidebar_selectors || ["aside", "nav", "[role='complementary']"]
    ).join(", ");

    const candidates = new Set();
    const points = [
      [Math.round(vw * 0.5), Math.round(vh * 0.25)],
      [Math.round(vw * 0.5), Math.round(vh * 0.5)],
      [Math.round(vw * 0.5), Math.round(vh * 0.78)],
      [Math.round(vw * 0.72), Math.round(vh * 0.45)],
      [Math.min(110, Math.round(vw * 0.1)), Math.round(vh * 0.45)],
      [Math.round(vw * 0.88), Math.round(vh * 0.5)],
    ];

    for (const [x, y] of points) {
      let stack = [];
      try {
        stack = document.elementsFromPoint(x, y) || [];
      } catch (e) {
        continue;
      }
      for (const hit of stack) {
        let cur = hit;
        while (cur && cur !== document.documentElement) {
          candidates.add(cur);
          cur = cur.parentElement;
        }
      }
    }

    // Track whether a frosted sidebar container has already been chosen so we never
    // stack multiple translucent backgrounds on nested sidebar wrappers.
    let sidebarEl = null;

    for (const el of candidates) {
      if (isExcludedElement(el, excludeSelector)) continue;
      if (el === document.body || el === document.documentElement) continue;
      const cs = getComputedStyle(el);
      const pos = cs.position;
      const zIdx = parseInt(cs.zIndex, 10);
      // Leave floating overlays / modals / popovers untouched.
      if ((pos === "fixed" || pos === "absolute") && Number.isFinite(zIdx) && zIdx >= 20) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 120 || rect.height < 120) continue;

      const bg = parseRgba(cs.backgroundColor);
      const alreadyTagged =
        el.hasAttribute("data-ai-wp-transparent") || el.hasAttribute("data-ai-wp-frosted");
      if (!alreadyTagged && bg.a < 0.85) continue;

      const isLeftSidebar =
        rect.left <= 12 &&
        rect.width >= 160 &&
        rect.width <= vw * 0.36 &&
        rect.height >= vh * 0.65;
      let matchesSidebar = isLeftSidebar;
      if (!matchesSidebar && sidebarSelector) {
        try {
          matchesSidebar = el.matches(sidebarSelector) && rect.height >= vh * 0.55;
        } catch (e) {}
      }

      if (matchesSidebar) {
        if (!sidebarEl || el.contains(sidebarEl)) {
          if (sidebarEl && sidebarEl !== el) {
            sidebarEl.removeAttribute("data-ai-wp-frosted");
            sidebarEl.setAttribute("data-ai-wp-transparent", "1");
          }
          sidebarEl = el;
          el.removeAttribute("data-ai-wp-transparent");
          el.setAttribute("data-ai-wp-frosted", "sidebar");
        } else if (sidebarEl.contains(el)) {
          el.removeAttribute("data-ai-wp-frosted");
          el.setAttribute("data-ai-wp-transparent", "1");
        }
        continue;
      }

      const isLargeShell =
        (rect.width >= vw * 0.34 && rect.height >= vh * 0.32) ||
        (rect.width >= vw * 0.55 && rect.height >= vh * 0.15);
      if (isLargeShell) {
        el.removeAttribute("data-ai-wp-frosted");
        el.setAttribute("data-ai-wp-transparent", "1");
      }
    }

    // Tag composer container around the primary chat textarea/contenteditable as frosted.
    const inputs = document.querySelectorAll("textarea, [contenteditable='true']");
    for (const inp of inputs) {
      if (isExcludedElement(inp.parentElement, excludeSelector)) continue;
      const ir = inp.getBoundingClientRect();
      if (ir.width < 180 || ir.height < 16 || ir.bottom < vh * 0.55) continue;
      let cur = inp.parentElement;
      for (let depth = 0; cur && depth < 5 && cur !== document.body; depth++) {
        if (isExcludedElement(cur, excludeSelector)) break;
        const cr = cur.getBoundingClientRect();
        if (cr.width >= vw * 0.25 && cr.width <= vw * 0.85 && cr.height <= vh * 0.45) {
          const cbg = parseRgba(getComputedStyle(cur).backgroundColor);
          if (cbg.a >= 0.6 || cur.getAttribute("data-ai-wp-frosted") === "composer") {
            cur.removeAttribute("data-ai-wp-transparent");
            cur.setAttribute("data-ai-wp-frosted", "composer");
            break;
          }
        }
        cur = cur.parentElement;
      }
    }
  }

  function scheduleAutoScan(delay) {
    if (!autoActive) return;
    if (autoScanTimer) clearTimeout(autoScanTimer);
    autoScanTimer = setTimeout(() => {
      autoScanTimer = null;
      scanAutoSurfaces();
    }, delay);
  }

  function ensureAutoObserver() {
    if (autoObserver || !document.body) return;
    autoObserver = new MutationObserver(() => {
      scheduleAutoScan(180);
    });
    autoObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
  }

  function ensureLayer() {
    let root = document.getElementById("ai-wp-bg-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "ai-wp-bg-root";
      Object.assign(root.style, {
        position: "fixed",
        inset: "0",
        zIndex: "0",
        pointerEvents: "none",
        overflow: "hidden",
        backgroundColor: "transparent",
      });

      const mediaHost = document.createElement("div");
      mediaHost.id = "ai-wp-media-host";
      Object.assign(mediaHost.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
      });

      const scrim = document.createElement("div");
      scrim.id = "ai-wp-scrim";
      Object.assign(scrim.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
        transition: "background-color 0.25s ease",
      });

      root.appendChild(mediaHost);
      root.appendChild(scrim);
      (document.body || document.documentElement).prepend(root);
    }
    return root;
  }

  function ensureStyleTag() {
    let styleEl = document.getElementById("ai-wp-injected-style");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "ai-wp-injected-style";
      (document.head || document.documentElement).appendChild(styleEl);
    }
    return styleEl;
  }

  function buildAdaptiveCss() {
    let css = `
      /* ---- Adaptive Contrast Palette (automatically reacts to wallpaper luminance) ---- */
      html[data-ai-wp-ink='dark'] {
        color-scheme: light !important;
        --ai-wp-ink-1: #0b1220;
        --ai-wp-ink-2: #1e293b;
        --ai-wp-ink-3: #334155;
        --ai-wp-link: #1d4ed8;
        --ai-wp-border: rgba(15, 23, 42, 0.16);
        --ai-wp-surface-sidebar: rgba(255, 255, 255, 0.72);
        --ai-wp-surface-composer: rgba(255, 255, 255, 0.82);
        --ai-wp-surface-card: rgba(255, 255, 255, 0.74);
        --ai-wp-surface-elevated: rgba(255, 255, 255, 0.94);
        --ai-wp-surface-hover: rgba(15, 23, 42, 0.08);
        --ai-wp-code-bg: rgba(241, 245, 249, 0.90);
        --ai-wp-code-fg: #0f172a;
        --ai-wp-shadow: 0 1px 2px rgba(255, 255, 255, 0.70);
      }
      html[data-ai-wp-ink='dark'][data-ai-wp-busy='high'] {
        --ai-wp-shadow: 0 1px 2px rgba(255, 255, 255, 0.92), 0 0 8px rgba(255, 255, 255, 0.62);
      }

      html[data-ai-wp-ink='light'] {
        color-scheme: dark !important;
        --ai-wp-ink-1: #f8fafc;
        --ai-wp-ink-2: #e2e8f0;
        --ai-wp-ink-3: #cbd5e1;
        --ai-wp-link: #7dd3fc;
        --ai-wp-border: rgba(255, 255, 255, 0.16);
        --ai-wp-surface-sidebar: rgba(16, 18, 24, 0.58);
        --ai-wp-surface-composer: rgba(24, 26, 34, 0.68);
        --ai-wp-surface-card: rgba(20, 22, 30, 0.62);
        --ai-wp-surface-elevated: rgba(24, 26, 34, 0.94);
        --ai-wp-surface-hover: rgba(255, 255, 255, 0.10);
        --ai-wp-code-bg: rgba(14, 16, 22, 0.84);
        --ai-wp-code-fg: #f1f5f9;
        --ai-wp-shadow: 0 1px 2px rgba(0, 0, 0, 0.58);
      }
      html[data-ai-wp-ink='light'][data-ai-wp-busy='high'] {
        --ai-wp-shadow: 0 1px 3px rgba(0, 0, 0, 0.82), 0 0 8px rgba(0, 0, 0, 0.50);
      }

      /* Base readable ink + micro-halo over wallpaper */
      html[data-ai-wp-ink],
      html[data-ai-wp-ink] body {
        color: var(--ai-wp-ink-1) !important;
      }
      html[data-ai-wp-ink] main p,
      html[data-ai-wp-ink] main li,
      html[data-ai-wp-ink] main h1,
      html[data-ai-wp-ink] main h2,
      html[data-ai-wp-ink] main h3,
      html[data-ai-wp-ink] main h4,
      html[data-ai-wp-ink] main blockquote,
      html[data-ai-wp-ink] nav a,
      html[data-ai-wp-ink] aside a {
        text-shadow: var(--ai-wp-shadow);
      }
      html[data-ai-wp-ink] textarea::placeholder,
      html[data-ai-wp-ink] input::placeholder {
        color: var(--ai-wp-ink-3) !important;
        opacity: 0.88 !important;
      }

      /* Lift washed-out gray utility classes across all clients */
      html[data-ai-wp-ink] .text-muted-foreground,
      html[data-ai-wp-ink] .text-token-text-secondary,
      html[data-ai-wp-ink] .text-token-text-tertiary,
      html[data-ai-wp-ink] .text-gray-400,
      html[data-ai-wp-ink] .text-gray-500,
      html[data-ai-wp-ink] .text-zinc-400,
      html[data-ai-wp-ink] .text-zinc-500,
      html[data-ai-wp-ink] .text-slate-400,
      html[data-ai-wp-ink] .text-slate-500,
      html[data-ai-wp-ink] .text-neutral-400,
      html[data-ai-wp-ink] .text-neutral-500 {
        color: var(--ai-wp-ink-3) !important;
      }
      html[data-ai-wp-ink='dark'] [class*='text-white/']:not(button):not([role='button']) {
        color: var(--ai-wp-ink-2) !important;
      }
      html[data-ai-wp-ink='light'] [class*='text-black/']:not(button):not([role='button']) {
        color: var(--ai-wp-ink-2) !important;
      }

      /* Keep terminals, syntax-highlighted code, and solid controls crisp without text-shadow bleed */
      html[data-ai-wp-ink] pre,
      html[data-ai-wp-ink] pre *,
      html[data-ai-wp-ink] code,
      html[data-ai-wp-ink] .xterm,
      html[data-ai-wp-ink] .xterm *,
      html[data-ai-wp-ink] [data-sidebar-terminal],
      html[data-ai-wp-ink] [data-sidebar-terminal] *,
      html[data-ai-wp-ink] [role='dialog'],
      html[data-ai-wp-ink] [role='menu'],
      html[data-ai-wp-ink] [role='listbox'],
      html[data-ai-wp-ink] [role='tooltip'],
      html[data-ai-wp-ink] button,
      html[data-ai-wp-ink] input,
      html[data-ai-wp-ink] textarea {
        text-shadow: none !important;
      }
    `;

    if (siteType === "gpt") {
      css += `
        /* ---- ChatGPT (Web & Desktop app://) adaptive tokens ---- */
        html[data-ai-wp-ink],
        html[data-ai-wp-ink] body,
        html[data-ai-wp-ink] .dark,
        html[data-ai-wp-ink] .light {
          --text-primary: var(--ai-wp-ink-1) !important;
          --text-secondary: var(--ai-wp-ink-2) !important;
          --text-tertiary: var(--ai-wp-ink-3) !important;
          --text-quaternary: var(--ai-wp-ink-3) !important;
          --icon-primary: var(--ai-wp-ink-1) !important;
          --icon-secondary: var(--ai-wp-ink-2) !important;
          --icon-tertiary: var(--ai-wp-ink-3) !important;
          --color-text-primary: var(--ai-wp-ink-1) !important;
          --color-text-secondary: var(--ai-wp-ink-2) !important;
          --color-text-tertiary: var(--ai-wp-ink-3) !important;
          --color-text-disabled: var(--ai-wp-ink-3) !important;
          --color-text-toolbar-action: var(--ai-wp-ink-2) !important;
          --color-text-emphasis: var(--ai-wp-ink-1) !important;
          --color-text-composer-primary: var(--ai-wp-ink-1) !important;
          --color-text-user-message: var(--ai-wp-ink-1) !important;
          --color-text-execution-output-label: var(--ai-wp-ink-3) !important;
          --color-token-foreground: var(--ai-wp-ink-1) !important;
          --color-token-text-primary: var(--ai-wp-ink-1) !important;
          --color-token-text-secondary: var(--ai-wp-ink-2) !important;
          --color-token-text-tertiary: var(--ai-wp-ink-3) !important;
          --color-token-text-link-foreground: var(--ai-wp-link) !important;
          --app-color-text-foreground: var(--ai-wp-ink-1) !important;
          --app-color-text-foreground-secondary: var(--ai-wp-ink-2) !important;
          --app-color-text-foreground-tertiary: var(--ai-wp-ink-3) !important;
          --app-color-text-button-tertiary: var(--ai-wp-ink-2) !important;
          --app-color-icon-primary: var(--ai-wp-ink-1) !important;
          --app-color-icon-secondary: var(--ai-wp-ink-2) !important;
          --app-color-icon-tertiary: var(--ai-wp-ink-3) !important;
          --wb-text-primary: var(--ai-wp-ink-1) !important;
          --wb-text-tertiary: var(--ai-wp-ink-3) !important;
          --codex-base-ink: var(--ai-wp-ink-1) !important;
          --wallpaper-sidebar-text: var(--ai-wp-ink-1) !important;
          --input-text-color: var(--ai-wp-ink-1) !important;
          --input-placeholder-text-color: var(--ai-wp-ink-3) !important;
          --user-message-text-color: var(--ai-wp-ink-1) !important;
          --link: var(--ai-wp-link) !important;
          --link-primary-text-color: var(--ai-wp-link) !important;
          --wb-border: var(--ai-wp-border) !important;
          --app-color-border: var(--ai-wp-border) !important;
          --color-token-input-border: var(--ai-wp-border) !important;
          --input-outline-border-color: var(--ai-wp-border) !important;
          --message-surface: var(--ai-wp-surface-card) !important;
          --main-surface-secondary: var(--ai-wp-surface-card) !important;
          --sidebar-surface-primary: var(--ai-wp-surface-sidebar) !important;
          --app-color-background-elevated-primary: var(--ai-wp-surface-elevated) !important;
          --app-color-background-elevated-primary-opaque: var(--ai-wp-surface-elevated) !important;
          --color-background-primary-soft: var(--ai-wp-surface-card) !important;
          --wb-interactive-secondary-hover: var(--ai-wp-surface-hover) !important;
        }
        html[data-ai-wp-ink] [role='dialog'],
        html[data-ai-wp-ink] [role='menu'],
        html[data-ai-wp-ink] [role='listbox'] {
          background-color: var(--ai-wp-surface-elevated) !important;
          color: var(--ai-wp-ink-1) !important;
          border-color: var(--ai-wp-border) !important;
        }
        html[data-ai-wp-ink] pre {
          background-color: var(--ai-wp-code-bg) !important;
          color: var(--ai-wp-code-fg) !important;
        }
      `;
    } else if (siteType === "gemini") {
      css += `
        /* ---- Gemini (Web & Edge App-Mode) adaptive tokens ---- */
        html[data-ai-wp-ink],
        html[data-ai-wp-ink] body,
        html[data-ai-wp-ink] chat-app {
          --gem-sys-color--on-surface: var(--ai-wp-ink-1) !important;
          --gem-sys-color--on-surface-variant: var(--ai-wp-ink-2) !important;
          --gem-sys-color--outline: var(--ai-wp-border) !important;
          --gem-sys-color--outline-variant: var(--ai-wp-border) !important;
          --gem-sys-color--surface-container: var(--ai-wp-surface-card) !important;
          --gem-sys-color--surface-container-low: var(--ai-wp-surface-sidebar) !important;
          --gem-sys-color--surface-container-high: var(--ai-wp-surface-elevated) !important;
          --gem-sys-color--surface-container-highest: var(--ai-wp-surface-elevated) !important;
          --mat-sys-on-surface: var(--ai-wp-ink-1) !important;
          --mat-sys-on-surface-variant: var(--ai-wp-ink-2) !important;
          --gm3-sys-color-on-surface: var(--ai-wp-ink-1) !important;
          --gm3-sys-color-on-surface-variant: var(--ai-wp-ink-2) !important;
          --bard-color-on-surface: var(--ai-wp-ink-1) !important;
          --bard-color-on-surface-variant: var(--ai-wp-ink-2) !important;
          --mdc-theme-text-primary-on-background: var(--ai-wp-ink-1) !important;
          --mdc-theme-text-secondary-on-background: var(--ai-wp-ink-2) !important;
          --mat-menu-container-color: var(--ai-wp-surface-elevated) !important;
          --mdc-dialog-container-color: var(--ai-wp-surface-elevated) !important;
          color: var(--ai-wp-ink-1) !important;
        }
        html[data-ai-wp-ink] model-response,
        html[data-ai-wp-ink] user-query,
        html[data-ai-wp-ink] .markdown,
        html[data-ai-wp-ink] bard-sidenav,
        html[data-ai-wp-ink] bard-sidenav a,
        html[data-ai-wp-ink] bard-sidenav button,
        html[data-ai-wp-ink] input-area-v2,
        html[data-ai-wp-ink] rich-textarea,
        html[data-ai-wp-ink] .ql-editor {
          color: var(--ai-wp-ink-1) !important;
        }
        html[data-ai-wp-ink] .ql-editor.ql-blank::before {
          color: var(--ai-wp-ink-3) !important;
          opacity: 0.9 !important;
        }
        html[data-ai-wp-ink] .markdown a {
          color: var(--ai-wp-link) !important;
        }
        html[data-ai-wp-ink] div.simplified-file-uploader,
        html[data-ai-wp-ink] .mat-mdc-menu-panel,
        html[data-ai-wp-ink] .mdc-dialog__surface {
          background-color: var(--ai-wp-surface-elevated) !important;
          color: var(--ai-wp-ink-1) !important;
        }
        html[data-ai-wp-ink] pre {
          background-color: var(--ai-wp-code-bg) !important;
          color: var(--ai-wp-code-fg) !important;
        }
      `;
    } else if (siteType === "antigravity") {
      css += `
        /* ---- Antigravity Desktop (Electron Hub UI, CDP 9224) adaptive tokens ---- */
        html[data-ai-wp-ink],
        html[data-ai-wp-ink] body,
        html[data-ai-wp-ink] .dark,
        html[data-ai-wp-ink] .light {
          --foreground: var(--ai-wp-ink-1) !important;
          --color-foreground: var(--ai-wp-ink-1) !important;
          --syntax-default-fg: var(--ai-wp-ink-1) !important;
          --secondary-foreground: var(--ai-wp-ink-2) !important;
          --color-secondary-foreground: var(--ai-wp-ink-2) !important;
          --muted-foreground: var(--ai-wp-ink-3) !important;
          --color-muted-foreground: var(--ai-wp-ink-3) !important;
          --placeholder: var(--ai-wp-ink-3) !important;
          --color-placeholder: var(--ai-wp-ink-3) !important;
          --color-editorLineNumber-foreground: var(--ai-wp-ink-3) !important;
          --link: var(--ai-wp-link) !important;
          --color-link: var(--ai-wp-link) !important;
          --code-foreground: var(--ai-wp-code-fg) !important;
          --border: var(--ai-wp-border) !important;
          --color-border: var(--ai-wp-border) !important;
          --card-border: var(--ai-wp-border) !important;
          --color-card-border: var(--ai-wp-border) !important;
          --glass-border: var(--ai-wp-border) !important;
          --muted: var(--ai-wp-surface-hover) !important;
          --color-muted: var(--ai-wp-surface-hover) !important;
          --secondary: var(--ai-wp-surface-hover) !important;
          --color-secondary: var(--ai-wp-surface-hover) !important;
          --sidebar-muted: var(--ai-wp-surface-hover) !important;
          --sidebar-secondary: var(--ai-wp-surface-hover) !important;
          --popover: var(--ai-wp-surface-elevated) !important;
          --color-popover: var(--ai-wp-surface-elevated) !important;
          --card: var(--ai-wp-surface-card) !important;
          --color-card: var(--ai-wp-surface-card) !important;
          --color-sidebar: var(--ai-wp-surface-sidebar) !important;
          --primary-foreground: #ffffff !important;
          --color-primary-foreground: #ffffff !important;
          --cta-foreground: #ffffff !important;
        }
        /* Keep top-right window controls readable over both bright and dark wallpapers */
        html[data-ai-wp-ink] body > div.fixed {
          color: var(--ai-wp-ink-1) !important;
        }
        /* Ensure floating menus, dialogs, and tooltips stay high-contrast in dark-ink mode */
        html[data-ai-wp-ink='dark'] [role='dialog'],
        html[data-ai-wp-ink='dark'] [role='alertdialog'],
        html[data-ai-wp-ink='dark'] [role='menu'],
        html[data-ai-wp-ink='dark'] [role='listbox'],
        html[data-ai-wp-ink='dark'] [role='tooltip'] {
          background-color: var(--ai-wp-surface-elevated) !important;
          color: var(--ai-wp-ink-1) !important;
          border-color: var(--ai-wp-border) !important;
        }
        html[data-ai-wp-ink] pre {
          background-color: var(--ai-wp-code-bg) !important;
          color: var(--ai-wp-code-fg) !important;
        }
      `;
    } else if (siteType === "dsh") {
      css += `
        /* ---- DeepSeek Harness Web UI (127.0.0.1:3080) adaptive tokens ---- */
        html[data-ai-wp-ink] body,
        html[data-ai-wp-ink] body[data-ds-dark-theme],
        html[data-ai-wp-ink] body:not([data-ds-dark-theme]) {
          --dsw-alias-label-primary: var(--ai-wp-ink-1) !important;
          --dsw-alias-label-primary-foreground: var(--ai-wp-ink-1) !important;
          --dsw-alias-hovercard-label-primary: var(--ai-wp-ink-1) !important;
          --dsw-alias-label-secondary: var(--ai-wp-ink-2) !important;
          --dsw-alias-label-primary-dimmed: var(--ai-wp-ink-2) !important;
          --dsw-alias-hovercard-label-secondary: var(--ai-wp-ink-2) !important;
          --dsw-alias-menu-icon: var(--ai-wp-ink-2) !important;
          --dsw-alias-label-tertiary: var(--ai-wp-ink-3) !important;
          --dsw-alias-label-quaternary: var(--ai-wp-ink-3) !important;
          --dsw-alias-label-caption: var(--ai-wp-ink-3) !important;
          --dsw-alias-label-dimmed: var(--ai-wp-ink-3) !important;
          --dsw-alias-markdown-placeholder: var(--ai-wp-ink-3) !important;
          --dsw-alias-hovercard-label-tertiary: var(--ai-wp-ink-3) !important;
          --dsw-alias-link: var(--ai-wp-link) !important;
          --dsw-alias-border-l1: var(--ai-wp-border) !important;
          --dsw-alias-border-l2: var(--ai-wp-border) !important;
          --dsw-alias-border-l3: var(--ai-wp-border) !important;
          --dsw-specific-sidebar-fill: var(--ai-wp-surface-sidebar) !important;
          --dsw-alias-bg-l1: var(--ai-wp-surface-card) !important;
          --dsw-alias-bg-l2: var(--ai-wp-surface-card) !important;
          --dsw-alias-card-fill: var(--ai-wp-surface-card) !important;
          --dsw-alias-settings-card-fill: var(--ai-wp-surface-card) !important;
          --dsw-alias-turn-trigger-bg: var(--ai-wp-surface-card) !important;
          --dsw-menu-surface-fill: var(--ai-wp-surface-elevated) !important;
          --dsw-alias-hovercard-bg: var(--ai-wp-surface-elevated) !important;
          --dsw-alias-interactive-bg-hover: var(--ai-wp-surface-hover) !important;
          --dsw-alias-label-on-color: #ffffff !important;
        }
        html[data-ai-wp-ink] pre:not([data-sidebar-terminal] pre) {
          background-color: var(--ai-wp-code-bg) !important;
          color: var(--ai-wp-code-fg) !important;
        }
      `;
    }
    return css;
  }

  function buildSiteCss(selectorConfig, enabled, surfaceBlur) {
    if (!enabled) return "";
    const targetCfg = selectorConfig?.targets?.[siteType];
    if (!targetCfg) return "";

    const transparentList = (targetCfg.transparent_selectors || []).join(",\n");
    const blurList = (targetCfg.surface_blur_selectors || []).join(",\n");

    let css = `
      /* Raise only the main SPA mount container above #ai-wp-bg-root.
         Never override position/z-index on all body > * children, or fixed window
         controls (e.g. Antigravity minimize/maximize/close) and portals get pushed off-screen! */
      body > #root,
      body > #app,
      body > #__next,
      body > chat-app,
      body > main {
        position: relative;
        z-index: 1;
      }
      #ai-wp-bg-root {
        z-index: 0 !important;
      }
    `;

    if (transparentList) {
      css += `
        ${transparentList} {
          background-color: transparent !important;
          background-image: none !important;
        }
      `;
    }

    if (blurList && surfaceBlur > 0) {
      css += `
        ${blurList} {
          backdrop-filter: blur(${surfaceBlur}px) !important;
          -webkit-backdrop-filter: blur(${surfaceBlur}px) !important;
        }
      `;
    }

    if (targetCfg.custom_css) {
      css += "\n" + targetCfg.custom_css;
    }

    css += "\n" + buildAdaptiveCss();
    return css;
  }

  function applyState(payload) {
    if (!payload) return;
    const settings = payload.settings || {};
    const selectors = payload.selectors || {};
    const scenes = settings.scenes || {};
    const enabled = Boolean(scenes[sceneKey]);
    const targetMap = settings.target_wallpapers || {};
    const wp =
      targetMap[sceneKey] ||
      targetMap[siteType] ||
      settings.active_wallpaper ||
      null;
    const targetCfg = selectors?.targets?.[siteType] || null;
    lastTargetCfg = targetCfg;
    lastSettings = settings;
    window.__AI_WP_SCENE_ENABLED__ = enabled;

    const root = ensureLayer();
    const styleEl = ensureStyleTag();

    if (!enabled || !wp || !wp.media_url) {
      root.style.display = "none";
      styleEl.textContent = "";
      window.__AI_WP_MEDIA_OK__ = false;
      window.__AI_WP_MEDIA_ERROR__ = false;
      clearAutoTransparency();
      clearAdaptiveInk();
      const existingVideo = root.querySelector("video");
      if (existingVideo) existingVideo.pause();
      return;
    }

    // Detect base theme before transparent CSS overrides body background.
    if (!detectedTheme) {
      detectedTheme = detectThemeTone();
    }

    root.style.display = "block";
    styleEl.textContent = buildSiteCss(
      selectors,
      true,
      Number(settings.surface_blur ?? 8)
    );

    if (targetCfg?.auto_surface_transparent) {
      autoActive = true;
      ensureAutoObserver();
      scanAutoSurfaces();
      scheduleAutoScan(400);
    } else {
      clearAutoTransparency();
    }

    const mediaHost = document.getElementById("ai-wp-media-host");

    const fullUrl = wp.media_url.startsWith("http")
      ? wp.media_url
      : `${SERVER_HTTP}${wp.media_url}`;
    const isVideo = wp.media_type === "video";
    const mediaKey = `${wp.media_type}|${fullUrl}`;

    let mediaEl = mediaHost.firstElementChild;
    if (currentMediaKey !== mediaKey || !mediaEl) {
      stopVideoSampler();
      lastRawLuma = null;
      currentInkMode = "";
      mediaHost.innerHTML = "";
      if (isVideo) {
        mediaEl = document.createElement("video");
        mediaEl.crossOrigin = "anonymous";
        mediaEl.src = fullUrl;
        mediaEl.autoplay = true;
        mediaEl.loop = true;
        mediaEl.muted = true;
        mediaEl.playsInline = true;
      } else {
        mediaEl = document.createElement("img");
        mediaEl.crossOrigin = "anonymous";
        mediaEl.src = fullUrl;
        mediaEl.alt = "";
      }
      Object.assign(mediaEl.style, {
        width: "100%",
        height: "100%",
        display: "block",
        transformOrigin: "center center",
        transition: "filter 0.12s linear, opacity 0.12s linear",
      });
      // Track whether the media actually decoded. Desktop shells with strict CSP
      // can block local media silently; app.py reads these flags to decide if a
      // CSP-bypassed reload is needed.
      window.__AI_WP_MEDIA_OK__ = false;
      window.__AI_WP_MEDIA_ERROR__ = false;
      const onReady = () => {
        window.__AI_WP_MEDIA_OK__ = true;
        window.__AI_WP_MEDIA_ERROR__ = false;
        updateAdaptiveInk(mediaEl);
      };
      mediaEl.addEventListener(isVideo ? "loadeddata" : "load", onReady);
      if (isVideo) {
        mediaEl.addEventListener("playing", () => updateAdaptiveInk(mediaEl));
        mediaEl.addEventListener("seeked", () => updateAdaptiveInk(mediaEl));
      }
      mediaEl.addEventListener("error", () => {
        window.__AI_WP_MEDIA_OK__ = false;
        window.__AI_WP_MEDIA_ERROR__ = true;
      });
      mediaHost.appendChild(mediaEl);
      currentMediaKey = mediaKey;

      if (isVideo) {
        videoSampleTimer = setInterval(() => {
          if (document.hidden || !mediaEl || mediaEl.paused || mediaEl.readyState < 2) return;
          if (String(lastSettings.text_adapt || "auto").toLowerCase() !== "auto") return;
          updateAdaptiveInk(mediaEl);
        }, 1800);
      }
    }

    const opacity = Number(settings.opacity ?? 0.85);
    const brightness = Number(settings.brightness ?? 100);
    const contrast = Number(settings.contrast ?? 100);
    const saturate = Number(settings.saturate ?? 100);
    const hue = Number(settings.hue ?? 0);
    const blur = Number(settings.blur ?? 0);
    const fit = settings.fit || "cover";
    const scale = Number(settings.scale ?? 1.0);
    const posX = Number(settings.pos_x ?? 50);
    const posY = Number(settings.pos_y ?? 50);
    const speed = Number(settings.playback_rate ?? 1.0);
    const paused = Boolean(settings.paused);

    mediaEl.style.opacity = String(opacity);
    mediaEl.style.objectFit = fit;
    mediaEl.style.objectPosition = `${posX}% ${posY}%`;
    mediaEl.style.transform = `scale(${scale})`;
    mediaEl.style.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) hue-rotate(${hue}deg) blur(${blur}px)`;

    if (isVideo && mediaEl.tagName === "VIDEO") {
      mediaEl.playbackRate = Math.max(0.1, Math.min(4.0, speed));
      if (paused) {
        mediaEl.pause();
      } else {
        mediaEl.play().catch(() => {});
      }
    }

    // Recompute adaptive ink & scrim immediately (also reacts live to slider changes)
    updateAdaptiveInk(mediaEl);
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      ws = new WebSocket(SERVER_WS);
    } catch (e) {
      window.__AI_WP_WS_OK__ = false;
      window.__AI_WP_WS_ERROR__ = true;
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      reconnectAttempts = 0;
      window.__AI_WP_WS_OK__ = true;
      window.__AI_WP_WS_ERROR__ = false;
      ws.send(JSON.stringify({ type: "hello", target: sceneKey, url: location.href }));
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "state") {
          applyState(msg.data);
        }
      } catch (e) {}
    };

    ws.onclose = () => {
      window.__AI_WP_WS_OK__ = false;
      scheduleReconnect();
    };

    ws.onerror = () => {
      window.__AI_WP_WS_OK__ = false;
      window.__AI_WP_WS_ERROR__ = true;
      try {
        ws.close();
      } catch (e) {}
    };
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    const delays = [200, 400, 800, 1500, 3000];
    const delay = delays[Math.min(reconnectAttempts, delays.length - 1)];
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  let rootObserver = null;
  const onResize = () => scheduleAutoScan(200);

  window.__AI_WP_CLEANUP__ = () => {
    clearAutoTransparency();
    clearAdaptiveInk();
    window.removeEventListener("resize", onResize);
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (rootObserver) {
      rootObserver.disconnect();
      rootObserver = null;
    }
    if (ws) {
      try {
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      } catch (e) {}
      ws = null;
    }
    window.__AI_WALLPAPER_STUDIO_INJECTED__ = false;
  };

  const start = () => {
    ensureLayer();
    connect();
    window.addEventListener("resize", onResize, { passive: true });
    // Re-attach if SPA frameworks wipe body children
    rootObserver = new MutationObserver(() => {
      if (document.body && !document.getElementById("ai-wp-bg-root")) {
        ensureLayer();
      }
    });
    rootObserver.observe(document.documentElement, { childList: true, subtree: false });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
