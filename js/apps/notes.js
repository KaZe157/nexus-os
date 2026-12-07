(() => {
  window.NexusApps = window.NexusApps || {};

  async function freshName(storage, dir, stem, ext) {
    for (let i = 1; i < 100; i += 1) {
      const name = i === 1 ? stem + ext : stem + " " + i + ext;
      if (!(await storage.fs.exists(storage.path.join(dir, name)))) return name;
    }
    return stem + "-" + Date.now() + ext;
  }

  window.NexusApps.notes = {
    title: "Notes",
    async launch(win, content, opts) {
      const storage = window.NexusStorage;
      opts = opts || {};
      let requested = opts.path || (opts.state && opts.state.path) || win._pendingPath || "";
      win._pendingPath = "";
      win._acceptPath = next => {
        requested = next;
        if (typeof win._openNow === "function") win._openNow(next);
      };
      await storage.ready;
      content.classList.add("fill");

      const editor = document.createElement("div");
      editor.className = "editor";
      const bar = document.createElement("div");
      bar.className = "editor-bar";
      const pathEl = document.createElement("div");
      pathEl.className = "editor-path";
      const newer = document.createElement("button");
      newer.type = "button";
      newer.className = "editor-new";
      newer.textContent = "New";
      bar.append(pathEl, newer);
      const status = document.createElement("div");
      status.className = "editor-status";
      status.setAttribute("role", "status");
      const area = document.createElement("textarea");
      area.className = "note-editor";
      area.spellcheck = true;
      area.setAttribute("aria-label", "Note");
      editor.append(bar, status, area);
      content.append(editor);

      let path = "";
      let writable = false;
      let generation = 0;

      function place(text) {
        status.textContent = text;
      }

      function savedLabel() {
        if (storage.mode !== "indexeddb") return "Saved for this session";
        if (storage.lastError) return "Kept in memory; the browser storage write failed";
        return "Saved on this device";
      }

      async function load(next, create) {
        const mine = ++generation;
        writable = false;
        status.dataset.mode = "";
        const info = await storage.fs.stat(next);
        if (mine !== generation) return;
        if (info && info.kind === "folder") {
          path = "";
          area.value = "";
          area.readOnly = true;
          pathEl.textContent = next;
          place("That is a folder.");
          return;
        }
        if (!info && !create) {
          path = next;
          area.value = "";
          area.readOnly = true;
          pathEl.textContent = next;
          place("This file is no longer in the workspace.");
          return;
        }
        if (!info) await storage.fs.write(next, "");
        if (mine !== generation) return;
        const text = await storage.fs.read(next);
        if (mine !== generation) return;
        path = next;
        area.readOnly = false;
        area.value = text;
        pathEl.textContent = next;
        pathEl.title = next;
        place(storage.mode === "indexeddb" ? "On this device" : "This session only");
        storage.settings.set("notes.path", next);
        writable = true;
      }

      const stopWatch = storage.subscribe(event => {
        if (!win.isConnected) {
          stopWatch();
          return;
        }
        if (!path) return;
        if (event.type === "relocate" && (path === event.from || path.startsWith(event.from + "/"))) {
          path = event.to + path.slice(event.from.length);
          pathEl.textContent = path;
          pathEl.title = path;
          storage.settings.set("notes.path", path);
          if (window.NexusDesktop && NexusDesktop.remember) NexusDesktop.remember();
        } else if (event.type === "write" && event.origin === "linux" && event.path === path && document.activeElement !== area) {
          storage.fs.read(path).then(text => {
            if (path === event.path && area.value !== text) area.value = text;
          }).catch(() => {});
        } else if (event.type === "remove" && (path === event.path || path.startsWith(event.path + "/"))) {
          writable = false;
          area.readOnly = true;
          place("This file was deleted.");
        }
      });

      area.addEventListener("input", () => {
        if (!writable || !path) return;
        const target = path;
        const value = area.value;
        storage.fs.write(target, value).then(() => {
          if (target !== path || status.dataset.mode === "saved") return;
          status.dataset.mode = "saved";
          place(savedLabel());
        }).catch(error => {
          status.dataset.mode = "error";
          place(error.message || "Couldn't save");
        });
      });

      newer.addEventListener("click", () => {
        freshName(storage, "/Documents", "Untitled", ".txt").then(name => load("/Documents/" + name, true)).then(() => {
          area.focus();
        }).catch(error => place(error.message || "Couldn't create a note"));
      });

      win._openNow = next => {
        load(next, false).catch(error => place(error.message || "Couldn't open that file"));
      };
      win._getState = () => (path ? { path } : null);

      let initial = "/Documents/Notes.txt";
      let create = true;
      if (requested) {
        initial = requested;
        create = false;
      } else {
        initial = await storage.settings.get("notes.path", "/Documents/Notes.txt") || "/Documents/Notes.txt";
        if (requested) {
          initial = requested;
          create = false;
        } else create = true;
      }
      try {
        await load(initial, create);
      } catch (error) {
        place(error.message || "Couldn't open the note");
      }
    }
  };
})();
