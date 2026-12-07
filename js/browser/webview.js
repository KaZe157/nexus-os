/* NEXUS web view adapter.
 *
 * The Browser talks only to this file. Today's build opens pages in a
 * sandboxed iframe, which is as far as a website is allowed to go. A later
 * Capacitor app can replace that iframe with a real iOS web view:
 *
 *   window.NexusWebView.register(handlers => nativeView);
 *
 * or install the plugin in capacitor/nexus-webview/. If
 * Capacitor.Plugins.NexusWebView.load exists, it is used automatically.
 *
 * A view understands:
 *   open(url)    show this address now
 *   reload()     open the current address again
 *   stop()       stop waiting for the current load
 *   park(url)    drop the live page but remember the address
 *   resume()     open the remembered address
 *   forget()     drop the live page and the address
 *   destroy()    release everything
 *   setFrame(r)  native only: where the web view should sit
 *
 * handlers.onState({ url, loading, embedded, title, slow, stopped })
 * handlers.onBlocked({ url })   the site refused to be embedded
 * handlers.onError({ url, message })
 * handlers.onDownload(payload)  native web view only
 *
 * This file does not proxy other people's websites.
 */
(() => {
  if (window.NexusWebView) return;

  const BLOCKED_SUFFIXES = [
    "duckduckgo.com",
    "youtube.com",
    "youtube-nocookie.com",
    "youtu.be",
    "googlevideo.com",
    "github.com",
    "facebook.com",
    "fb.com",
    "instagram.com",
    "twitter.com",
    "x.com",
    "tiktok.com",
    "linkedin.com",
    "reddit.com",
    "netflix.com",
    "amazon.com",
    "apple.com",
    "icloud.com",
    "microsoft.com",
    "live.com",
    "office.com",
    "dropbox.com",
    "slack.com",
    "mozilla.org"
  ];
  const SANDBOX = [
    "allow-forms",
    "allow-scripts",
    "allow-modals",
    "allow-pointer-lock",
    "allow-downloads",
    "allow-same-origin"
  ].join(" ");

  let customFactory = null;

  function hostIs(host, suffix) {
    return host === suffix || host.endsWith("." + suffix);
  }

  function isGoogle(host) {
    if (hostIs(host, "google.com")) return true;
    return /(^|\.)google\.(?:com?\.)?[a-z]{2}$/.test(host);
  }

  function isBlockedHost(hostname) {
    const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
    if (!host) return false;
    if (isGoogle(host)) return true;
    for (let i = 0; i < BLOCKED_SUFFIXES.length; i += 1) {
      if (hostIs(host, BLOCKED_SUFFIXES[i])) return true;
    }
    return false;
  }

  function rejectionReason(url) {
    let parsed;
    try { parsed = new URL(url); }
    catch (error) { return "That address isn't usable."; }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "Only web addresses can open here.";
    if (parsed.username || parsed.password) return "Remove the name and password from the address and try again.";
    if (parsed.origin === location.origin) return "That address is this NEXUS app. Pick a site on the web.";
    return "";
  }

  function parse(input) {
    const text = String(input || "").trim();
    if (!text) return { type: "empty" };
    if (/[\u0000-\u001f]/.test(text)) return { type: "invalid", message: "That address isn't usable." };
    let url = null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      if (!/^https?:\/\//i.test(text)) return { type: "invalid", message: "Only web addresses (http and https) can open here." };
      try { url = new URL(text); }
      catch (error) { return { type: "invalid", message: "That address isn't usable." }; }
    } else if (/^(localhost|(\d{1,3}\.){3}\d{1,3}|[a-z0-9-]+(\.[a-z0-9-]+)+)(:\d+)?([/?#].*)?$/i.test(text)) {
      try { url = new URL("https://" + text); }
      catch (error) { return { type: "invalid", message: "That address isn't usable." }; }
    } else {
      return { type: "search", query: text };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { type: "invalid", message: "Only web addresses (http and https) can open here." };
    }
    if (url.username || url.password) {
      return { type: "invalid", message: "Remove the name and password from the address and try again." };
    }
    return { type: "url", url: url.href, host: url.hostname };
  }

  function blocks(input) {
    try {
      return isBlockedHost(new URL(input).hostname);
    } catch (error) {
      const parsed = parse(input);
      return parsed.type === "url" && isBlockedHost(parsed.host);
    }
  }

  function callHandler(handlers, name, payload) {
    if (!handlers || typeof handlers[name] !== "function") return;
    try { handlers[name](payload); }
    catch (error) { /* a view must keep working if the app throws */ }
  }

  function nativePlugin() {
    const cap = window.Capacitor;
    const plugins = cap && cap.Plugins;
    const plugin = plugins && plugins.NexusWebView;
    if (!plugin || typeof plugin.load !== "function") return null;
    return plugin;
  }

  function createNative(plugin, handlers) {
    let url = "";
    const removers = [];

    function listen(name, fn) {
      if (typeof plugin.addListener !== "function") return;
      try {
        const result = plugin.addListener(name, fn);
        if (result && typeof result.then === "function") {
          result.then(handle => {
            if (handle && typeof handle.remove === "function") removers.push(handle);
          }).catch(() => {});
        } else if (result && typeof result.remove === "function") removers.push(result);
      } catch (error) { /* events are optional while the plugin is still a stub */ }
    }

    listen("state", state => {
      const next = state || {};
      if (next.url) url = next.url;
      callHandler(handlers, "onState", next);
    });
    listen("blocked", payload => callHandler(handlers, "onBlocked", payload || { url: url }));
    listen("download", payload => callHandler(handlers, "onDownload", payload || {}));
    listen("error", payload => callHandler(handlers, "onError", payload || { url: url, message: "The web view hit a problem." }));

    function call(method, args) {
      if (typeof plugin[method] !== "function") return;
      try {
        const result = plugin[method](args || {});
        if (result && typeof result.catch === "function") result.catch(() => {});
      } catch (error) {
        callHandler(handlers, "onError", { url: url, message: "The native web view didn't respond." });
      }
    }

    return {
      element: null,
      open(next) {
        url = next;
        call("load", { url: next });
      },
      reload() { if (url) call("reload", { url: url }); },
      stop() { call("stop"); },
      park(next) {
        if (next) url = next;
        call("suspend", { url: url });
      },
      resume() { if (url) call("resume", { url: url }); },
      forget() {
        url = "";
        call("suspend");
      },
      destroy() {
        for (let i = 0; i < removers.length; i += 1) {
          try { removers[i].remove(); } catch (error) { /* ignore */ }
        }
        call("destroy");
      },
      setFrame(rect) { call("setFrame", rect || {}); }
    };
  }

  function createIframe(handlers) {
    const host = document.createElement("div");
    host.className = "browser-frame-host";
    let frame = null;
    let url = "";
    let generation = 0;
    let timer = 0;

    function clearTimer() {
      if (timer) clearTimeout(timer);
      timer = 0;
    }

    function dropFrame() {
      clearTimer();
      if (!frame) return;
      frame.remove();
      frame = null;
    }

    function refused(target) {
      try {
        const href = String(target.contentWindow.location.href || "");
        if (!href || href === "about:blank" || href.indexOf("about:") === 0) return "blocked";
        if (new URL(href).origin === location.origin) return "same-origin";
        return "";
      } catch (error) {
        return "";
      }
    }

    function open(next) {
      generation += 1;
      const token = generation;
      url = next;
      dropFrame();
      const rejection = rejectionReason(next);
      if (rejection) {
        callHandler(handlers, "onError", { url: next, message: rejection });
        callHandler(handlers, "onState", { url: next, loading: false, embedded: false });
        return;
      }
      if (isBlockedHost(new URL(next).hostname)) {
        callHandler(handlers, "onBlocked", { url: next });
        callHandler(handlers, "onState", { url: next, loading: false, embedded: false, blocked: true });
        return;
      }
      const element = document.createElement("iframe");
      element.className = "browser-frame";
      element.title = "Web page";
      element.setAttribute("sandbox", SANDBOX);
      element.referrerPolicy = "strict-origin-when-cross-origin";
      element.addEventListener("load", () => {
        if (token !== generation || frame !== element) return;
        clearTimer();
        const problem = refused(element);
        if (problem === "blocked") {
          dropFrame();
          callHandler(handlers, "onBlocked", { url: url });
          callHandler(handlers, "onState", { url: url, loading: false, embedded: false, blocked: true });
          return;
        }
        if (problem === "same-origin") {
          dropFrame();
          callHandler(handlers, "onError", { url: url, message: "That page redirected back into NEXUS, so it was closed." });
          callHandler(handlers, "onState", { url: url, loading: false, embedded: false });
          return;
        }
        let title = "";
        try { title = element.contentDocument && element.contentDocument.title || ""; }
        catch (error) { title = ""; }
        callHandler(handlers, "onState", { url: url, loading: false, embedded: true, title: title });
      });
      frame = element;
      callHandler(handlers, "onState", { url: next, loading: true, embedded: false });
      timer = setTimeout(() => {
        if (token !== generation) return;
        callHandler(handlers, "onState", { url: url, loading: false, embedded: false, slow: true });
      }, 12000);
      // Set the address before inserting the frame. Inserting first fires a
      // load for about:blank, which looks the same as a site that refused the frame.
      element.src = next;
      host.appendChild(element);
    }

    return {
      element: host,
      open: open,
      reload() { if (url) open(url); },
      stop() {
        generation += 1;
        clearTimer();
        if (frame) frame.src = "about:blank";
        callHandler(handlers, "onState", { url: url, loading: false, embedded: false, stopped: true });
      },
      park(next) {
        generation += 1;
        if (next) url = next;
        dropFrame();
        callHandler(handlers, "onState", { url: url, loading: false, embedded: false, suspended: true });
      },
      resume() { if (url) open(url); },
      forget() {
        generation += 1;
        url = "";
        dropFrame();
      },
      destroy() {
        generation += 1;
        url = "";
        dropFrame();
        host.remove();
      },
      setFrame() {}
    };
  }

  window.NexusWebView = {
    get kind() {
      if (customFactory) return "native";
      if (nativePlugin()) return "native";
      return "iframe";
    },
    parse: parse,
    blocks: blocks,
    rejection: rejectionReason,
    register(factory) {
      if (typeof factory !== "function") throw new Error("Web view factory must be a function.");
      customFactory = factory;
    },
    create(handlers) {
      if (customFactory) return customFactory(handlers || {});
      const plugin = nativePlugin();
      if (plugin) return createNative(plugin, handlers || {});
      return createIframe(handlers || {});
    }
  };
})();
