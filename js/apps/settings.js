(() => {
  window.NexusApps = window.NexusApps || {};

  function row(label, value) {
    const el = document.createElement("div");
    el.className = "setting-row";
    const span = document.createElement("span");
    span.textContent = label;
    const strong = document.createElement("strong");
    strong.textContent = value;
    el.append(span, strong);
    return { el, strong };
  }

  window.NexusApps.settings = {
    title: "System Settings",
    async launch(win, content) {
      const storage = window.NexusStorage;
      const desktop = window.NexusDesktop;
      await storage.ready;
      const current = await storage.settings.get("wallpaper", "default");

      const system = row("System", "NEXUS OS");
      const runtime = row("Runtime", "Safari / WebKit");
      const store = row("Storage", storage.available ? "On this device" : "This session only");
      const keep = row("Keeping data", storage.persistent ? "Protected" : "Standard");
      content.append(system.el, runtime.el, store.el, keep.el);

      const note = document.createElement("p");
      note.className = "muted";
      if (storage.fallbackReason) note.textContent = storage.fallbackReason;
      else if (storage.persistent) note.textContent = "Files stay in this browser even when storage is tight.";
      else note.textContent = "Files stay in this browser. Safari can still clear site data if the iPhone is low on space.";
      content.append(note);

      if (storage.lastError) {
        const warn = document.createElement("p");
        warn.className = "muted";
        warn.textContent = "The last save to browser storage did not finish. Changes are still held for this visit.";
        content.append(warn);
      }

      const keepBtn = document.createElement("button");
      keepBtn.type = "button";
      keepBtn.className = "block-button";
      keepBtn.textContent = storage.persistent ? "This device is already keeping NEXUS data" : "Keep files on this device";
      keepBtn.disabled = !!storage.persistent;
      keepBtn.addEventListener("click", () => {
        keepBtn.disabled = true;
        storage.requestPersistence().then(ok => {
          keep.strong.textContent = ok ? "Protected" : "Standard";
          note.textContent = ok
            ? "Safari will try to keep NEXUS data on this device."
            : "Safari did not grant extra protection. Files are still saved here unless the browser clears site data.";
          keepBtn.textContent = ok ? "This device is already keeping NEXUS data" : "Keep files on this device";
          keepBtn.disabled = !!ok;
        }).catch(() => {
          keepBtn.disabled = false;
          note.textContent = "Couldn't ask Safari to protect storage. Files are still saved in this browser.";
        });
      });
      content.append(keepBtn);

      const label = document.createElement("p");
      label.className = "setting-label";
      label.textContent = "Wallpaper";
      const choices = document.createElement("div");
      choices.className = "wall-choices";
      for (const wall of desktop.wallpapers) {
        const swatch = document.createElement("button");
        swatch.type = "button";
        swatch.className = "swatch swatch-" + wall.id + (wall.id === current ? " is-active" : "");
        swatch.setAttribute("aria-label", wall.name);
        swatch.setAttribute("aria-pressed", wall.id === current ? "true" : "false");
        const caption = document.createElement("span");
        caption.textContent = wall.name;
        swatch.append(caption);
        swatch.addEventListener("click", () => {
          desktop.setWallpaper(wall.id);
          choices.querySelectorAll("button").forEach(el => {
            const on = el === swatch;
            el.classList.toggle("is-active", on);
            el.setAttribute("aria-pressed", on ? "true" : "false");
          });
        });
        choices.append(swatch);
      }
      content.append(label, choices);

      const linux = row("Linux", "Alpine, with a program shelf");
      const foot = document.createElement("p");
      foot.className = "muted";
      foot.textContent = "Terminal starts Alpine Linux on this iPhone. Your files are shared at /nexus. apk add installs nano, curl, less, htop, and file from a shelf stored with NEXUS. Nothing is sent to another company for those. Linux pauses when Terminal is hidden or you leave NEXUS. NEXUS does not jailbreak the device.";
      content.append(linux.el, foot);

      const proxyLabel = document.createElement("p");
      proxyLabel.className = "setting-label";
      proxyLabel.textContent = "Optional package proxy";
      const proxyHelp = document.createElement("p");
      proxyHelp.className = "muted";
      proxyHelp.textContent = "Alpine's own download site does not let a website fetch packages. The shelf above does not need a proxy. If you want every Alpine package, or downloads from other sites, paste a proxy you run yourself. NEXUS will send those web addresses through it, so the proxy can see them and can stop working. Leave this blank to stay on the shelf only. A saved change applies the next time Linux starts.";
      const proxyInput = document.createElement("input");
      proxyInput.type = "text";
      proxyInput.className = "setting-input";
      proxyInput.spellcheck = false;
      proxyInput.autocapitalize = "off";
      proxyInput.autocomplete = "off";
      proxyInput.placeholder = "https://your-proxy.example/{url}";
      proxyInput.setAttribute("aria-label", "Optional package proxy address");
      const savedProxy = await storage.settings.get("linux.corsProxy", "");
      proxyInput.value = typeof savedProxy === "string" ? savedProxy : "";
      const proxyStatus = document.createElement("p");
      proxyStatus.className = "muted";
      const saveProxy = document.createElement("button");
      saveProxy.type = "button";
      saveProxy.className = "block-button";
      saveProxy.textContent = "Save proxy";
      saveProxy.addEventListener("click", () => {
        const text = proxyInput.value.trim();
        const valid = !text || (/^https?:\/\//i.test(text) && text.length <= 300 && !/[\s<>]/.test(text));
        if (!valid) {
          proxyStatus.textContent = "That address needs to start with http:// or https:// and stay on one line.";
          return;
        }
        storage.settings.set("linux.corsProxy", text).then(() => {
          proxyStatus.textContent = text
            ? "Saved. If Linux is already open, tap Restart in Terminal. Otherwise this is used the next time it starts."
            : "Proxy cleared. Linux stays on the built-in shelf. Tap Restart in Terminal if Linux is already open.";
        }).catch(() => {
          proxyStatus.textContent = "Couldn't save the proxy on this device.";
        });
      });
      content.append(proxyLabel, proxyHelp, proxyInput, saveProxy, proxyStatus);
    }
  };
})();
