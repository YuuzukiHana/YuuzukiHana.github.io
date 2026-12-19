(function () {
  if (window.__AI_WALLPAPER_STUDIO_INJECTED__) return;
  window.__AI_WALLPAPER_STUDIO_INJECTED__ = true;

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
  window.__AI_WP_MEDIA_OK__ = false;
  window.__AI_WP_MEDIA_ERROR__ = false;
  window.__AI_WP_SCENE_ENABLED__ = true;

  let ws = null;
  let reconnectTimer = null;
  let currentMediaKey = "";
  let autoScanTimer = null;
  let autoObserver = null;
  let lastTargetCfg = null;
  let autoActive = false;
  let detectedTheme = null;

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
        transition: "background-color 0.15s ease",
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
    window.__AI_WP_SCENE_ENABLED__ = enabled;

    const root = ensureLayer();
    const styleEl = ensureStyleTag();

    if (!enabled || !wp || !wp.media_url) {
      root.style.display = "none";
      styleEl.textContent = "";
      window.__AI_WP_MEDIA_OK__ = false;
      window.__AI_WP_MEDIA_ERROR__ = false;
      clearAutoTransparency();
      const existingVideo = root.querySelector("video");
      if (existingVideo) existingVideo.pause();
      return;
    }

    // Detect base theme before transparent CSS overrides body background.
    if (targetCfg?.auto_surface_transparent && !detectedTheme) {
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
    const scrim = document.getElementById("ai-wp-scrim");

    const fullUrl = wp.media_url.startsWith("http")
      ? wp.media_url
      : `${SERVER_HTTP}${wp.media_url}`;
    const isVideo = wp.media_type === "video";
    const mediaKey = `${wp.media_type}|${fullUrl}`;

    let mediaEl = mediaHost.firstElementChild;
    if (currentMediaKey !== mediaKey || !mediaEl) {
      mediaHost.innerHTML = "";
      if (isVideo) {
        mediaEl = document.createElement("video");
        mediaEl.src = fullUrl;
        mediaEl.autoplay = true;
        mediaEl.loop = true;
        mediaEl.muted = true;
        mediaEl.playsInline = true;
        mediaEl.crossOrigin = "anonymous";
      } else {
        mediaEl = document.createElement("img");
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
      mediaEl.addEventListener(isVideo ? "loadeddata" : "load", () => {
        window.__AI_WP_MEDIA_OK__ = true;
        window.__AI_WP_MEDIA_ERROR__ = false;
      });
      mediaEl.addEventListener("error", () => {
        window.__AI_WP_MEDIA_OK__ = false;
        window.__AI_WP_MEDIA_ERROR__ = true;
      });
      mediaHost.appendChild(mediaEl);
      currentMediaKey = mediaKey;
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
    const scrimAlpha = Number(settings.scrim_opacity ?? 0.25);

    mediaEl.style.opacity = String(opacity);
    mediaEl.style.objectFit = fit;
    mediaEl.style.objectPosition = `${posX}% ${posY}%`;
    mediaEl.style.transform = `scale(${scale})`;
    mediaEl.style.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) hue-rotate(${hue}deg) blur(${blur}px)`;

    scrim.style.backgroundColor = `rgba(10, 12, 18, ${scrimAlpha})`;

    if (isVideo && mediaEl.tagName === "VIDEO") {
      mediaEl.playbackRate = Math.max(0.1, Math.min(4.0, speed));
      if (paused) {
        mediaEl.pause();
      } else {
        mediaEl.play().catch(() => {});
      }
    }
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      ws = new WebSocket(SERVER_WS);
    } catch (e) {
      window.__AI_WP_WS_OK__ = false;
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      window.__AI_WP_WS_OK__ = true;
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
      try {
        ws.close();
      } catch (e) {}
    };
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 3000);
  }

  const start = () => {
    ensureLayer();
    connect();
    window.addEventListener("resize", () => scheduleAutoScan(200), { passive: true });
    // Re-attach if SPA frameworks wipe body children
    const observer = new MutationObserver(() => {
      if (document.body && !document.getElementById("ai-wp-bg-root")) {
        ensureLayer();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: false });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
