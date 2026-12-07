# NexusWebView (Capacitor scaffold)

This folder is not used by the website. NEXUS on GitHub Pages shows pages in a sandboxed iframe, because that is all a website is allowed to do. Many sites (Google, YouTube, DuckDuckGo's own pages) refuse that and have to open in Safari.

When NEXUS is wrapped with Capacitor for the App Store, the iPhone can show those sites in a real web view — the same kind of view Safari uses. Nothing in the Browser window needs to be rewritten. `js/browser/webview.js` already looks for a native view and uses it instead of the iframe when it is there.

## What the Browser expects

A plugin named `NexusWebView` with:

| Method | Meaning |
| --- | --- |
| `load({ url })` | Show this http(s) address |
| `reload({ url })` | Load it again |
| `stop()` | Stop waiting |
| `suspend({ url })` | Hide the web view and stop loading, but remember the address |
| `resume({ url })` | Show it again |
| `destroy()` | Remove the web view |
| `setFrame({ x, y, width, height })` | Place it over the Browser window. Called when the window is resized, and once when a drag ends — not on every finger move |

Events the page listens for:

| Event | When |
| --- | --- |
| `state` | `{ url, title, loading, canGoBack, canGoForward }` after a navigation |
| `download` | `{ url, filename, mime, base64 }` for a file the web view received. Keep base64 small (a couple of megabytes). The Browser saves it into the NEXUS Downloads folder |
| `error` | `{ url, message }` |

`blocked` is not needed for a real web view. Sites refuse iframes, not a top-level web view.

`js/browser/webview.js` uses the plugin automatically when `Capacitor.Plugins.NexusWebView.load` exists. You can also call `NexusWebView.register(factory)` before the Browser opens if the native side is wired differently.

Bookmarks, history, and Downloads stay in IndexedDB (`NexusStorage`). The native view does not need its own copy.

## Dropping it into a Capacitor iOS app

This is a sketch, not a finished Xcode project. Building it needs a Mac, Xcode, and a free Apple developer account. None of that runs from GitHub Pages.

1. Create the Capacitor app around this repository (`npx cap add ios`) when you are ready to ship. Do not add Capacitor to the Pages site.
2. Copy `NexusWebViewPlugin.swift` into the iOS app target.
3. Register the plugin with the Capacitor bridge (`bridge?.registerPluginInstance(NexusWebViewPlugin())`, or Capacitor's current equivalent).
4. Open the Browser. The address bar, tabs, bookmarks, and history stay as they are. Pages that used to say "open in Safari" should load in the web view.

The Swift file is the starting point for that plugin: one `WKWebView`, the methods above, and a small download hand-off. It is not compiled by the website.
