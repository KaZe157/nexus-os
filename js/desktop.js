(() => {
  const layer = document.getElementById("window-layer");
  const launcher = document.getElementById("launcher");
  const clock = document.getElementById("clock");
  const activeTitle = document.getElementById("active-title");
  const desktop = document.getElementById("desktop");
  const APP_BASE = new URL("./apps/", new URL("./js/desktop.js", document.baseURI));
  const WALLPAPERS = [
    { id: "default", name: "Nexus" },
    { id: "dusk", name: "Dusk" },
    { id: "ocean", name: "Harbor" },
    { id: "ember", name: "Ember" }
  ];
  const APPS = {
    files: { title: "Files", file: "files.js" },
    notes: { title: "Notes", file: "notes.js" },
    browser: { title: "Browser", file: "browser.js" },
    terminal: { title: "Terminal", file: "terminal.js" },
    calculator: { title: "Calculator", file: "calculator.js" },
    settings: { title: "System Settings", file: "settings.js" },
    about: { title: "About NEXUS OS", file: "about.js" }
  };

  window.NexusApps = window.NexusApps || {};
  const loading = new Map();
  let zIndex = 10;
  let focused = null;
  let interaction = null;
  let spawn = 0;
  let userActed = false;
  let restoring = false;
  let sessionTimer = 0;
  let resizeRaf = 0;
  let askedPersist = false;

  function updateClock() {
    clock.textContent = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(new Date());
  }
  updateClock();
  setInterval(updateClock, 15000);

  function layerBox() {
    return {
      w: layer.clientWidth || document.documentElement.clientWidth || 360,
      h: layer.clientHeight || window.innerHeight || 480
    };
  }

  function clampNum(value, min, max) {
    if (max < min) return min;
    return Math.min(max, Math.max(min, value));
  }

  function clampGeo(geo, box) {
    const bounds = box || layerBox();
    const phone = bounds.w < 700;
    const inset = phone ? 6 : 0;
    const maxW = Math.max(160, bounds.w - inset * 2);
    const maxH = Math.max(140, bounds.h - inset * 2);
    const w = clampNum(geo.w || 360, Math.min(220, maxW), maxW);
    const h = clampNum(geo.h || 280, Math.min(160, maxH), maxH);
    const minX = phone ? inset : Math.min(0, 48 - w);
    const maxX = phone ? Math.max(inset, bounds.w - w - inset) : Math.max(0, bounds.w - 48);
    const minY = phone ? inset : 0;
    const maxY = phone ? Math.max(inset, bounds.h - h - inset) : Math.max(0, bounds.h - 36);
    const x = clampNum(geo.x || 0, minX, maxX);
    const y = clampNum(geo.y || 0, minY, maxY);
    return {
      x: x,
      y: y,
      w: w,
      h: h,
      maximized: !!geo.maximized,
      minimized: !!geo.minimized,
      z: geo.z || 0
    };
  }

  function defaultGeo() {
    const box = layerBox();
    const phone = box.w < 700;
    const w = phone ? Math.max(240, box.w - 12) : Math.min(600, Math.max(320, box.w - 80));
    const h = phone ? Math.max(240, box.h - 12) : Math.min(460, Math.max(280, box.h - 48));
    const step = spawn % 6;
    spawn += 1;
    const x = phone ? 6 : (box.w - w) / 2 + step * 22;
    const y = phone ? 6 : (box.h - h) / 2 + step * 18;
    return clampGeo({ x: x, y: y, w: w, h: h }, box);
  }

  function applyGeo(win, geo) {
    const next = clampGeo(geo);
    win._geo = { x: next.x, y: next.y, w: next.w, h: next.h };
    win.style.width = next.w + "px";
    win.style.height = next.h + "px";
    win.classList.toggle("maximized", next.maximized);
    win.classList.toggle("minimized", next.minimized);
    win.style.transform = next.maximized ? "none" : "translate3d(" + next.x + "px," + next.y + "px,0)";
  }

  function applyWallpaper(id) {
    for (const wall of WALLPAPERS) {
      desktop.classList.toggle("wall-" + wall.id, wall.id === id && id !== "default");
    }
  }

  function setWallpaper(id) {
    const known = WALLPAPERS.some(wall => wall.id === id) ? id : "default";
    applyWallpaper(known);
    if (window.NexusStorage) NexusStorage.settings.set("wallpaper", known);
  }

  function focusWindow(win) {
    if (!win || !win.isConnected) return;
    if (focused !== win) {
      if (focused && focused.isConnected) focused.classList.remove("focused");
      focused = win;
      zIndex += 1;
      win.style.zIndex = String(zIndex);
      win.classList.add("focused");
    }
    activeTitle.textContent = win.dataset.title || "Desktop";
  }

  function topWindow() {
    let best = null;
    let bestZ = -1;
    layer.querySelectorAll(".window").forEach(win => {
      if (win.classList.contains("minimized")) return;
      const z = Number(win.style.zIndex) || 0;
      if (z >= bestZ) {
        bestZ = z;
        best = win;
      }
    });
    return best;
  }

  function scheduleSession() {
    if (restoring) return;
    if (sessionTimer) clearTimeout(sessionTimer);
    sessionTimer = setTimeout(saveSession, 500);
  }

  function saveSession() {
    sessionTimer = 0;
    if (!window.NexusStorage) return;
    const windows = [];
    layer.querySelectorAll(".window").forEach(win => {
      const geo = win._geo || { x: 16, y: 16, w: 360, h: 280 };
      const item = {
        app: win.dataset.app,
        x: Math.round(geo.x),
        y: Math.round(geo.y),
        w: Math.round(geo.w),
        h: Math.round(geo.h),
        maximized: win.classList.contains("maximized"),
        minimized: win.classList.contains("minimized"),
        z: Number(win.style.zIndex) || 0
      };
      if (typeof win._getState === "function") {
        try { item.state = win._getState() || null; } catch (error) { item.state = null; }
      }
      windows.push(item);
    });
    Promise.resolve(NexusStorage.session.save({ windows })).catch(() => {});
  }

  function persistNow() {
    if (sessionTimer) {
      clearTimeout(sessionTimer);
      sessionTimer = 0;
    }
    saveSession();
    if (window.NexusStorage && typeof NexusStorage.flush === "function") NexusStorage.flush();
  }

  function maybePersist() {
    if (askedPersist || !window.NexusStorage) return;
    askedPersist = true;
    NexusStorage.requestPersistence().catch(() => {});
  }

  function ensureApp(name) {
    const meta = APPS[name];
    if (!meta) return Promise.reject(new Error("Unknown app"));
    if (window.NexusApps[name]) return Promise.resolve(window.NexusApps[name]);
    if (loading.has(name)) return loading.get(name);
    const pending = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = new URL(meta.file, APP_BASE).href;
      script.async = true;
      script.onload = () => {
        if (window.NexusApps[name]) resolve(window.NexusApps[name]);
        else reject(new Error("This app didn't start."));
      };
      script.onerror = () => reject(new Error("Couldn't download this app. Check your connection and try again."));
      document.head.appendChild(script);
    }).catch(error => {
      loading.delete(name);
      throw error;
    });
    loading.set(name, pending);
    return pending;
  }

  function control(action, glyph, label) {
    const el = document.createElement("button");
    el.type = "button";
    el.dataset.action = action;
    el.setAttribute("aria-label", label);
    el.textContent = glyph;
    return el;
  }

  function createWindow(name, title) {
    const win = document.createElement("section");
    win.className = "window";
    win.dataset.app = name;
    win.dataset.title = title;
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", title);
    const bar = document.createElement("header");
    bar.className = "window-titlebar";
    const heading = document.createElement("span");
    heading.className = "window-title";
    heading.textContent = title;
    const controls = document.createElement("div");
    controls.className = "window-controls";
    controls.append(control("minimize", "−", "Minimize"), control("maximize", "□", "Maximize"), control("close", "×", "Close"));
    bar.append(heading, controls);
    const body = document.createElement("div");
    body.className = "window-content";
    const grip = document.createElement("div");
    grip.className = "window-resize";
    grip.setAttribute("aria-hidden", "true");
    win.append(bar, body, grip);
    return win;
  }

  async function openApp(name, opts) {
    opts = opts || {};
    if (name === "launcher") {
      launcher.classList.toggle("hidden");
      return;
    }
    launcher.classList.add("hidden");
    const meta = APPS[name];
    if (!meta) return;
    const existing = layer.querySelector('.window[data-app="' + name + '"]');
    if (existing) {
      existing.classList.remove("minimized");
      if (opts.restore && opts.geometry && !userActed) applyGeo(existing, opts.geometry);
      focusWindow(existing);
      if (opts.path) {
        if (typeof existing._acceptPath === "function") existing._acceptPath(opts.path);
        else existing._pendingPath = opts.path;
      }
      if (!opts.restore) scheduleSession();
      return;
    }
    const win = createWindow(name, meta.title);
    const geo = opts.geometry ? clampGeo(opts.geometry) : defaultGeo();
    if (opts.restore && opts.geometry && opts.geometry.z) {
      zIndex = Math.max(zIndex, Number(opts.geometry.z) || zIndex);
      win.style.zIndex = String(opts.geometry.z);
    }
    if (opts.path) win._pendingPath = opts.path;
    applyGeo(win, geo);
    layer.appendChild(win);
    if (!geo.minimized) focusWindow(win);
    const content = win.querySelector(".window-content");
    const slow = setTimeout(() => {
      content.textContent = "Opening…";
    }, 150);
    try {
      const app = await ensureApp(name);
      clearTimeout(slow);
      const title = app.title || meta.title;
      win.dataset.title = title;
      win.querySelector(".window-title").textContent = title;
      win.setAttribute("aria-label", title);
      if (focused === win) activeTitle.textContent = title;
      content.textContent = "";
      await app.launch(win, content, opts);
    } catch (error) {
      clearTimeout(slow);
      content.textContent = "";
      const message = document.createElement("p");
      message.className = "muted";
      message.textContent = error && error.message ? error.message : "This app couldn't open.";
      content.append(message);
    }
    if (!opts.restore && !restoring) scheduleSession();
  }

  function applyAction(win, action) {
    if (action === "close") {
      if (focused === win) focused = null;
      win.remove();
      const next = topWindow();
      if (next) focusWindow(next);
      else activeTitle.textContent = "Desktop";
      scheduleSession();
      return;
    }
    if (action === "minimize") {
      win.classList.add("minimized");
      if (focused === win) focused = null;
      const next = topWindow();
      if (next) focusWindow(next);
      else activeTitle.textContent = "Desktop";
      scheduleSession();
      return;
    }
    if (action === "maximize") {
      const maximized = win.classList.toggle("maximized");
      if (maximized) win.style.transform = "none";
      else if (win._geo) applyGeo(win, win._geo);
      scheduleSession();
    }
  }

  function applyFrame() {
    const current = interaction;
    if (!current) return;
    current.raf = 0;
    const win = current.win;
    if (current.mode === "drag") {
      const maxX = Math.max(0, current.lw - 48);
      const minX = Math.min(0, 48 - current.w);
      const maxY = Math.max(0, current.lh - 36);
      const x = clampNum(current.x + current.dx, minX, maxX);
      const y = clampNum(current.y + current.dy, 0, maxY);
      win._geo.x = x;
      win._geo.y = y;
      win.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      return;
    }
    const maxW = Math.max(160, current.lw - Math.max(0, current.x));
    const maxH = Math.max(140, current.lh - Math.max(0, current.y));
    const w = clampNum(current.w + current.dx, Math.min(240, maxW), maxW);
    const h = clampNum(current.h + current.dy, Math.min(180, maxH), maxH);
    win._geo.w = w;
    win._geo.h = h;
    win.style.width = w + "px";
    win.style.height = h + "px";
  }

  function onPointerDown(event) {
    maybePersist();
    const handle = event.target.closest(".window-resize");
    const bar = !handle && event.target.closest(".window-titlebar");
    if (!handle && !bar) return;
    if (bar && event.target.closest("button")) return;
    const win = (handle || bar).closest(".window");
    if (!win || win.classList.contains("maximized") || !win._geo) return;
    focusWindow(win);
    const box = layerBox();
    interaction = {
      mode: handle ? "resize" : "drag",
      pointerId: event.pointerId,
      win: win,
      sx: event.clientX,
      sy: event.clientY,
      x: win._geo.x,
      y: win._geo.y,
      w: win._geo.w,
      h: win._geo.h,
      lw: box.w,
      lh: box.h,
      dx: 0,
      dy: 0,
      raf: 0
    };
    win.classList.add(handle ? "resizing" : "dragging");
    document.body.classList.add("is-interacting");
    try { (handle || bar).setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
  }

  function onPointerMove(event) {
    const current = interaction;
    if (!current || event.pointerId !== current.pointerId) return;
    current.dx = event.clientX - current.sx;
    current.dy = event.clientY - current.sy;
    if (!current.raf) current.raf = requestAnimationFrame(applyFrame);
  }

  function endInteraction(event) {
    const current = interaction;
    if (!current || event.pointerId !== current.pointerId) return;
    const moved = current.dx !== 0 || current.dy !== 0;
    if (current.raf) cancelAnimationFrame(current.raf);
    if (moved) applyFrame();
    current.win.classList.remove("dragging", "resizing");
    document.body.classList.remove("is-interacting");
    interaction = null;
    if (moved) scheduleSession();
  }

  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerup", endInteraction, { passive: true });
  document.addEventListener("pointercancel", endInteraction, { passive: true });

  document.addEventListener("click", event => {
    const opener = event.target.closest("[data-open]");
    if (opener) {
      userActed = true;
      maybePersist();
      openApp(opener.dataset.open);
    }
    const actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      const win = actionEl.closest(".window");
      if (win) applyAction(win, actionEl.dataset.action);
    }
    const win = event.target.closest(".window");
    if (win && win.isConnected) focusWindow(win);
  });

  document.getElementById("close-launcher").addEventListener("click", () => launcher.classList.add("hidden"));

  document.addEventListener("keydown", event => {
    const typing = event.target.closest("input, textarea, .term-app");
    if (event.key === "Escape" && !typing) launcher.classList.add("hidden");
    if (!typing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      launcher.classList.toggle("hidden");
    }
  });

  window.addEventListener("resize", () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      const box = layerBox();
      let changed = false;
      layer.querySelectorAll(".window").forEach(win => {
        if (!win._geo || win.classList.contains("maximized")) return;
        const next = clampGeo({
          x: win._geo.x,
          y: win._geo.y,
          w: win._geo.w,
          h: win._geo.h,
          minimized: win.classList.contains("minimized")
        }, box);
        if (next.x !== win._geo.x || next.y !== win._geo.y || next.w !== win._geo.w || next.h !== win._geo.h) {
          applyGeo(win, next);
          changed = true;
        }
      });
      if (changed) scheduleSession();
    });
  }, { passive: true });

  window.addEventListener("pagehide", persistNow, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistNow();
  }, { passive: true });

  async function restoreSession() {
    if (!window.NexusStorage) return;
    let session = null;
    try { session = await NexusStorage.session.load(); } catch (error) { return; }
    if (!session || !Array.isArray(session.windows) || !session.windows.length) return;
    restoring = true;
    const windows = session.windows.slice().sort((a, b) => (a.z || 0) - (b.z || 0));
    try {
      for (const item of windows) {
        if (userActed || !item || !APPS[item.app]) continue;
        await openApp(item.app, { geometry: item, state: item.state || null, restore: true });
      }
    } finally {
      restoring = false;
    }
  }

  window.NexusDesktop = {
    wallpapers: WALLPAPERS,
    setWallpaper: setWallpaper,
    openApp: openApp,
    remember: scheduleSession
  };

  if (window.NexusStorage) {
    NexusStorage.ready.then(async () => {
      try {
        applyWallpaper(await NexusStorage.settings.get("wallpaper", "default"));
      } catch (error) { /* keep the default wallpaper */ }
      await restoreSession();
    }).catch(() => {});
  }

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
  }
})();
