(() => {
  window.NexusApps = window.NexusApps || {};

  const SCRIPT_SRC = document.currentScript && document.currentScript.src;
  const ROOT = SCRIPT_SRC ? new URL("../../", SCRIPT_SRC) : new URL("./", location.href);
  const NOTE_PATH = "/Documents/Linux.txt";
  const NOTE_TEXT = [
    "Linux shares this folder.",
    "",
    "In Terminal, your files are at /nexus.",
    "Try:",
    "",
    "  ls /nexus",
    "  cat /nexus/Documents/Welcome.txt",
    "",
    "A file you save in /nexus shows up here in Files.",
    "Linux pauses when you hide Terminal or leave NEXUS.",
    "It does not keep a running program after you fully close the tab."
  ].join("\n");
  const PACKAGES_PATH = "/Documents/Packages.txt";
  const PACKAGES_TEXT = [
    "Programs you can install in Terminal:",
    "",
    "  apk update",
    "  apk add nano",
    "",
    "Also on this iPhone: curl, less, htop, and file.",
    "BusyBox wget is already installed.",
    "",
    "A program you add is put back the next time Linux starts.",
    "Save your own files in /nexus. Settings you change inside Linux do not stay.",
    "",
    "The open web is not included. Other Alpine programs need a proxy,",
    "which you can type in Settings. Leave that blank to use only this shelf."
  ].join("\n");

  function cleanProxy(value) {
    const text = String(value || "").trim();
    if (!text || text.length > 300 || /[\s<>]/.test(text)) return "";
    if (!/^https?:\/\//i.test(text)) return "";
    return text;
  }

  function packageNames(list) {
    const out = [];
    const items = Array.isArray(list) ? list : String(list || "").split(/[\s,]+/);
    for (let i = 0; i < items.length && out.length < 40; i += 1) {
      const name = String(items[i] || "");
      if (/^[a-z0-9+_.-]+$/i.test(name)) out.push(name);
    }
    return out;
  }

  function url(path) {
    return new URL(path, ROOT).href;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const found = document.querySelector('script[data-nexus="' + src + '"]');
      if (found && found.dataset.loaded === "1") {
        resolve();
        return;
      }
      if (found) {
        found.addEventListener("load", () => resolve(), { once: true });
        found.addEventListener("error", () => reject(new Error("Couldn't download the terminal.")), { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.dataset.nexus = src;
      script.onload = () => {
        script.dataset.loaded = "1";
        resolve();
      };
      script.onerror = () => reject(new Error("Couldn't download the terminal."));
      document.head.appendChild(script);
    });
  }

  function loadCss(href) {
    if (document.querySelector('link[data-nexus="' + href + '"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.nexus = href;
    document.head.appendChild(link);
  }

  const session = {
    worker: null,
    started: false,
    ready: false,
    visible: false,
    failed: false,
    view: null,
    backlog: [],
    backlogBytes: 0,
    startedAt: 0,
    loads: new Map(),
    hostTimers: new Map(),
    watching: false,

    attach(next) {
      this.view = next;
      this.backlog.forEach(chunk => next.term.write(chunk));
      if (this.ready) this.setStatus("Alpine is still running. Your files are in /nexus. Try: apk add nano", 100);
      else if (this.started) this.setStatus("Booting Alpine…", 72);
      else this.setStatus("Linux starts in this window.", 0);
      this.watchPage();
    },

    detach(win) {
      if (this.view && this.view.win === win) this.view = null;
    },

    setStatus(text, percent) {
      const view = this.view;
      if (!view) return;
      view.status.textContent = text;
      if (typeof percent === "number") view.bar.style.width = Math.max(0, Math.min(100, percent)) + "%";
      view.retry.classList.toggle("hidden", !this.failed);
    },

    watchPage() {
      if (this.watching) return;
      this.watching = true;
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") this.pause();
        else if (this.view && this.view.win.isConnected && !this.view.win.classList.contains("minimized")) this.resume();
      });
      window.addEventListener("pagehide", () => this.pause());
    },

    ensureWorker() {
      if (this.worker) return;
      const worker = new Worker(url("js/linux-worker.js"));
      this.worker = worker;
      worker.onmessage = event => this.onMessage(event.data);
      worker.onerror = event => {
        this.fail("Linux hit a problem and stopped.");
        if (event && event.preventDefault) event.preventDefault();
      };
    },

    async boot() {
      if (this.started || this.failed) return;
      const storage = window.NexusStorage;
      if (!storage) {
        this.fail("Storage isn't ready, so Linux can't see your files.");
        return;
      }
      this.started = true;
      this.startedAt = performance.now();
      this.setStatus("Loading Linux on this iPhone…", 6);
      try {
        await storage.ready;
        if (!(await storage.settings.get("linux.note", false))) {
          if (!(await storage.fs.exists(NOTE_PATH))) await storage.fs.write(NOTE_PATH, NOTE_TEXT);
          await storage.settings.set("linux.note", true);
        }
        if (!(await storage.settings.get("linux.packagesNote", false))) {
          if (!(await storage.fs.exists(PACKAGES_PATH))) await storage.fs.write(PACKAGES_PATH, PACKAGES_TEXT);
          await storage.settings.set("linux.packagesNote", true);
        }
        const snap = await snapshot(storage);
        const packages = packageNames(await storage.settings.get("linux.packages", []));
        const proxy = cleanProxy(await storage.settings.get("linux.corsProxy", ""));
        this.ensureWorker();
        this.worker.postMessage({
          type: "boot",
          dirs: snap.dirs,
          files: snap.files,
          packages: packages,
          proxy: proxy
        });
        this.followStorage(storage);
        if (this.visible) this.worker.postMessage({ type: "resume" });
        else this.worker.postMessage({ type: "pause" });
      } catch (error) {
        this.started = false;
        this.fail(error && error.message ? error.message : "Linux couldn't start.");
      }
    },

    followStorage(storage) {
      if (this.following) return;
      this.following = true;
      storage.subscribe(event => {
        if (!event || event.origin === "linux" || !this.worker || !this.started) return;
        if (event.type === "write") this.queuePut(event.path);
        else if (event.type === "mkdir") this.worker.postMessage({ type: "mkdir", path: event.path });
        else if (event.type === "remove") this.worker.postMessage({ type: "remove", path: event.path });
        else if (event.type === "relocate") this.worker.postMessage({ type: "rename", from: event.from, to: event.to });
      });
    },

    queuePut(path) {
      const prev = this.hostTimers.get(path);
      if (prev) clearTimeout(prev);
      this.hostTimers.set(path, setTimeout(() => {
        this.hostTimers.delete(path);
        const storage = window.NexusStorage;
        if (!storage || !this.worker) return;
        storage.fs.read(path).then(text => {
          if (this.worker) this.worker.postMessage({ type: "put", path: path, text: text });
        }).catch(() => {});
      }, 180));
    },

    input(text) {
      if (this.worker && text) this.worker.postMessage({ type: "input", text: text });
    },

    pause() {
      this.visible = false;
      if (this.worker) this.worker.postMessage({ type: "pause" });
    },

    resume() {
      this.visible = true;
      if (!this.started) {
        this.boot();
        return;
      }
      if (this.worker) this.worker.postMessage({ type: "resume" });
    },

    fail(message) {
      this.failed = true;
      this.started = false;
      this.setStatus(message, 0);
      if (this.view) this.view.term.writeln("\r\n" + message);
    },

    restart() {
      if (this.worker) {
        this.worker.onmessage = null;
        this.worker.terminate();
        this.worker = null;
      }
      this.failed = false;
      this.started = false;
      this.ready = false;
      this.loads.clear();
      this.backlog = [];
      this.backlogBytes = 0;
      if (this.view) {
        this.view.term.reset();
        this.view.retry.classList.add("hidden");
      }
      this.boot();
    },

    retry() {
      if (this.worker) {
        this.worker.onmessage = null;
        this.worker.terminate();
        this.worker = null;
      }
      this.failed = false;
      this.started = false;
      this.ready = false;
      this.loads.clear();
      this.backlog = [];
      this.backlogBytes = 0;
      if (this.view) {
        this.view.term.reset();
        this.view.retry.classList.add("hidden");
      }
      this.boot();
    },

    onMessage(message) {
      if (!message) return;
      if (message.type === "output" && message.bytes) {
        this.remember(message.bytes);
        if (this.view) this.view.term.write(message.bytes);
        return;
      }
      if (message.type === "progress") {
        this.loads.set(message.name || "file", { loaded: message.loaded || 0, total: message.total || 0 });
        let loaded = 0;
        let total = 0;
        this.loads.forEach(item => {
          loaded += item.loaded;
          total += item.total;
        });
        const pct = total ? Math.max(8, Math.min(52, Math.round(loaded / total * 52))) : 12;
        this.setStatus("Loading Linux on this iPhone…", pct);
        return;
      }
      if (message.type === "status") {
        const pct = message.stage === "booting" ? 74 : message.stage === "loading" ? 10 : null;
        this.setStatus(message.text || "Working…", pct);
        return;
      }
      if (message.type === "ready") {
        this.ready = true;
        const seconds = this.startedAt ? Math.max(1, Math.round((performance.now() - this.startedAt) / 1000)) : 0;
        const label = seconds
          ? "Alpine is ready (" + seconds + "s). Files are in /nexus. Try: apk add nano"
          : "Alpine is ready. Files are in /nexus. Try: apk add nano";
        this.setStatus(label, 100);
        if (this.view) this.view.win.dataset.bootMs = String(Math.round(performance.now() - this.startedAt));
        return;
      }
      if (message.type === "write") {
        putHost(message.path, message.text);
        return;
      }
      if (message.type === "mkdir") {
        mkdirHost(message.path);
        return;
      }
      if (message.type === "remove") {
        const storage = window.NexusStorage;
        if (storage) storage.fs.remove(message.path, "linux").catch(() => {});
        return;
      }
      if (message.type === "rename") {
        renameHost(message.from, message.to);
        return;
      }
      if (message.type === "packages") {
        const storage = window.NexusStorage;
        if (storage) storage.settings.set("linux.packages", packageNames(message.text)).catch(() => {});
        return;
      }
      if (message.type === "skipped") {
        this.setStatus("One file stayed inside Linux because it isn't plain text.", null);
        return;
      }
      if (message.type === "error") this.fail(message.message || "Linux couldn't start.");
    },

    remember(bytes) {
      const copy = new Uint8Array(bytes);
      this.backlog.push(copy);
      this.backlogBytes += copy.length;
      while (this.backlogBytes > 48000 && this.backlog.length > 1) {
        this.backlogBytes -= this.backlog[0].length;
        this.backlog.shift();
      }
    }
  };

  async function snapshot(storage) {
    const dirs = [];
    const files = [];
    async function walk(path) {
      const items = await storage.fs.list(path);
      for (const item of items) {
        if (item.kind === "folder") {
          dirs.push(item.path);
          await walk(item.path);
        } else {
          const text = await storage.fs.read(item.path);
          if (text.length <= 256 * 1024) files.push({ path: item.path, text: text });
        }
      }
    }
    await walk("/");
    return { dirs: dirs, files: files };
  }

  async function ensureDirHost(path) {
    const storage = window.NexusStorage;
    const parts = String(path || "").split("/").filter(Boolean);
    let dir = "";
    for (let i = 0; i < parts.length; i += 1) {
      dir += "/" + parts[i];
      if (await storage.fs.exists(dir)) continue;
      try { await storage.fs.mkdir(dir, "linux"); } catch (error) { /* created elsewhere */ }
    }
  }

  function putHost(path, text) {
    const storage = window.NexusStorage;
    if (!storage || !path) return;
    const parts = path.split("/").filter(Boolean);
    ensureDirHost(parts.slice(0, -1).join("/")).then(() => storage.fs.write(path, text, "linux")).catch(() => {});
  }

  function mkdirHost(path) {
    const storage = window.NexusStorage;
    if (!storage || !path) return;
    ensureDirHost(path).catch(() => {});
  }

  function renameHost(from, to) {
    const storage = window.NexusStorage;
    if (!storage || !from || !to || from === to) return;
    const parent = storage.path.parent(to);
    const name = storage.path.basename(to);
    ensureDirHost(parent === "/" ? "" : parent.slice(1)).then(async () => {
      if (storage.path.parent(from) === parent) {
        await storage.fs.rename(from, name, "linux");
        return;
      }
      await storage.fs.move(from, parent, "linux");
      const moved = storage.path.join(parent, storage.path.basename(from));
      if (moved !== to) await storage.fs.rename(moved, name, "linux");
    }).catch(() => {});
  }

  function keyButton(label, name) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "term-key";
    button.dataset.key = name;
    button.textContent = label;
    return button;
  }

  function tuneTextarea(term) {
    const box = term.textarea;
    if (!box) return;
    box.autocapitalize = "none";
    box.autocorrect = "off";
    box.spellcheck = false;
    box.autocomplete = "off";
    box.enterKeyHint = "send";
    box.style.fontSize = "16px";
  }

  window.NexusApps.terminal = {
    title: "Terminal",
    async launch(win, content) {
      content.classList.add("fill", "term-content");
      const app = document.createElement("div");
      app.className = "term-app";
      const status = document.createElement("div");
      status.className = "term-status";
      status.setAttribute("aria-live", "polite");
      status.textContent = "Opening Terminal…";
      const track = document.createElement("div");
      track.className = "term-progress";
      const bar = document.createElement("span");
      track.append(bar);
      const screen = document.createElement("div");
      screen.className = "term-screen";
      const keys = document.createElement("div");
      keys.className = "term-keys";
      keys.append(
        keyButton("Keyboard", "keyboard"),
        keyButton("Ctrl", "ctrl"),
        keyButton("Esc", "esc"),
        keyButton("Tab", "tab"),
        keyButton("↑", "up"),
        keyButton("↓", "down"),
        keyButton("←", "left"),
        keyButton("→", "right"),
        keyButton("Restart", "restart")
      );
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "term-retry hidden";
      retry.textContent = "Try again";
      app.append(status, track, screen, keys, retry);
      content.append(app);

      loadCss(url("vendor/xterm/xterm.css"));
      await loadScript(url("vendor/xterm/xterm.js"));
      await loadScript(url("vendor/xterm/addon-fit.js"));
      const Terminal = window.Terminal;
      const Fit = window.FitAddon && (window.FitAddon.FitAddon || window.FitAddon);
      if (typeof Terminal !== "function" || typeof Fit !== "function") {
        status.textContent = "The terminal view didn't load.";
        return;
      }

      const term = new Terminal({
        cursorBlink: true,
        fontSize: window.innerWidth < 700 ? 16 : 14,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        theme: {
          background: "#090e18",
          foreground: "#d7ffe8",
          cursor: "#c5d0ff",
          cursorAccent: "#090e18",
          selectionBackground: "#2c3a5c"
        },
        scrollback: 500,
        convertEol: true
      });
      const fit = new Fit();
      term.loadAddon(fit);
      term.open(screen);
      tuneTextarea(term);
      const fitSoon = () => {
        if (!win.isConnected) return;
        try { fit.fit(); } catch (error) { /* hidden windows have no size yet */ }
      };
      requestAnimationFrame(fitSoon);
      if (typeof ResizeObserver === "function") {
        const observer = new ResizeObserver(() => fitSoon());
        observer.observe(screen);
      } else {
        window.addEventListener("resize", fitSoon, { passive: true });
      }

      let ctrl = false;
      const ctrlButton = keys.querySelector('[data-key="ctrl"]');
      function setCtrl(on) {
        ctrl = on;
        ctrlButton.classList.toggle("is-on", on);
        ctrlButton.setAttribute("aria-pressed", on ? "true" : "false");
      }
      setCtrl(false);

      term.onData(data => {
        let next = data;
        if (ctrl && data && data.length === 1) {
          const code = data.charCodeAt(0);
          if (code >= 97 && code <= 122) next = String.fromCharCode(code - 96);
          else if (code >= 64 && code <= 95) next = String.fromCharCode(code & 31);
          setCtrl(false);
        }
        session.input(next);
      });

      keys.addEventListener("click", event => {
        const button = event.target.closest(".term-key");
        if (!button) return;
        const name = button.dataset.key;
        if (name === "restart") {
          const ok = window.confirm("Start Linux again? A command that is still running will stop. Files in /nexus stay, and programs you added are put back.");
          if (ok) session.restart();
          return;
        }
        if (name === "keyboard") {
          term.focus();
          tuneTextarea(term);
          return;
        }
        if (name === "ctrl") {
          setCtrl(!ctrl);
          term.focus();
          return;
        }
        const map = { esc: "\u001b", tab: "\t", up: "\u001b[A", down: "\u001b[B", right: "\u001b[C", left: "\u001b[D" };
        if (map[name]) {
          setCtrl(false);
          session.input(map[name]);
          term.focus();
        }
      });

      retry.addEventListener("click", () => session.retry());

      const view = { win: win, term: term, status: status, bar: bar, retry: retry };
      session.attach(view);

      const box = new MutationObserver(() => {
        if (!win.isConnected) {
          session.detach(win);
          session.pause();
          box.disconnect();
          return;
        }
        const shown = !win.classList.contains("minimized") && document.visibilityState !== "hidden";
        if (shown) session.resume();
        else session.pause();
      });
      box.observe(win, { attributes: true, attributeFilter: ["class"] });
      if (win.parentNode) box.observe(win.parentNode, { childList: true });

      screen.addEventListener("pointerdown", () => tuneTextarea(term));
      if (!win.classList.contains("minimized") && document.visibilityState !== "hidden") session.resume();
      else session.pause();
    }
  };
})();
