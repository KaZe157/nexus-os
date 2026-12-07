(() => {
  const layer = document.getElementById("window-layer");
  const launcher = document.getElementById("launcher");
  const clock = document.getElementById("clock");
  const activeTitle = document.getElementById("active-title");
  let zIndex = 10;
  let drag = null;

  const apps = {
    files: { title: "File Explorer", html: '<p class="muted">NEXUS workspace</p><div class="file-row"><span>📁</span><div><strong>Documents</strong><div class="muted">Local demo folder</div></div></div><div class="file-row"><span>📁</span><div><strong>Downloads</strong><div class="muted">Local demo folder</div></div></div><div class="file-row"><span>📄</span><div><strong>Welcome.txt</strong><div class="muted">A sample file in the prototype</div></div></div><p class="muted">These are interface placeholders. Real file access will use iOS file-picker permissions.</p>' },
    notes: { title: "Notes", html: '<textarea id="notes-area" class="note-editor" placeholder="Write something..."></textarea><p class="muted">Saved locally in this browser on this device.</p>' },
    terminal: { title: "Terminal — prototype", html: '<div class="terminal-box"><div>NEXUS OS [browser shell]</div><div>Copyright (c) NEXUS Project</div><br><div>$ help</div><div>Available demo commands: help, about, clear</div><br><div class="warning">Notice: this is not a Linux terminal yet.</div><div class="warning">Linux guest integration is a separate development milestone.</div><div id="terminal-output"></div><form id="terminal-form"><span>$ </span><input id="terminal-input" aria-label="Terminal command" autocomplete="off" spellcheck="false" style="background:transparent;border:0;outline:0;color:#a8e8c4;font:inherit;width:80%"></form></div>' },
    calculator: { title: "Calculator", html: '<div class="calc"><input id="calc-display" class="calc-display" value="0" readonly><div class="calc-grid">' + ["7","8","9","÷","4","5","6","×","1","2","3","−","0",".","C","+","="].map(k => '<button data-calc="'+k+'">'+k+'</button>').join("") + '</div></div>' },
    settings: { title: "System Settings", html: '<div class="setting-row"><span>System</span><strong>NEXUS OS prototype</strong></div><div class="setting-row"><span>Runtime</span><strong>Safari / WebKit</strong></div><div class="setting-row"><span>Storage</span><strong>Browser-local</strong></div><div class="setting-row"><span>Linux engine</span><strong class="muted">Not integrated yet</strong></div><p class="muted">The goal is to add an experimental local Linux guest without jailbreak. iOS controls process execution, memory and background activity.</p>' },
    about: { title: "About NEXUS OS", html: '<h2 style="margin-top:0">NEXUS OS</h2><p>An experimental desktop environment designed around the capabilities and restrictions of iPhone.</p><p class="muted">Stage 1: desktop shell and offline assets.<br>Stage 2: persistent virtual filesystem.<br>Stage 3: evaluate a local Linux emulator.<br>Stage 4: optional native iOS wrapper if a Mac build environment becomes available.</p><p class="muted">This project does not replace iOS and does not jailbreak the device.</p>' }
  };

  function updateClock() {
    clock.textContent = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(new Date());
  }
  updateClock();
  setInterval(updateClock, 15000);

  function focusWindow(win) {
    document.querySelectorAll(".window").forEach(w => w.classList.remove("focused"));
    win.style.zIndex = ++zIndex;
    win.classList.add("focused");
    activeTitle.textContent = win.dataset.title || "Desktop";
  }

  function openApp(name) {
    if (name === "launcher") {
      launcher.classList.toggle("hidden");
      return;
    }
    launcher.classList.add("hidden");
    const existing = document.querySelector('.window[data-app="' + name + '"]');
    if (existing) { existing.classList.remove("minimized"); focusWindow(existing); return; }
    const app = apps[name];
    if (!app) return;
    const win = document.createElement("section");
    win.className = "window";
    win.dataset.app = name;
    win.dataset.title = app.title;
    win.style.zIndex = ++zIndex;
    win.innerHTML = '<header class="window-titlebar"><span class="window-title">' + app.title + '</span><div class="window-controls"><button data-action="minimize" aria-label="Minimize">−</button><button data-action="maximize" aria-label="Maximize">□</button><button data-action="close" aria-label="Close">×</button></div></header><div class="window-content">' + app.html + '</div>';
    layer.appendChild(win);
    focusWindow(win);
    if (name === "notes") {
      const area = win.querySelector("#notes-area");
      area.value = localStorage.getItem("nexus-notes") || "";
      area.addEventListener("input", () => localStorage.setItem("nexus-notes", area.value));
    }
    if (name === "terminal") setupTerminal(win);
    if (name === "calculator") setupCalculator(win);
  }

  function setupTerminal(win) {
    const form = win.querySelector("#terminal-form");
    const input = win.querySelector("#terminal-input");
    const output = win.querySelector("#terminal-output");
    form.addEventListener("submit", e => {
      e.preventDefault();
      const cmd = input.value.trim();
      const line = document.createElement("div");
      line.textContent = "$ " + cmd;
      output.appendChild(line);
      const result = document.createElement("div");
      if (cmd === "help") result.textContent = "help · about · clear";
      else if (cmd === "about") result.textContent = "NEXUS browser shell. Linux is not connected yet.";
      else if (cmd === "clear") { output.innerHTML = ""; input.value = ""; return; }
      else if (cmd) result.textContent = "Command not found in demo shell.";
      output.appendChild(result);
      input.value = "";
    });
  }

  function setupCalculator(win) {
    const display = win.querySelector("#calc-display");
    let expression = "";
    win.querySelectorAll("[data-calc]").forEach(button => button.addEventListener("click", () => {
      const key = button.dataset.calc;
      if (key === "C") expression = "";
      else if (key === "=") {
        try {
          const safe = expression.replace(/÷/g, "/").replace(/×/g, "*").replace(/−/g, "-");
          if (!/^[0-9+*/().\s-]+$/.test(safe)) throw new Error("invalid");
          const value = Function('"use strict"; return (' + safe + ')')();
          expression = Number.isFinite(value) ? String(value) : "";
        } catch { expression = "Error"; }
      } else if (expression === "Error") expression = key;
      else expression += key;
      display.value = expression || "0";
    }));
  }

  document.addEventListener("click", e => {
    const open = e.target.closest("[data-open]");
    if (open) openApp(open.dataset.open);
    const action = e.target.closest("[data-action]");
    if (action) {
      const win = action.closest(".window");
      if (action.dataset.action === "close") win.remove();
      if (action.dataset.action === "minimize") { win.classList.add("minimized"); win.style.display = "none"; }
      if (action.dataset.action === "maximize") win.classList.toggle("maximized");
      if (!document.querySelector(".window")) activeTitle.textContent = "Desktop";
    }
    const win = e.target.closest(".window");
    if (win) focusWindow(win);
  });

  document.getElementById("close-launcher").addEventListener("click", () => launcher.classList.add("hidden"));

  document.addEventListener("pointerdown", e => {
    const bar = e.target.closest(".window-titlebar");
    if (!bar || e.target.closest("button")) return;
    const win = bar.closest(".window");
    if (win.classList.contains("maximized")) return;
    focusWindow(win);
    const rect = win.getBoundingClientRect();
    drag = { win, startX: e.clientX, startY: e.clientY, left: rect.left, top: rect.top };
    bar.setPointerCapture(e.pointerId);
  });
  document.addEventListener("pointermove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    drag.win.style.left = (drag.left + dx) + "px";
    drag.win.style.top = (drag.top + dy) + "px";
    drag.win.style.transform = "none";
  });
  document.addEventListener("pointerup", () => { drag = null; });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") launcher.classList.add("hidden");
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      launcher.classList.toggle("hidden");
    }
  });

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
  }
})();