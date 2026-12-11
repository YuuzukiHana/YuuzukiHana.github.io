(function () {
  if (window.__AI_WALLPAPER_STUDIO_INJECTED__) return;
  window.__AI_WALLPAPER_STUDIO_INJECTED__ = true;

  const SERVER_HTTP = "http://127.0.0.1:23333";
  const SERVER_WS = "ws://127.0.0.1:23333/ws";

  const host = location.hostname;
  // The Windows desktop client renders the ChatGPT UI on an app:// shell
  // (app://-/index.html), where location.hostname is just "-" and none of the
  // chatgpt.com checks below would match. Treat that shell as the GPT desktop app.
  const isAppShell = location.protocol === "app:" || host === "-" || host === "";
  const isGemini = host.includes("gemini.google.com");
  const isGPT =
    host.includes("chatgpt.com") ||
    host.includes("chat.openai.com") ||
    (isAppShell && !isGemini);
  if (!isGPT && !isGemini) return;

  const isStandalone =
    isAppShell ||
    window.matchMedia("(display-mode: standalone)").matches ||
    navigator.userAgent.includes("Electron") ||
    window.__AI_WP_FORCE_DESKTOP__ === true;

  const sceneKey = isGPT
    ? isStandalone
      ? "desktop_gpt"
      : "web_gpt"
    : isStandalone
    ? "desktop_gemini"
    : "web_gemini";

  const siteType = isGPT ? "gpt" : "gemini";

  let ws = null;
  let reconnectTimer = null;
  let currentMediaKey = "";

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
      /* Ensure app root stacks above the background layer without blocking clicks */
      body > *:not(#ai-wp-bg-root) {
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
    const wp = settings.active_wallpaper || null;

    const root = ensureLayer();
    const styleEl = ensureStyleTag();

    if (!enabled || !wp || !wp.media_url) {
      root.style.display = "none";
      styleEl.textContent = "";
      window.__AI_WP_MEDIA_OK__ = false;
      const existingVideo = root.querySelector("video");
      if (existingVideo) existingVideo.pause();
      return;
    }

    root.style.display = "block";
    styleEl.textContent = buildSiteCss(
      selectors,
      true,
      Number(settings.surface_blur ?? 8)
    );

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
      // Track whether the media actually decoded. The desktop client's app:// shell
      // ships default-src 'none', so a blocked load looks identical to "still loading"
      // unless we flag it; app.py reads this to decide if a CSP-bypassed reload is needed.
      window.__AI_WP_MEDIA_OK__ = false;
      mediaEl.addEventListener(isVideo ? "loadeddata" : "load", () => {
        window.__AI_WP_MEDIA_OK__ = true;
      });
      mediaEl.addEventListener("error", () => {
        window.__AI_WP_MEDIA_OK__ = false;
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
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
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
      scheduleReconnect();
    };

    ws.onerror = () => {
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
