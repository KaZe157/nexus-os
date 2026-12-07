/* Browser window: tabs, address bar, bookmarks, history.
 * Page loading lives in js/browser/webview.js so a native web view can replace the iframe.
 */
(() => {
  window.NexusApps = window.NexusApps || {};
  const MAX_BYTES = 4 * 1024 * 1024;
  const CSS_URL = new URL("./css/browser.css", document.baseURI).href;
  const VIEW_URL = new URL("./js/browser/webview.js", document.baseURI).href;

  function uid() {
    return Math.random().toString(36).slice(2, 10);
  }

  function loadCss(href) {
    return new Promise(resolve => {
      if (document.getElementById("nexus-browser-css")) { resolve(); return; }
      const link = document.createElement("link");
      link.id = "nexus-browser-css";
      link.rel = "stylesheet";
      link.href = href;
      link.onload = () => resolve();
      link.onerror = () => resolve();
      document.head.appendChild(link);
    });
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (window.NexusWebView) { resolve(); return; }
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.dataset.nexusWebview = "1";
      script.onload = () => {
        if (window.NexusWebView) resolve();
        else reject(new Error("The browser didn't start."));
      };
      script.onerror = () => reject(new Error("Couldn't download the browser. Check your connection and try again."));
      document.head.appendChild(script);
    });
  }

  function plain(text) {
    return String(text || "")
      .replace(/<[^>]+>/g, "")
      .replace(/&quot;/g, "\"")
      .replace(/&#039;|&apos;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); }
    catch (error) { return ""; }
  }

  function ddgLink(query) {
    return "https://duckduckgo.com/?q=" + encodeURIComponent(query);
  }

  function wikiUrl(title) {
    return "https://en.wikipedia.org/wiki/" + encodeURIComponent(String(title || "").replace(/ /g, "_"));
  }

  function cleanList(value, limit) {
    if (!Array.isArray(value)) return [];
    const out = [];
    for (let i = 0; i < value.length && out.length < limit; i += 1) {
      const item = value[i];
      if (!item || typeof item.url !== "string" || !/^https?:\/\//i.test(item.url)) continue;
      out.push({
        id: typeof item.id === "string" ? item.id : uid(),
        url: item.url,
        title: String(item.title || item.url).slice(0, 160),
        query: typeof item.query === "string" ? item.query.slice(0, 200) : "",
        at: Number(item.at) || Date.now()
      });
    }
    return out;
  }

  function cleanDownloads(value) {
    if (!Array.isArray(value)) return [];
    const out = [];
    for (let i = 0; i < value.length && out.length < 40; i += 1) {
      const item = value[i];
      if (!item || typeof item.path !== "string") continue;
      out.push({
        path: item.path,
        blobId: typeof item.blobId === "string" ? item.blobId : "",
        name: String(item.name || "download").slice(0, 80),
        mime: String(item.mime || "").slice(0, 80),
        url: typeof item.url === "string" ? item.url : "",
        bytes: Number(item.bytes) || 0,
        at: Number(item.at) || Date.now()
      });
    }
    return out;
  }

  function blankTab() {
    return {
      id: uid(),
      kind: "home",
      url: "",
      query: "",
      title: "New tab",
      blocked: false,
      notice: "",
      history: [],
      index: -1
    };
  }

  function snapshot(tab) {
    return {
      kind: tab.kind,
      url: tab.url,
      query: tab.query,
      title: tab.title,
      blocked: !!tab.blocked,
      notice: tab.notice || ""
    };
  }

  function cleanTabs(saved) {
    const kinds = { home: 1, results: 1, page: 1, notice: 1 };
    if (!saved || !Array.isArray(saved.tabs)) return [];
    const out = [];
    for (let i = 0; i < saved.tabs.length && out.length < 12; i += 1) {
      const item = saved.tabs[i];
      if (!item || !kinds[item.kind]) continue;
      const history = [];
      const source = Array.isArray(item.history) ? item.history : [];
      for (let h = 0; h < source.length && history.length < 30; h += 1) {
        const entry = source[h];
        if (!entry || !kinds[entry.kind]) continue;
        history.push({
          kind: entry.kind,
          url: typeof entry.url === "string" ? entry.url : "",
          query: typeof entry.query === "string" ? entry.query : "",
          title: typeof entry.title === "string" ? entry.title.slice(0, 160) : "",
          blocked: !!entry.blocked,
          notice: typeof entry.notice === "string" ? entry.notice.slice(0, 240) : ""
        });
      }
      let index = Number(item.index);
      if (!Number.isFinite(index)) index = history.length - 1;
      index = Math.max(-1, Math.min(history.length - 1, index));
      out.push({
        id: uid(),
        kind: item.kind,
        url: typeof item.url === "string" ? item.url : "",
        query: typeof item.query === "string" ? item.query : "",
        title: typeof item.title === "string" && item.title ? item.title.slice(0, 160) : "New tab",
        blocked: !!item.blocked,
        notice: typeof item.notice === "string" ? item.notice.slice(0, 240) : "",
        history: history,
        index: index
      });
    }
    return out;
  }

  window.NexusApps.browser = {
    title: "Browser",
    async launch(win, content, opts) {
      const storage = window.NexusStorage;
      opts = opts || {};
      await Promise.all([loadCss(CSS_URL), loadScript(VIEW_URL), storage.ready]);
      if (!window.NexusWebView) throw new Error("The browser didn't start.");

      content.classList.add("fill", "browser-content");
      if (!opts.restore && !opts.geometry && win._geo && win.parentElement && win.parentElement.clientWidth >= 700) {
        const layer = win.parentElement;
        const w = Math.min(980, Math.max(win._geo.w, layer.clientWidth - 64));
        const h = Math.min(760, Math.max(win._geo.h, layer.clientHeight - 28));
        const x = Math.max(8, Math.round((layer.clientWidth - w) / 2));
        const y = Math.max(8, Math.round((layer.clientHeight - h) / 2));
        win._geo.x = x;
        win._geo.y = y;
        win._geo.w = w;
        win._geo.h = h;
        win.style.width = w + "px";
        win.style.height = h + "px";
        win.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      }

      let bookmarks = [];
      let historyItems = [];
      let downloads = [];
      try {
        bookmarks = cleanList(await storage.settings.get("browser.bookmarks", []), 100);
        historyItems = cleanList(await storage.settings.get("browser.history", []), 150);
        downloads = cleanDownloads(await storage.settings.get("browser.downloads", []));
      } catch (error) {
        bookmarks = [];
        historyItems = [];
        downloads = [];
      }

      let tabs = cleanTabs(opts.state);
      let activeId = "";
      if (!tabs.length) tabs = [blankTab()];
      const wanted = Number(opts.state && opts.state.activeIndex);
      const start = Number.isFinite(wanted) ? Math.max(0, Math.min(tabs.length - 1, wanted)) : tabs.length - 1;
      activeId = tabs[start].id;

      let shelf = "";
      let menuOpen = false;
      let booting = true;
      let addressFocused = false;
      let searchTicket = 0;
      let searchAbort = null;
      const searchCache = new Map();

      const root = document.createElement("div");
      root.className = "browser-app";
      const tabStrip = document.createElement("div");
      tabStrip.className = "browser-tabs";
      tabStrip.setAttribute("role", "tablist");
      tabStrip.setAttribute("aria-label", "Tabs");
      const toolbar = document.createElement("div");
      toolbar.className = "browser-toolbar";
      const backBtn = iconButton("Back", "←");
      const forwardBtn = iconButton("Forward", "→");
      const reloadBtn = iconButton("Reload", "↻");
      const form = document.createElement("form");
      form.className = "browser-address-form";
      form.autocomplete = "off";
      const address = document.createElement("input");
      address.className = "browser-address";
      address.type = "text";
      address.placeholder = "Search or type an address";
      address.setAttribute("aria-label", "Address and search");
      address.enterKeyHint = "go";
      address.inputMode = "search";
      address.autocapitalize = "off";
      address.autocorrect = "off";
      address.spellcheck = false;
      address.autocomplete = "off";
      form.append(address);
      const starBtn = iconButton("Bookmark this page", "★");
      const menuBtn = iconButton("Browser menu", "☰");
      menuBtn.classList.add("browser-menu-btn");
      toolbar.append(backBtn, forwardBtn, reloadBtn, form, starBtn, menuBtn);
      const progress = document.createElement("div");
      progress.className = "browser-progress";
      progress.append(document.createElement("span"));
      const stage = document.createElement("div");
      stage.className = "browser-stage";
      const status = document.createElement("div");
      status.className = "browser-status";
      status.setAttribute("role", "status");
      const menu = document.createElement("div");
      menu.className = "browser-menu hidden";
      root.append(tabStrip, toolbar, progress, stage, status, menu);
      content.append(root);

      const view = NexusWebView.create({
        onState: onState,
        onBlocked: onBlocked,
        onError: onError,
        onDownload: onDownload
      });

      function active() {
        for (let i = 0; i < tabs.length; i += 1) if (tabs[i].id === activeId) return tabs[i];
        return tabs[0];
      }

      function iconButton(label, glyph) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "browser-icon-btn";
        button.setAttribute("aria-label", label);
        button.textContent = glyph;
        return button;
      }

      function setStatus(text) {
        status.textContent = text || "";
      }

      function where() {
        return storage.mode === "indexeddb" ? "Saved on this device." : "Saved until you close NEXUS.";
      }

      function persist(key, value) {
        storage.settings.set(key, value).catch(() => {
          setStatus("Couldn't write to device storage. This will last until you close NEXUS.");
        });
      }

      function remember() {
        if (booting) return;
        if (window.NexusDesktop && typeof NexusDesktop.remember === "function") NexusDesktop.remember();
      }

      function shouldLive() {
        return document.visibilityState !== "hidden" && !win.classList.contains("minimized");
      }

      function tabLabel(tab) {
        if (!tab || tab.kind === "home") return "New tab";
        if (tab.kind === "results") return tab.query || "Search";
        return tab.title || hostOf(tab.url) || "Page";
      }

      function addressText(tab) {
        if (!tab || tab.kind === "home") return "";
        if (tab.kind === "results") return tab.query || "";
        return tab.url || "";
      }

      function setWindowTitle(text) {
        win.dataset.title = text;
        const heading = win.querySelector(".window-title");
        if (heading) heading.textContent = text;
        win.setAttribute("aria-label", text);
        if (win.classList.contains("focused")) {
          const slot = document.getElementById("active-title");
          if (slot) slot.textContent = text;
        }
      }

      function paintChrome() {
        const tab = active();
        tabStrip.textContent = "";
        for (let i = 0; i < tabs.length; i += 1) {
          const item = tabs[i];
          const wrap = document.createElement("div");
          wrap.className = "browser-tab" + (item.id === tab.id ? " is-active" : "");
          wrap.setAttribute("role", "tab");
          wrap.setAttribute("aria-selected", item.id === tab.id ? "true" : "false");
          const select = document.createElement("button");
          select.type = "button";
          select.className = "browser-tab-select";
          select.dataset.tab = item.id;
          select.textContent = tabLabel(item);
          const close = document.createElement("button");
          close.type = "button";
          close.className = "browser-tab-close";
          close.dataset.closeTab = item.id;
          close.setAttribute("aria-label", "Close " + tabLabel(item));
          close.textContent = "×";
          wrap.append(select, close);
          tabStrip.append(wrap);
        }
        const add = document.createElement("button");
        add.type = "button";
        add.className = "browser-tab-add";
        add.dataset.act = "new-tab";
        add.setAttribute("aria-label", "New tab");
        add.textContent = "+";
        tabStrip.append(add);

        backBtn.disabled = !tab || tab.index <= 0;
        forwardBtn.disabled = !tab || tab.index < 0 || tab.index >= tab.history.length - 1;
        const loading = root.classList.contains("is-loading");
        reloadBtn.textContent = loading ? "×" : "↻";
        reloadBtn.setAttribute("aria-label", loading ? "Stop" : "Reload");
        const mark = currentBookmark();
        const starred = !!(mark && bookmarks.some(item => item.url === mark.url));
        starBtn.classList.toggle("is-on", starred);
        starBtn.disabled = !mark;
        starBtn.setAttribute("aria-pressed", starred ? "true" : "false");
        starBtn.setAttribute("aria-label", starred ? "Remove bookmark" : "Bookmark this page");
        if (!addressFocused) address.value = addressText(tab);
        const label = tabLabel(tab);
        setWindowTitle(label === "New tab" ? "Browser" : "Browser — " + label);
        root.dataset.kind = shelf || (tab && tab.kind) || "home";
      }

      function currentBookmark() {
        const tab = active();
        if (!tab || tab.kind === "home" || !tab.url) return null;
        if (tab.kind === "results" && tab.query) return { url: ddgLink(tab.query), title: tab.query, query: tab.query };
        if (!/^https?:\/\//i.test(tab.url)) return null;
        return { url: tab.url, title: tab.title || hostOf(tab.url) || tab.url, query: "" };
      }

      function recordVisit(tab) {
        const url = tab.kind === "results" ? ddgLink(tab.query) : tab.url;
        if (!url || !/^https?:\/\//i.test(url)) return;
        historyItems = historyItems.filter(item => item.url !== url);
        historyItems.unshift({
          id: uid(),
          url: url,
          title: String(tab.title || url).slice(0, 160),
          query: tab.kind === "results" ? tab.query : "",
          at: Date.now()
        });
        if (historyItems.length > 150) historyItems.length = 150;
        persist("browser.history", historyItems);
      }

      function retitle(url, title) {
        const tab = active();
        if (tab && tab.history[tab.index] && tab.history[tab.index].url === url) tab.history[tab.index].title = title;
        const item = historyItems.find(entry => entry.url === url);
        if (item && item.title !== title) {
          item.title = title;
          persist("browser.history", historyItems);
        }
      }

      function navigate(apply) {
        const tab = active();
        shelf = "";
        closeMenu();
        if (tab.history.length === 0) {
          tab.history.push(snapshot(tab));
          tab.index = 0;
        } else {
          tab.history = tab.history.slice(0, tab.index + 1);
        }
        apply(tab);
        tab.history.push(snapshot(tab));
        if (tab.history.length > 40) tab.history.shift();
        tab.index = tab.history.length - 1;
        if (tab.kind !== "home") recordVisit(tab);
        present();
      }

      function applyHome(tab) {
        tab.kind = "home";
        tab.url = "";
        tab.query = "";
        tab.title = "New tab";
        tab.blocked = false;
        tab.notice = "";
      }

      function applySearch(tab, query) {
        tab.kind = "results";
        tab.query = query;
        tab.url = ddgLink(query);
        tab.title = query;
        tab.blocked = false;
        tab.notice = "";
      }

      function applyPage(tab, url) {
        tab.kind = "page";
        tab.url = url;
        tab.query = "";
        tab.title = hostOf(url) || "Page";
        tab.blocked = false;
        tab.notice = "";
      }

      function applyNotice(tab, url, blocked, message) {
        tab.kind = "notice";
        tab.url = url || tab.url;
        tab.blocked = !!blocked;
        tab.notice = message || "";
        tab.title = hostOf(tab.url) || tab.title || "Page";
      }

      function travel(nextIndex) {
        const tab = active();
        const entry = tab.history[nextIndex];
        if (!entry) return;
        shelf = "";
        closeMenu();
        tab.index = nextIndex;
        tab.kind = entry.kind;
        tab.url = entry.url;
        tab.query = entry.query;
        tab.title = entry.title;
        tab.blocked = !!entry.blocked;
        tab.notice = entry.notice || "";
        present();
      }

      function go(raw) {
        const parsed = NexusWebView.parse(raw);
        if (parsed.type === "empty") {
          navigate(applyHome);
          return;
        }
        if (parsed.type === "invalid") {
          setStatus(parsed.message);
          return;
        }
        if (parsed.type === "search") {
          searchCache.delete(parsed.query);
          navigate(tab => applySearch(tab, parsed.query));
          return;
        }
        const rejection = NexusWebView.rejection(parsed.url);
        if (rejection) {
          setStatus(rejection);
          return;
        }
        navigate(tab => applyPage(tab, parsed.url));
      }

      function openExternal(url) {
        if (!url || !/^https?:\/\//i.test(url)) return;
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        anchor.click();
      }

      function present() {
        const tab = active();
        root.classList.remove("is-loading");
        paintChrome();
        stage.textContent = "";
        stage.classList.toggle("is-page", !shelf && tab.kind === "page");
        if (shelf) {
          if (tab.kind === "page" && tab.url) view.park(tab.url);
          else view.forget();
          renderShelf();
          remember();
          return;
        }
        if (tab.kind === "home") {
          view.forget();
          renderHome();
          setStatus(storage.mode === "indexeddb" ? "Bookmarks and history stay on this device." : "Bookmarks and history last until you close NEXUS.");
          remember();
          return;
        }
        if (tab.kind === "results") {
          view.forget();
          renderResults(tab);
          remember();
          return;
        }
        if (tab.kind === "notice") {
          view.forget();
          renderNotice(tab);
          remember();
          return;
        }
        if (tab.kind !== "page" || !tab.url) {
          view.forget();
          renderHome();
          remember();
          return;
        }
        const rejection = NexusWebView.rejection(tab.url);
        if (rejection || NexusWebView.blocks(tab.url)) {
          applyNotice(tab, tab.url, !rejection, rejection);
          if (tab.index >= 0) tab.history[tab.index] = snapshot(tab);
          present();
          return;
        }
        if (view.element) stage.append(view.element);
        if (shouldLive()) view.open(tab.url);
        else {
          view.park(tab.url);
          setStatus("Paused while NEXUS is in the background.");
        }
        remember();
      }

      function renderHome() {
        const panel = document.createElement("div");
        panel.className = "browser-panel";
        const heading = document.createElement("h2");
        heading.textContent = "New tab";
        const lead = document.createElement("p");
        lead.className = "browser-lead";
        lead.textContent = "Search with DuckDuckGo, or type an address. Pages that allow it open here. Google, YouTube, and other sites that refuse open in Safari instead.";
        const homeForm = document.createElement("form");
        homeForm.className = "browser-home-form";
        const homeInput = document.createElement("input");
        homeInput.className = "browser-address";
        homeInput.type = "text";
        homeInput.placeholder = "Search or type an address";
        homeInput.setAttribute("aria-label", "Search the new tab");
        homeInput.enterKeyHint = "go";
        homeInput.inputMode = "search";
        homeInput.autocapitalize = "off";
        homeInput.autocorrect = "off";
        homeInput.spellcheck = false;
        homeForm.append(homeInput);
        homeForm.addEventListener("submit", event => {
          event.preventDefault();
          go(homeInput.value);
        });
        panel.append(heading, lead, homeForm);
        const tries = document.createElement("div");
        tries.className = "browser-section";
        const tryTitle = document.createElement("h3");
        tryTitle.textContent = "Opens here";
        tries.append(tryTitle);
        tries.append(linkButton("Example Domain", "https://example.com/", "A simple page"));
        tries.append(linkButton("Wikipedia", "https://en.wikipedia.org/wiki/Main_Page", "An encyclopedia"));
        panel.append(tries);
        panel.append(linkSection("Bookmarks", bookmarks, "Star a page and it will show up here.", true));
        panel.append(linkSection("Recent", historyItems.slice(0, 8), "Pages you open are listed here.", false));
        stage.append(panel);
      }

      function linkButton(title, url, note) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "browser-link";
        button.dataset.url = url;
        const strong = document.createElement("strong");
        strong.textContent = title;
        const small = document.createElement("small");
        small.textContent = note || url;
        button.append(strong, small);
        return button;
      }

      function linkSection(title, items, empty, isBookmark) {
        const section = document.createElement("div");
        section.className = "browser-section";
        const heading = document.createElement("h3");
        heading.textContent = title;
        section.append(heading);
        if (!items.length) {
          const note = document.createElement("p");
          note.className = "browser-empty";
          note.textContent = empty;
          section.append(note);
          return section;
        }
        for (let i = 0; i < items.length && i < 8; i += 1) {
          const item = items[i];
          const button = linkButton(item.title || item.query || item.url, item.url, item.query ? "Search" : hostOf(item.url));
          button.dataset.query = item.query || "";
          if (isBookmark) button.dataset.bookmark = item.id;
          section.append(button);
        }
        return section;
      }

      function renderResults(tab) {
        const panel = document.createElement("div");
        panel.className = "browser-panel";
        const heading = document.createElement("h2");
        heading.textContent = tab.query;
        const lead = document.createElement("p");
        lead.className = "browser-lead";
        lead.textContent = "Short answers and Wikipedia open here. DuckDuckGo's own site refuses to be embedded, so the full results list opens in Safari.";
        const actions = document.createElement("div");
        actions.className = "browser-actions";
        const safari = textButton("Open full results in Safari");
        safari.dataset.external = ddgLink(tab.query);
        actions.append(safari);
        const list = document.createElement("div");
        list.className = "browser-section";
        const pending = document.createElement("p");
        pending.className = "browser-empty";
        pending.textContent = "Searching…";
        list.append(pending);
        panel.append(heading, lead, actions, list);
        stage.append(panel);
        const cached = searchCache.get(tab.query);
        if (cached) fillResults(list, cached);
        else startSearch(tab.query, list);
      }

      function textButton(label) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "browser-text-btn";
        button.textContent = label;
        return button;
      }

      function fillResults(list, payload) {
        list.textContent = "";
        if (payload.answer) {
          const card = document.createElement("div");
          card.className = "browser-card";
          const text = document.createElement("p");
          text.textContent = payload.answer;
          card.append(text);
          list.append(card);
        }
        if (payload.abstract) {
          const card = document.createElement("button");
          card.type = "button";
          card.className = "browser-card";
          if (payload.abstractURL) card.dataset.url = payload.abstractURL;
          const title = document.createElement("strong");
          title.textContent = payload.heading || "DuckDuckGo";
          const text = document.createElement("p");
          text.textContent = payload.abstract;
          card.append(title, text);
          list.append(card);
        }
        if (!payload.links.length && !payload.answer && !payload.abstract) {
          const empty = document.createElement("p");
          empty.className = "browser-empty";
          empty.textContent = payload.failed
            ? "Search didn't answer. Check your connection, or open the full results in Safari."
            : "Nothing from DuckDuckGo or Wikipedia for that. Open the full results in Safari.";
          list.append(empty);
          return;
        }
        for (let i = 0; i < payload.links.length; i += 1) {
          const item = payload.links[i];
          const button = document.createElement("button");
          button.type = "button";
          button.className = "browser-link";
          button.dataset.url = item.url;
          const strong = document.createElement("strong");
          strong.textContent = item.title;
          const small = document.createElement("small");
          small.textContent = item.source + " · " + (hostOf(item.url) || item.url);
          button.append(strong, small);
          if (item.note) {
            const note = document.createElement("span");
            note.className = "browser-note";
            note.textContent = item.note;
            button.append(note);
          }
          list.append(button);
        }
      }

      function startSearch(query, list) {
        if (searchAbort) searchAbort.abort();
        const controller = new AbortController();
        searchAbort = controller;
        const ticket = ++searchTicket;
        const ddgUrl = "https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=" + encodeURIComponent(query);
        const wikiUrlStr = "https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=5&utf8=1&format=json&origin=*&srsearch=" + encodeURIComponent(query);
        Promise.all([fetchJson(ddgUrl, controller.signal), fetchJson(wikiUrlStr, controller.signal)]).then(pair => {
          if (ticket !== searchTicket) return;
          const payload = buildPayload(pair[0], pair[1]);
          searchCache.set(query, payload);
          if (searchCache.size > 12) searchCache.delete(searchCache.keys().next().value);
          const tab = active();
          if (!list.isConnected || !tab || tab.kind !== "results" || tab.query !== query) return;
          fillResults(list, payload);
          setStatus(where());
        }).catch(() => {});
      }

      function fetchJson(url, parentSignal) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        if (parentSignal) {
          if (parentSignal.aborted) controller.abort();
          else parentSignal.addEventListener("abort", () => controller.abort(), { once: true });
        }
        return fetch(url, { signal: controller.signal, credentials: "omit", headers: { Accept: "application/json" } })
          .then(response => response.ok ? response.json() : null)
          .catch(() => null)
          .finally(() => clearTimeout(timer));
      }

      function flattenTopics(items, out) {
        if (!Array.isArray(items)) return;
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (!item || typeof item !== "object") continue;
          if (Array.isArray(item.Topics)) flattenTopics(item.Topics, out);
          const url = typeof item.FirstURL === "string" ? item.FirstURL : "";
          const title = plain(item.Text);
          if (/^https?:\/\//i.test(url) && title) out.push({ title: title, url: url });
        }
      }

      function buildPayload(ddg, wiki) {
        const links = [];
        const seen = new Set();
        function add(link) {
          if (!link || !/^https?:\/\//i.test(link.url) || seen.has(link.url)) return;
          if (NexusWebView.blocks(link.url) && /duckduckgo\.com$/i.test(hostOf(link.url))) return;
          seen.add(link.url);
          links.push(link);
        }
        let answer = "";
        let abstract = "";
        let abstractURL = "";
        let heading = "";
        if (ddg && typeof ddg === "object") {
          answer = plain(ddg.Answer).slice(0, 280);
          abstract = plain(ddg.AbstractText).slice(0, 420);
          heading = plain(ddg.Heading).slice(0, 160);
          abstractURL = typeof ddg.AbstractURL === "string" ? ddg.AbstractURL : "";
          if (abstractURL && !/^https?:\/\//i.test(abstractURL)) abstractURL = "";
          const raw = [];
          flattenTopics(ddg.Results, raw);
          flattenTopics(ddg.RelatedTopics, raw);
          for (let i = 0; i < raw.length && links.length < 8; i += 1) {
            if (abstractURL && raw[i].url === abstractURL) continue;
            add({ title: raw[i].title, url: raw[i].url, note: "", source: "DuckDuckGo" });
          }
        }
        const wikiItems = wiki && wiki.query && Array.isArray(wiki.query.search) ? wiki.query.search : [];
        for (let i = 0; i < wikiItems.length && links.length < 10; i += 1) {
          const title = plain(wikiItems[i].title);
          if (!title) continue;
          add({
            title: title,
            url: wikiUrl(wikiItems[i].title),
            note: plain(wikiItems[i].snippet).slice(0, 180),
            source: "Wikipedia"
          });
        }
        return {
          answer: answer,
          abstract: abstract,
          abstractURL: abstractURL,
          heading: heading,
          links: links,
          failed: !ddg && !wiki
        };
      }

      function renderNotice(tab) {
        const panel = document.createElement("div");
        panel.className = "browser-notice";
        const heading = document.createElement("h2");
        heading.textContent = tab.blocked ? "This site can't open inside NEXUS yet" : "This page didn't open";
        const lead = document.createElement("p");
        lead.className = "browser-lead";
        if (tab.blocked) {
          lead.textContent = (hostOf(tab.url) || "This site") + " refuses to be shown inside another app. NEXUS is still a website, so that block stands. The App Store version can open it here. For now, open it in Safari.";
        } else {
          lead.textContent = tab.notice || "Something went wrong opening that page.";
        }
        const actions = document.createElement("div");
        actions.className = "browser-actions";
        if (/^https?:\/\//i.test(tab.url)) {
          const safari = textButton("Open in Safari");
          safari.dataset.external = tab.url;
          actions.append(safari);
        }
        const copy = textButton("Copy link");
        copy.dataset.act = "copy";
        actions.append(copy);
        panel.append(heading, lead, actions);
        stage.append(panel);
        setStatus(hostOf(tab.url) || "");
      }

      function renderShelf() {
        const panel = document.createElement("div");
        panel.className = "browser-panel";
        const heading = document.createElement("h2");
        const back = textButton("Back to the page");
        back.dataset.act = "close-shelf";
        if (shelf === "bookmarks") {
          heading.textContent = "Bookmarks";
          panel.append(heading, back);
          if (!bookmarks.length) {
            const empty = document.createElement("p");
            empty.className = "browser-empty";
            empty.textContent = "No bookmarks yet. Open a page and tap the star.";
            panel.append(empty);
          }
          for (let i = 0; i < bookmarks.length; i += 1) panel.append(shelfRow(bookmarks[i], "bookmark"));
        } else if (shelf === "history") {
          heading.textContent = "History";
          const clear = textButton("Clear history");
          clear.dataset.act = "clear-history";
          panel.append(heading, back, clear);
          if (!historyItems.length) {
            const empty = document.createElement("p");
            empty.className = "browser-empty";
            empty.textContent = "Nothing here yet.";
            panel.append(empty);
          }
          for (let i = 0; i < historyItems.length; i += 1) panel.append(shelfRow(historyItems[i], "history"));
        } else {
          heading.textContent = "Downloads";
          const lead = document.createElement("p");
          lead.className = "browser-lead";
          lead.textContent = "Files NEXUS was able to save. Text opens in Files. A binary file can be copied to the iPhone from here.";
          panel.append(heading, lead, back);
          storage.fs.list("/Downloads").then(items => {
            if (!panel.isConnected) return;
            const files = items.filter(item => item.kind === "file");
            if (!files.length) {
              const empty = document.createElement("p");
              empty.className = "browser-empty";
              empty.textContent = "Downloads is empty.";
              panel.append(empty);
              return;
            }
            for (let i = 0; i < files.length; i += 1) {
              const file = files[i];
              const row = document.createElement("div");
              row.className = "browser-row";
              const strong = document.createElement("strong");
              strong.textContent = file.name;
              const small = document.createElement("small");
              small.textContent = file.path;
              row.append(strong, small);
              const saved = downloads.find(item => item.path === file.path && item.blobId);
              if (saved) {
                const copy = textButton("Save a copy to this iPhone");
                copy.dataset.exportId = saved.blobId;
                row.append(copy);
              }
              panel.append(row);
            }
          }).catch(() => {
            if (!panel.isConnected) return;
            const empty = document.createElement("p");
            empty.className = "browser-empty";
            empty.textContent = "Couldn't read Downloads.";
            panel.append(empty);
          });
        }
        stage.append(panel);
      }

      function shelfRow(item, kind) {
        const row = document.createElement("div");
        row.className = "browser-row";
        const open = document.createElement("button");
        open.type = "button";
        open.className = "browser-link";
        open.dataset.url = item.url;
        open.dataset.query = item.query || "";
        const strong = document.createElement("strong");
        strong.textContent = item.title || item.url;
        const small = document.createElement("small");
        small.textContent = item.query ? "Search · " + item.url : item.url;
        open.append(strong, small);
        const remove = textButton(kind === "bookmark" ? "Remove" : "Remove");
        remove.dataset.removeKind = kind;
        remove.dataset.removeId = item.id;
        row.append(open, remove);
        return row;
      }

      function onState(state) {
        if (!state) return;
        const tab = active();
        if (state.loading) {
          root.classList.add("is-loading");
          setStatus("Opening…");
          paintChrome();
          return;
        }
        root.classList.remove("is-loading");
        if (state.embedded && tab && tab.kind === "page" && tab.url === state.url) {
          const title = String(state.title || hostOf(tab.url) || tab.title || "Page").slice(0, 160);
          tab.title = title;
          retitle(tab.url, title);
          setStatus(where());
          paintChrome();
          remember();
          return;
        }
        if (state.slow && tab && tab.kind === "page") {
          setStatus("This is taking a while. You can open it in Safari from the menu.");
          paintChrome();
          return;
        }
        if (state.stopped) {
          setStatus("Stopped.");
          paintChrome();
        }
      }

      function onBlocked(payload) {
        const tab = active();
        const url = payload && payload.url;
        if (!tab || tab.kind !== "page" || !url || tab.url !== url) return;
        applyNotice(tab, url, true, "");
        if (tab.index >= 0) tab.history[tab.index] = snapshot(tab);
        root.classList.remove("is-loading");
        present();
      }

      function onError(payload) {
        const tab = active();
        const url = payload && payload.url;
        const message = payload && payload.message || "That page didn't open.";
        if (!tab || (url && tab.url && tab.url !== url)) return;
        if (tab.kind === "page") {
          applyNotice(tab, tab.url, false, message);
          if (tab.index >= 0) tab.history[tab.index] = snapshot(tab);
          root.classList.remove("is-loading");
          present();
          return;
        }
        setStatus(message);
      }

      function onDownload(payload) {
        if (!payload) return;
        if (payload.base64) {
          saveBase64(payload).catch(error => setStatus(error.message || "Couldn't save that download."));
          return;
        }
        if (payload.url) saveUrl(payload.url);
      }

      function toggleStar() {
        const item = currentBookmark();
        if (!item) {
          setStatus("Open a page before bookmarking it.");
          return;
        }
        const index = bookmarks.findIndex(entry => entry.url === item.url);
        if (index >= 0) {
          bookmarks.splice(index, 1);
          setStatus("Bookmark removed.");
        } else {
          bookmarks.unshift({
            id: uid(),
            url: item.url,
            title: String(item.title || item.url).slice(0, 160),
            query: item.query || "",
            at: Date.now()
          });
          if (bookmarks.length > 100) bookmarks.length = 100;
          setStatus("Bookmarked. " + where());
        }
        persist("browser.bookmarks", bookmarks);
        paintChrome();
        remember();
      }

      function closeMenu() {
        menuOpen = false;
        menu.classList.add("hidden");
        menu.textContent = "";
      }

      function openMenu() {
        menu.textContent = "";
        menu.style.top = (tabStrip.offsetHeight + toolbar.offsetHeight + 4) + "px";
        const items = [
          ["New tab", "new-tab"],
          ["Home", "home"],
          ["Bookmarks", "bookmarks"],
          ["History", "history"],
          ["Downloads", "downloads"],
          ["Save to Downloads", "save"],
          ["Open in Safari", "safari"]
        ];
        for (let i = 0; i < items.length; i += 1) {
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.menu = items[i][1];
          button.textContent = items[i][0];
          menu.append(button);
        }
        menu.classList.remove("hidden");
        menuOpen = true;
      }

      function newTab() {
        if (tabs.length >= 12) {
          setStatus("Close a tab first. Twelve is the limit, so the phone stays quick.");
          return;
        }
        const tab = blankTab();
        tabs.push(tab);
        activeId = tab.id;
        shelf = "";
        present();
      }

      function closeTab(id) {
        const index = tabs.findIndex(tab => tab.id === id);
        if (index < 0) return;
        const was = tabs[index].id === activeId;
        tabs.splice(index, 1);
        if (!tabs.length) {
          const tab = blankTab();
          tabs.push(tab);
          activeId = tab.id;
        } else if (was) activeId = tabs[Math.min(index, tabs.length - 1)].id;
        shelf = "";
        present();
      }

      function reloadOrStop() {
        if (root.classList.contains("is-loading")) {
          view.stop();
          root.classList.remove("is-loading");
          setStatus("Stopped.");
          paintChrome();
          return;
        }
        const tab = active();
        if (!tab) return;
        if (tab.kind === "results") {
          searchCache.delete(tab.query);
          present();
          return;
        }
        if (tab.kind === "page") {
          if (shouldLive()) view.open(tab.url);
          return;
        }
        if (tab.kind === "notice" && tab.url && !tab.blocked && !NexusWebView.blocks(tab.url)) {
          applyPage(tab, tab.url);
          if (tab.index >= 0) tab.history[tab.index] = snapshot(tab);
          present();
        }
      }

      async function uniquePath(filename) {
        const clean = String(filename || "download").replace(/[\\/]/g, "-").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80) || "download";
        const dot = clean.lastIndexOf(".");
        const stem = dot > 0 ? clean.slice(0, dot) : clean;
        const ext = dot > 0 ? clean.slice(dot) : "";
        for (let i = 1; i < 100; i += 1) {
          const name = i === 1 ? stem + ext : stem + " " + i + ext;
          let path = "";
          try { path = storage.path.join("/Downloads", name); }
          catch (error) { continue; }
          if (!(await storage.fs.exists(path))) return path;
        }
        return storage.path.join("/Downloads", stem + "-" + Date.now() + ext);
      }

      async function ensureDownloads() {
        const info = await storage.fs.stat("/Downloads");
        if (!info) await storage.fs.mkdir("/Downloads");
        else if (info.kind !== "folder") throw new Error("Downloads isn't a folder.");
      }

      function fileNameFrom(response, url) {
        const header = response.headers.get("content-disposition") || "";
        const star = /filename\*=(?:UTF-8''|)([^;]+)/i.exec(header);
        const basic = /filename="?([^";]+)"?/i.exec(header);
        let name = "";
        if (star) {
          try { name = decodeURIComponent(star[1].trim().replace(/"/g, "")); }
          catch (error) { name = star[1]; }
        } else if (basic) name = basic[1];
        if (!name) {
          try { name = new URL(url).pathname.split("/").pop() || ""; }
          catch (error) { name = ""; }
        }
        name = name.replace(/[\\/]/g, "-").replace(/[\u0000-\u001f]/g, "").trim();
        if (!name || name === "." || name === "..") name = "download";
        return name.slice(0, 80);
      }

      function isTextFile(mime, name) {
        if (/^text\//i.test(mime)) return true;
        if (/\/(?:json|xml|javascript|csv|svg\+xml)$/i.test(mime) || /\+json$|\+xml$/i.test(mime)) return true;
        if (!mime && /\.(txt|md|csv|json|xml|html|htm|svg|css|js)$/i.test(name)) return true;
        return false;
      }

      async function readLimited(response) {
        const length = Number(response.headers.get("content-length") || 0);
        if (length > MAX_BYTES) return null;
        if (!response.body || typeof response.body.getReader !== "function") {
          const buffer = await response.arrayBuffer();
          return buffer.byteLength > MAX_BYTES ? null : buffer;
        }
        const reader = response.body.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const step = await reader.read();
          if (step.done) break;
          total += step.value.byteLength;
          if (total > MAX_BYTES) {
            try { await reader.cancel(); } catch (error) { /* ignore */ }
            return null;
          }
          chunks.push(step.value);
        }
        const out = new Uint8Array(total);
        let offset = 0;
        for (let i = 0; i < chunks.length; i += 1) {
          out.set(chunks[i], offset);
          offset += chunks[i].byteLength;
        }
        return out.buffer;
      }

      function rememberDownload(entry) {
        downloads = downloads.filter(item => item.path !== entry.path);
        downloads.unshift(entry);
        if (downloads.length > 40) downloads.length = 40;
        persist("browser.downloads", downloads);
      }

      async function saveText(name, text, url) {
        await ensureDownloads();
        const path = await uniquePath(name);
        await storage.fs.write(path, text);
        rememberDownload({
          path: path,
          blobId: "",
          name: path.slice(path.lastIndexOf("/") + 1),
          mime: "text/plain",
          url: url || "",
          bytes: text.length,
          at: Date.now()
        });
        setStatus("Saved in Downloads as " + path.slice(path.lastIndexOf("/") + 1) + ". Open Files to read it.");
      }

      async function saveUrl(target) {
        if (NexusWebView.blocks(target)) {
          setStatus("This site doesn't let NEXUS save the file. Open it in Safari to download it onto the iPhone.");
          return;
        }
        setStatus("Saving…");
        let response;
        try {
          response = await fetch(target, { credentials: "omit", redirect: "follow" });
        } catch (error) {
          setStatus("This site doesn't let NEXUS save the file. Open it in Safari to download it onto the iPhone.");
          return;
        }
        if (!response.ok) {
          setStatus("The site returned an error, so nothing was saved.");
          return;
        }
        const mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        const buffer = await readLimited(response);
        if (!buffer) {
          setStatus("That file is over 4 MB, which is too large to keep inside NEXUS.");
          return;
        }
        const name = fileNameFrom(response, target);
        if (isTextFile(mime, name)) {
          const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
          await saveText(name.includes(".") ? name : name + ".txt", text, target);
          return;
        }
        const blobId = "download:" + Date.now().toString(36) + ":" + Math.random().toString(36).slice(2, 8);
        await storage.blobs.put(blobId, buffer);
        await ensureDownloads();
        const noteName = name + ".txt";
        const path = await uniquePath(noteName);
        const note = [
          name,
          "",
          "Saved from " + target,
          "Type: " + (mime || "unknown"),
          "Size: " + buffer.byteLength + " bytes",
          "",
          "Files keeps this note because the file itself isn't text.",
          "In Browser, open the menu, choose Downloads, then Save a copy to this iPhone."
        ].join("\n");
        await storage.fs.write(path, note);
        rememberDownload({
          path: path,
          blobId: blobId,
          name: name,
          mime: mime,
          url: target,
          bytes: buffer.byteLength,
          at: Date.now()
        });
        setStatus("Saved in Downloads. Use Browser → Downloads to copy the file to this iPhone.");
      }

      async function saveBase64(payload) {
        const binary = atob(String(payload.base64 || ""));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        if (bytes.byteLength > MAX_BYTES) throw new Error("That file is over 4 MB, which is too large to keep inside NEXUS.");
        const name = String(payload.filename || "download").replace(/[\\/]/g, "-").slice(0, 80) || "download";
        const mime = String(payload.mime || "");
        if (isTextFile(mime, name)) {
          await saveText(name, new TextDecoder("utf-8", { fatal: false }).decode(bytes), payload.url || "");
          return;
        }
        const blobId = "download:" + Date.now().toString(36);
        await storage.blobs.put(blobId, bytes.buffer);
        await ensureDownloads();
        const path = await uniquePath(name + ".txt");
        await storage.fs.write(path, name + "\n\nSaved from the web view.\n");
        rememberDownload({
          path: path,
          blobId: blobId,
          name: name,
          mime: mime,
          url: payload.url || "",
          bytes: bytes.byteLength,
          at: Date.now()
        });
        setStatus("Saved in Downloads.");
      }

      async function saveCurrent() {
        const tab = active();
        if (!tab || tab.kind === "home") {
          setStatus("Open a page or a search before saving.");
          return;
        }
        if (tab.kind === "results") {
          const payload = searchCache.get(tab.query);
          const lines = ["Search: " + tab.query, "Full results: " + ddgLink(tab.query), ""];
          if (payload) {
            if (payload.answer) lines.push(payload.answer, "");
            if (payload.abstract) lines.push(payload.heading, payload.abstract, payload.abstractURL, "");
            for (let i = 0; i < payload.links.length; i += 1) lines.push(payload.links[i].title, payload.links[i].url, "");
          }
          const stem = tab.query.replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 40) || "search";
          await saveText(stem + ".txt", lines.join("\n"), ddgLink(tab.query));
          return;
        }
        if (tab.url) await saveUrl(tab.url);
      }

      async function exportDownload(blobId) {
        const data = await storage.blobs.get(blobId);
        if (!data) {
          setStatus("That copy is no longer stored.");
          return;
        }
        const item = downloads.find(entry => entry.blobId === blobId);
        const blob = new Blob([data], { type: (item && item.mime) || "application/octet-stream" });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.download = (item && item.name) || "download";
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(href), 4000);
        setStatus("Asked the iPhone to save a copy.");
      }

      function copyLink() {
        const tab = active();
        const url = tab && tab.url;
        if (!url) return;
        const done = () => setStatus("Link copied.");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(done).catch(() => {
            address.value = url;
            address.select();
            setStatus("Select the address and copy it.");
          });
          return;
        }
        address.value = url;
        address.select();
        setStatus("Select the address and copy it.");
      }

      function onKey(event) {
        if (!win.isConnected) {
          document.removeEventListener("keydown", onKey);
          return;
        }
        if (!win.classList.contains("focused")) return;
        const key = event.key.toLowerCase();
        if (event.key === "Escape" && menuOpen) {
          event.stopPropagation();
          closeMenu();
          return;
        }
        if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
        if (key === "l") {
          event.preventDefault();
          address.focus();
          address.select();
        } else if (key === "t") {
          event.preventDefault();
          newTab();
        } else if (key === "w") {
          event.preventDefault();
          closeTab(activeId);
        }
      }

      function onVisibility() {
        if (!win.isConnected) {
          document.removeEventListener("visibilitychange", onVisibility);
          return;
        }
        const tab = active();
        if (!tab || tab.kind !== "page" || shelf) return;
        if (shouldLive()) view.resume();
        else view.park(tab.url);
      }

      function onClass() {
        const tab = active();
        if (!tab || tab.kind !== "page" || shelf) return;
        if (win.classList.contains("minimized")) view.park(tab.url);
        else if (shouldLive()) view.resume();
      }

      form.addEventListener("submit", event => {
        event.preventDefault();
        addressFocused = false;
        go(address.value);
      });
      address.addEventListener("focus", () => { addressFocused = true; });
      address.addEventListener("blur", () => { addressFocused = false; });
      backBtn.addEventListener("click", () => {
        if (shelf) { shelf = ""; present(); return; }
        const tab = active();
        if (tab && tab.index > 0) travel(tab.index - 1);
      });
      forwardBtn.addEventListener("click", () => {
        const tab = active();
        if (tab && tab.index >= 0 && tab.index < tab.history.length - 1) travel(tab.index + 1);
      });
      reloadBtn.addEventListener("click", () => reloadOrStop());
      starBtn.addEventListener("click", () => toggleStar());
      menuBtn.addEventListener("click", () => {
        if (menuOpen) closeMenu();
        else openMenu();
      });

      root.addEventListener("click", event => {
        const closeId = event.target.closest("[data-close-tab]");
        if (closeId) {
          event.stopPropagation();
          closeTab(closeId.dataset.closeTab);
          return;
        }
        const select = event.target.closest("[data-tab]");
        if (select) {
          if (select.dataset.tab === activeId && !shelf) return;
          activeId = select.dataset.tab;
          shelf = "";
          present();
          return;
        }
        const act = event.target.closest("[data-act]");
        if (act && act.dataset.act === "new-tab") newTab();
      });

      stage.addEventListener("click", event => {
        const external = event.target.closest("[data-external]");
        if (external) {
          openExternal(external.dataset.external);
          return;
        }
        const remove = event.target.closest("[data-remove-id]");
        if (remove) {
          const id = remove.dataset.removeId;
          if (remove.dataset.removeKind === "bookmark") bookmarks = bookmarks.filter(item => item.id !== id);
          else historyItems = historyItems.filter(item => item.id !== id);
          persist(remove.dataset.removeKind === "bookmark" ? "browser.bookmarks" : "browser.history", remove.dataset.removeKind === "bookmark" ? bookmarks : historyItems);
          setStatus(remove.dataset.removeKind === "bookmark" ? "Bookmark removed." : "Removed from history.");
          present();
          return;
        }
        const exporter = event.target.closest("[data-export-id]");
        if (exporter) {
          exportDownload(exporter.dataset.exportId).catch(() => setStatus("Couldn't copy that file out."));
          return;
        }
        const action = event.target.closest("[data-act]");
        if (action && action.dataset.act === "copy") { copyLink(); return; }
        if (action && action.dataset.act === "close-shelf") { shelf = ""; present(); return; }
        if (action && action.dataset.act === "clear-history") {
          historyItems = [];
          persist("browser.history", historyItems);
          setStatus("History cleared.");
          present();
          return;
        }
        const opener = event.target.closest("[data-url]");
        if (!opener || !stage.contains(opener)) return;
        const query = opener.dataset.query || "";
        const url = opener.dataset.url;
        if (query) navigate(tab => applySearch(tab, query));
        else if (url) go(url);
      });

      menu.addEventListener("click", event => {
        const button = event.target.closest("[data-menu]");
        if (!button) return;
        const action = button.dataset.menu;
        closeMenu();
        if (action === "new-tab") newTab();
        else if (action === "home") navigate(applyHome);
        else if (action === "bookmarks" || action === "history" || action === "downloads") {
          shelf = action;
          present();
        } else if (action === "save") {
          saveCurrent().catch(error => setStatus(error.message || "Couldn't save that."));
        } else if (action === "safari") {
          const tab = active();
          const url = tab && tab.kind === "results" ? ddgLink(tab.query) : tab && tab.url;
          if (url) openExternal(url);
          else setStatus("Nothing to open in Safari yet.");
        }
      });

      document.addEventListener("pointerdown", event => {
        if (!menuOpen) return;
        if (event.target.closest(".browser-menu") || event.target.closest(".browser-menu-btn")) return;
        closeMenu();
      }, { passive: true });

      document.addEventListener("keydown", onKey);
      document.addEventListener("visibilitychange", onVisibility);
      const classObserver = new MutationObserver(onClass);
      classObserver.observe(win, { attributes: true, attributeFilter: ["class"] });
      const lifeObserver = new MutationObserver(() => {
        if (win.isConnected) return;
        lifeObserver.disconnect();
        classObserver.disconnect();
        document.removeEventListener("keydown", onKey);
        document.removeEventListener("visibilitychange", onVisibility);
        if (searchAbort) searchAbort.abort();
        view.destroy();
      });
      if (win.parentElement) lifeObserver.observe(win.parentElement, { childList: true });

      win._getState = () => ({
        activeIndex: Math.max(0, tabs.findIndex(tab => tab.id === activeId)),
        tabs: tabs.map(tab => {
          const start = Math.max(0, tab.history.length - 30);
          return {
            kind: tab.kind,
            url: tab.url,
            query: tab.query,
            title: tab.title,
            blocked: !!tab.blocked,
            notice: tab.notice || "",
            history: tab.history.slice(start),
            index: tab.index - start
          };
        })
      });

      if (NexusWebView.kind === "native") {
        const place = () => {
          if (document.body.classList.contains("is-interacting")) return;
          const rect = stage.getBoundingClientRect();
          view.setFrame({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
        };
        if (typeof ResizeObserver === "function") {
          const observer = new ResizeObserver(place);
          observer.observe(stage);
        }
        document.addEventListener("pointerup", place, { passive: true });
      }

      present();
      booting = false;
    }
  };
})();
