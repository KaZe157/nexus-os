(() => {
  window.NexusApps = window.NexusApps || {};

  const PLACES = [
    ["/", "Home"],
    ["/Desktop", "Desktop"],
    ["/Documents", "Documents"],
    ["/Downloads", "Downloads"],
    ["/Pictures", "Pictures"]
  ];

  function button(label, act) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    if (act) el.dataset.act = act;
    return el;
  }

  window.NexusApps.files = {
    title: "Files",
    async launch(win, content, opts) {
      const storage = window.NexusStorage;
      opts = opts || {};
      let start = opts.path || (opts.state && opts.state.path) || win._pendingPath || "/";
      win._pendingPath = "";
      win._acceptPath = path => {
        start = path || "/";
        if (typeof win._go === "function") win._go(start);
      };
      await storage.ready;
      content.classList.add("fill");

      const root = document.createElement("div");
      root.className = "fm";
      const toolbar = document.createElement("div");
      toolbar.className = "fm-toolbar";
      const up = button("Up", "up");
      const mkdir = button("New folder", "mkdir");
      const mkfile = button("New file", "mkfile");
      toolbar.append(up, mkdir, mkfile);

      const actions = document.createElement("div");
      actions.className = "fm-actions hidden";
      actions.append(button("Rename", "rename"), button("Move", "move"), button("Delete", "delete"));

      const places = document.createElement("div");
      places.className = "fm-places";
      for (const [path, label] of PLACES) {
        const place = button(label, "place");
        place.dataset.path = path;
        places.append(place);
      }

      const crumb = document.createElement("div");
      crumb.className = "fm-path";
      const form = document.createElement("form");
      form.className = "fm-form hidden";
      form.autocomplete = "off";
      const formLabel = document.createElement("span");
      formLabel.className = "fm-form-label";
      const input = document.createElement("input");
      input.className = "fm-input";
      input.setAttribute("aria-label", "Name");
      input.maxLength = 128;
      input.enterKeyHint = "done";
      input.autocapitalize = "off";
      input.autocorrect = "off";
      input.spellcheck = false;
      const saveBtn = button("Create");
      saveBtn.type = "submit";
      form.append(formLabel, input, saveBtn, button("Cancel", "cancel"));

      const dest = document.createElement("div");
      dest.className = "fm-dest hidden";
      const list = document.createElement("div");
      list.className = "fm-list";
      list.setAttribute("role", "list");
      const status = document.createElement("div");
      status.className = "fm-status";
      status.setAttribute("role", "status");

      root.append(toolbar, actions, places, crumb, form, dest, list, status);
      content.append(root);

      let cwd = "/";
      let selected = "";
      let rows = [];
      let ticket = 0;
      let formMode = "";

      function setStatus(text) {
        status.textContent = text;
      }

      function where() {
        return storage.mode === "indexeddb" ? "On this device" : "This session only";
      }

      function hidePrompt() {
        formMode = "";
        form.classList.add("hidden");
        dest.classList.add("hidden");
        dest.textContent = "";
      }

      function showForm(mode, label, value, submitLabel) {
        hidePrompt();
        formMode = mode;
        form.classList.remove("hidden");
        formLabel.textContent = label;
        saveBtn.textContent = submitLabel;
        input.value = value || "";
        input.focus();
        input.select();
      }

      function renderCrumb() {
        crumb.textContent = "";
        const home = button("Home", "crumb");
        home.dataset.path = "/";
        crumb.append(home);
        if (cwd === "/") return;
        let acc = "";
        for (const part of cwd.slice(1).split("/")) {
          acc += "/" + part;
          const sep = document.createElement("span");
          sep.textContent = " / ";
          const item = button(part, "crumb");
          item.dataset.path = acc;
          crumb.append(sep, item);
        }
      }

      function renderPlaces() {
        places.querySelectorAll("button").forEach(el => {
          el.classList.toggle("is-current", el.dataset.path === cwd);
        });
      }

      function renderList() {
        list.textContent = "";
        if (!rows.length) {
          const empty = document.createElement("p");
          empty.className = "fm-empty";
          empty.textContent = "This folder is empty.";
          list.append(empty);
          return;
        }
        const frag = document.createDocumentFragment();
        for (const entry of rows) {
          const row = document.createElement("div");
          row.className = "fm-row" + (entry.path === selected ? " is-selected" : "");
          row.dataset.path = entry.path;
          row.setAttribute("role", "listitem");
          const open = document.createElement("button");
          open.type = "button";
          open.className = "fm-open";
          open.dataset.act = "open";
          const icon = document.createElement("span");
          icon.className = "fm-icon";
          icon.textContent = entry.kind === "folder" ? "▣" : "▤";
          const name = document.createElement("span");
          name.className = "fm-name";
          name.textContent = entry.name;
          open.append(icon, name);
          if (entry.kind === "file") {
            const size = document.createElement("span");
            size.className = "fm-size";
            size.textContent = formatSize(entry.size);
            open.append(size);
          }
          const pick = document.createElement("button");
          pick.type = "button";
          pick.className = "fm-select";
          pick.dataset.act = "select";
          pick.textContent = entry.path === selected ? "●" : "○";
          pick.setAttribute("aria-label", "Select " + entry.name);
          pick.setAttribute("aria-pressed", entry.path === selected ? "true" : "false");
          row.append(open, pick);
          frag.append(row);
        }
        list.append(frag);
      }

      function renderChrome() {
        up.disabled = cwd === "/";
        actions.classList.toggle("hidden", !selected);
        renderPlaces();
        renderCrumb();
        renderList();
      }

      async function browse(path) {
        const mine = ++ticket;
        const next = storage.path.normalize(path);
        const items = await storage.fs.list(next);
        if (mine !== ticket) return;
        cwd = next;
        rows = items;
        if (selected && storage.path.parent(selected) !== cwd) selected = "";
        hidePrompt();
        renderChrome();
        const noun = rows.length === 1 ? "item" : "items";
        setStatus(rows.length + " " + noun + " · " + where());
      }

      async function freshName(stem, ext) {
        for (let i = 1; i < 100; i += 1) {
          const name = i === 1 ? stem + ext : stem + " " + i + ext;
          if (!(await storage.fs.exists(storage.path.join(cwd, name)))) return name;
        }
        return stem + "-" + Date.now() + ext;
      }

      function fileName(raw) {
        const name = String(raw || "").trim();
        if (!name) throw Object.assign(new Error("Type a name first."), { code: "invalid-name" });
        return name.includes(".") ? name : name + ".txt";
      }

      async function showMove() {
        const entry = rows.find(item => item.path === selected);
        if (!entry) return;
        hidePrompt();
        dest.classList.remove("hidden");
        const title = document.createElement("p");
        title.className = "fm-form-label";
        title.textContent = "Move “" + entry.name + "” to";
        dest.append(title);
        const choices = [];
        if (entry.parent !== "/") choices.push({ path: "/", name: "Home" });
        async function walk(path) {
          const items = await storage.fs.list(path);
          for (const item of items) {
            if (item.kind !== "folder") continue;
            if (item.path === entry.path || item.path.startsWith(entry.path + "/")) continue;
            if (item.path === entry.parent) {
              await walk(item.path);
              continue;
            }
            choices.push(item);
            await walk(item.path);
          }
        }
        await walk("/");
        if (!choices.length) {
          const none = document.createElement("p");
          none.className = "muted";
          none.textContent = "There is nowhere else to put it.";
          dest.append(none);
        }
        for (const choice of choices) {
          const choiceBtn = button(choice.path === "/" ? "Home" : choice.path, "dest");
          choiceBtn.dataset.path = choice.path;
          dest.append(choiceBtn);
        }
        dest.append(button("Cancel", "cancel"));
      }

      function showDelete() {
        const entry = rows.find(item => item.path === selected);
        if (!entry) return;
        hidePrompt();
        dest.classList.remove("hidden");
        const title = document.createElement("p");
        title.className = "fm-form-label";
        title.textContent = entry.kind === "folder"
          ? "Delete “" + entry.name + "” and everything inside?"
          : "Delete “" + entry.name + "”?";
        const yes = button("Delete", "confirm-delete");
        yes.classList.add("danger");
        dest.append(title, yes, button("Cancel", "cancel"));
      }

      async function handle(act) {
        const action = act.dataset.act;
        if (action === "cancel") {
          hidePrompt();
          return;
        }
        if (action === "up") {
          const parent = storage.path.parent(cwd);
          if (parent) await browse(parent);
          return;
        }
        if (action === "place" || action === "crumb") {
          await browse(act.dataset.path || "/");
          return;
        }
        if (action === "mkdir") {
          showForm("mkdir", "Folder name", await freshName("New folder", ""), "Create");
          return;
        }
        if (action === "mkfile") {
          showForm("mkfile", "File name", await freshName("Untitled", ".txt"), "Create");
          return;
        }
        if (action === "select") {
          const row = act.closest(".fm-row");
          const path = row ? row.dataset.path : "";
          selected = selected === path ? "" : path;
          renderChrome();
          return;
        }
        if (action === "open") {
          const row = act.closest(".fm-row");
          const path = row ? row.dataset.path : "";
          const entry = rows.find(item => item.path === path);
          if (!entry) return;
          if (entry.kind === "folder") await browse(entry.path);
          else window.NexusDesktop.openApp("notes", { path: entry.path });
          return;
        }
        if (action === "rename") {
          const entry = rows.find(item => item.path === selected);
          if (!entry) return;
          showForm("rename", "Rename", entry.name, "Rename");
          return;
        }
        if (action === "move") {
          await showMove();
          return;
        }
        if (action === "dest") {
          const target = act.dataset.path;
          if (!target || !selected) return;
          await storage.fs.move(selected, target);
          selected = "";
          setStatus("Moved. · " + where());
          await browse(cwd);
          return;
        }
        if (action === "delete") {
          showDelete();
          return;
        }
        if (action === "confirm-delete") {
          if (!selected) return;
          await storage.fs.remove(selected);
          selected = "";
          setStatus("Deleted. · " + where());
          await browse(cwd);
        }
      }

      form.addEventListener("submit", event => {
        event.preventDefault();
        const mode = formMode;
        const raw = input.value;
        Promise.resolve().then(async () => {
          if (mode === "mkdir") {
            await storage.fs.mkdir(storage.path.join(cwd, raw));
            setStatus("Folder created. · " + where());
            await browse(cwd);
          } else if (mode === "mkfile") {
            const path = storage.path.join(cwd, fileName(raw));
            if (await storage.fs.exists(path)) {
              throw Object.assign(new Error("That name is already used."), { code: "exists" });
            }
            await storage.fs.write(path, "");
            hidePrompt();
            await browse(cwd);
            window.NexusDesktop.openApp("notes", { path });
          } else if (mode === "rename" && selected) {
            const entry = await storage.fs.rename(selected, raw);
            selected = entry.path;
            setStatus("Renamed. · " + where());
            await browse(cwd);
          }
        }).catch(error => setStatus(error.message || "Couldn't do that."));
      });

      root.addEventListener("click", event => {
        const act = event.target.closest("[data-act]");
        if (!act || !root.contains(act)) return;
        if (act.type === "submit") return;
        if (act.dataset.act === "open") {
          const row = act.closest(".fm-row");
          const entry = row && rows.find(item => item.path === row.dataset.path);
          if (entry && entry.kind === "file") event.stopPropagation();
        }
        handle(act).catch(error => setStatus(error.message || "Couldn't do that."));
      });

      root.addEventListener("keydown", event => {
        if (event.key === "Escape" && (!form.classList.contains("hidden") || !dest.classList.contains("hidden"))) {
          event.stopPropagation();
          hidePrompt();
        }
      });

      win._go = path => {
        browse(path).catch(error => setStatus(error.message || "Couldn't open that folder."));
      };
      let refreshTimer = 0;
      const stopWatch = storage.subscribe(event => {
        if (!win.isConnected) {
          stopWatch();
          return;
        }
        if (!event) return;
        const touched = event.path || event.to || event.from;
        if (!touched) return;
        const parent = storage.path.parent(touched);
        const inView = parent === cwd || touched === cwd || (event.from && storage.path.parent(event.from) === cwd);
        if (!inView) return;
        if (event.origin !== "linux" && event.type === "write") return;
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          browse(cwd).catch(() => {
            browse("/").catch(() => {});
          });
        }, 120);
      });
      win._getState = () => ({ path: cwd });
      try {
        await browse(start);
      } catch (error) {
        setStatus(error.message || "Couldn't open that folder.");
        if (start !== "/") {
          try { await browse("/"); } catch (again) { setStatus(again.message || "Couldn't open Home."); }
        }
      }
    }
  };

  function formatSize(size) {
    const n = Number(size) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
  }
})();
