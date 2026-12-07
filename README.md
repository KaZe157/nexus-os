# NEXUS OS

**An experimental local-first desktop environment for iPhone.**

NEXUS OS explores how far a desktop-style computing environment can go inside Apple's iOS restrictions, without jailbreaking and without depending on a remote computer.

## Current status

Milestone 0.4 adds a Browser. Milestone 0.3 still runs a real Linux shell on the iPhone, inside the browser:

- Desktop, dock, app launcher, and draggable, resizable windows
- Virtual filesystem (folders and text files) stored in IndexedDB
- Files, Notes, Browser, Calculator, Settings, and Terminal
- Browser with an address bar, tabs, back/forward/reload, DuckDuckGo search, and bookmarks and history saved on this device
- Terminal boots Alpine Linux 3.25 on this device with [v86](https://github.com/copy/v86) and gives you a shell
- The NEXUS file workspace is shared with Linux at `/nexus`
- Linux can install a small shelf of programs (`nano`, `curl`, `less`, `htop`, `file`) with `apk`, including after you reload. The shelf is stored with NEXUS, so it does not depend on another website
- Wallpaper and open-window layout restored after reload
- PWA manifest and service worker so the shell, and the Linux image, open offline after the first visit

**Important:** Files are a private workspace inside the browser, not the iPhone's system filesystem. Linux is an emulator inside that same sandbox. This project does not replace iOS and does not jailbreak the device.

## Run it

The project is static HTML, CSS, and JavaScript. Publish the repository with GitHub Pages, then open the Pages URL in Safari. On iPhone, use Safari's Share menu → Add to Home Screen.

For local development, serve the repository root over HTTP. Service workers do not work from a plain `file://` URL.

```sh
python3 -m http.server 8080
```

Then open `http://localhost:8080/`.

## Try the workspace

Open Files → Documents → Welcome.txt. Change the text, pick a wallpaper in Settings, move a window, then reload. The file, wallpaper, and window layout should still be there. After the first online load, the same check works offline.

In Safari Private Browsing the desktop still opens. Files last only until you close the tab, and Settings says so. Linux can still boot for that visit, but a saved snapshot of its memory is not kept (see below).

## Try Linux

1. Open Terminal from the dock or the desktop.
2. Wait until the window says Alpine is ready. The first boot loads the emulator and the Linux image. Later boots in the same visit are immediate, because Linux is only paused.
3. Type `ls /nexus`, `cat /nexus/Documents/Welcome.txt`, and `uname -a`.
4. `echo hello > /nexus/Documents/from-linux.txt`, then look at that file in Files.
5. On iPhone, tap **Keyboard** if the on-screen keyboard does not appear. **Ctrl** holds until the next key (Ctrl-C stops a program). A hardware keyboard works when the terminal is focused.
6. Install a program: `apk update` and then `apk add nano`. `nano --version` should print a version. `curl`, `less`, `htop`, and `file` install the same way. BusyBox `wget` is already there.
7. Reload the page, open Terminal, and run `nano --version` again. The program is installed again from the shelf. Files you saved in `/nexus` are still there. A file you left only inside Linux (for example in `/root`) is not.

Linux does not start until Terminal is opened. Hiding the window, or leaving Safari, pauses it so the desktop stays responsive. Opening Terminal again continues the same session until the tab is discarded.

## Try the Browser

Open Browser from the dock, the desktop icon, or the app launcher. It does not load until you open it.

1. Type a few words and press Go. You get a short answer from DuckDuckGo when it has one, and Wikipedia pages you can open here.
2. Tap **Open full results in Safari** when you want DuckDuckGo's own results list. That site refuses to appear inside another app.
3. Type `example.com` or open Wikipedia. The page loads inside the window.
4. Type `google.com` or `youtube.com`. NEXUS explains that the site can't open here yet and offers **Open in Safari**. Nothing is sent through a proxy to sneak the page in.
5. Tap the star. Close NEXUS, open it again, and open Browser. The bookmark and the history are still there.
6. Open the menu (☰) and choose **Save to Downloads**. A text page the site allows NEXUS to read is saved in the Downloads folder. Files can open it. Some sites refuse that read; the menu then tells you to use Safari.

Back and Forward walk through addresses you opened. Switching tabs, hiding the window, or leaving Safari unloads the page so it does not keep working in the background. Coming back loads that address again.

## Performance & device target

NEXUS OS targets iPhone 15 and newer (A16, A17 Pro, and later) on a current iOS Safari. Older phones are not a goal.

Window movement uses `translate3d` and is applied once per frame. Pointer listeners are passive, and IndexedDB is not on that path: the workspace is cached in memory, and writes are batched and debounced. App scripts download the first time that app opens. The dock is the only frosted-glass blur, so large windows stay opaque and cheap to move.

The emulator runs in a Web Worker, not on the thread that draws the desktop. Guest RAM is 128 MB, plus a small VGA buffer, which is the budget chosen for a Safari tab on iPhone 15. The JIT inside v86 can use more memory if you run a lot of programs; if iOS reloads the tab, open Terminal again. Linux pauses on `visibilitychange` and when the Terminal window is minimized or closed. Package downloads run in that same worker, so the desktop keeps moving while `apk` is fetching.

A full memory snapshot is not saved. v86 can export one, but it is about as large as the guest RAM. Writing that into IndexedDB from Safari is slow and often fails, and restoring it would put the shared folder back to the moment of the snapshot. Your files are the durable state. A command that is still running is not kept after the tab goes away. Within one visit, pause and resume keep the running system in memory, which is the fast path.

## Roadmap

- [x] **0.1 — Desktop shell.** Window manager, dock, launcher, demo apps, PWA manifest, offline app shell.
- [x] **0.2 — Local storage.** IndexedDB virtual filesystem, File Manager, Notes saved as files, persisted wallpaper and window layout. If IndexedDB is blocked, the desktop still runs for the session.
- [x] **0.3 — Linux.** Alpine Linux 3.25 in Terminal, emulated by v86 in a worker, serial console on xterm.js, shared folder at `/nexus`, offline caching of the image. No RAM snapshot (explained above). The guest can install the built-in program shelf over v86's fetch network. It cannot open a general internet connection. A desktop Chrome session reached the shell in about 5 seconds, and the desktop stayed at 60fps while it booted. An iPhone will be slower. See [Limits](#limits).
- [x] **0.4 — Browser.** Address bar, DuckDuckGo search, back/forward/reload, tabs, bookmarks, and history saved with the rest of the workspace. Pages that allow embedding open in the window. Google, YouTube, DuckDuckGo's own site, and others that refuse show an "open in Safari" page. No proxy. The page surface is `js/browser/webview.js`, so a later App Store build can swap the iframe for a real web view. See [How the Browser is wired](#how-the-browser-is-wired).
- [ ] **0.5 — Native wrapper.** A native iOS wrapper may improve integration, but building and signing it requires Apple's supported toolchain. iOS still does not permit replacing the operating system or running arbitrary persistent background services. The Browser is the first piece ready for that swap (`capacitor/nexus-webview/`).

## How Linux is wired

- **Emulator:** v86 (BSD-2-Clause) and SeaBIOS / SeaVGABIOS (LGPL-2.1), stored under `vendor/v86/`. Versions and checksums are in `vendor/v86/NOTICE.md`.
- **Guest:** Alpine Linux 3.25.0, 32-bit, kernel `7.3.7-1-virt`, plus Alpine's minirootfs. v86 cannot run 64-bit kernels. The image is `vendor/linux/vmlinuz` and `vendor/linux/initrd.gz`. The kernel is unmodified. Source links and licenses are in `vendor/linux/NOTICE.md`.
- **Shell:** the init script in the initrd (`vendor/linux/init`) mounts the 9p share, brings up the virtual network, and starts BusyBox `sh` on the serial port. It does not start OpenRC. `uname -a` reports the Alpine kernel. `/etc/alpine-release` reads `3.25.0`.
- **Terminal:** xterm.js 6 and the fit addon, MIT, under `vendor/xterm/`. They are loaded only when Terminal opens. Output is batched to the desktop about every frame.
- **Shared files:** v86's built-in 9p server is the whole NEXUS text workspace. Linux mounts it at `/nexus` with `cache=none`, so a read sees the current file and a write is reported back. The desktop applies those writes to IndexedDB (origin `linux`, so they are not sent straight back). Notes and Files refresh when Linux changes a file. Very large or non-text files stay inside Linux only, because the workspace stores text.
- **Offline:** the service worker cache is `nexus-shell-v4` and precaches the emulator, firmware, kernel, initrd, terminal UI, the package shelf, and the Browser. After one online visit, `apk add nano` works with the network off.
- **Network:** v86's fetch backend, in the worker, with no relay. The guest is given `192.168.86.100` directly. This virt kernel has no packet socket, so DHCP cannot be used; those are the addresses the fetch backend already uses. The emulator answers DNS. What you can and cannot download is in [Installing programs](#installing-programs).

## Installing programs

A web page cannot open a normal network connection. The ways to give this Linux a network, and what NEXUS uses, are:

1. **v86's fetch network (this is the default).** The guest sends ordinary HTTP. The browser repeats that download with `fetch()`. No relay and no extra service. It works for files on this same site, and for any other site that explicitly allows the browser to read the response (CORS). Alpine's package servers were checked from here: they answer the download, and they do not send the header a browser needs, so `apk` cannot use them directly. Safari has the same rule. A service worker cannot bypass it either.
2. **A package shelf on this site (also the default).** NEXUS carries a small set of official Alpine 3.25 packages and serves them from the same place as the desktop. `apk update` and `apk add nano` use that shelf. It works offline after the first visit, because the service worker saved the files. The list is in `cat /etc/nexus-shelf` and in `vendor/linux/NOTICE.md`.
3. **A proxy you choose (off unless you turn it on).** Settings has **Optional package proxy**. It is blank by default. If you paste an address, Linux sends package downloads and other web requests through it, and Alpine's real `main` and `community` catalogs are added. The proxy can see those addresses and the files, and it can go away. NEXUS does not pick a public proxy for you. A prefix such as `https://your-proxy.example/` is appended with the real address. If the proxy wants that address escaped, use `https://your-proxy.example/?u={url}`. On the public site the proxy itself has to be `https://`, because the page is. Use **Restart** in Terminal after saving.
4. **A full relay (not included).** v86 can also send raw Ethernet or TCP over a WebSocket to a relay. That would make `ssh` and real `ping` work, and the relay would carry every connection. Public relays are someone else's computer. This build does not point at one.

DNS inside the guest is answered by the emulator (every name points at the virtual router, and the web address is taken from the HTTP `Host` line). Certificates for shelf downloads are the browser's, not a bundle inside Linux, because the browser does the HTTPS request. `http://` is what you type in Linux. `https://` from inside Linux is not connected. When the page is already HTTPS, the browser still fetches the `http://` address securely.

Programs you add are remembered as a list on this device. The next time Linux boots, it installs that list again from the shelf. That is fast and works offline. It is not a disk image of the running system: configuration you changed under `/etc`, and files you left in `/root`, start over. Put work you care about in `/nexus`.

### What a future iPhone app would unlock

Wrapping this page with Capacitor does not, by itself, give Linux a raw socket. The web view still uses the browser's fetch rules. Two things in that native build would go further, both without a paid service and without a jailbreak:

- Turning on Capacitor's native HTTP (so `fetch` is done by the app, not by page CORS) would let the same fetch network reach Alpine's real servers and other websites. `apk add` could install anything in the catalog. It would still be HTTP only: no `ssh`, and `ping` would still be the emulator answering itself.
- A small relay inside the app, using the phone's own network stack, would give Linux real TCP. The guest would talk to that relay on the phone. No company in the middle. That is the piece that would make programs such as `ssh` possible. iOS would still suspend the app in the background, and the phone would still not be a Linux host.

## How the Browser is wired

The Browser window is `js/apps/browser.js`. It is downloaded the first time you open Browser, same as the other apps. The part that actually shows a web page is separate, in `js/browser/webview.js`, so it can be replaced later without rebuilding the tabs, the address bar, or the saved bookmarks.

Today that part creates a sandboxed iframe. A website is not allowed to do more than that. The frame cannot navigate NEXUS itself out from under you. While you drag the window, the page inside does not take the finger events, so the drag stays on the desktop thread.

Some sites send `X-Frame-Options` or `Content-Security-Policy: frame-ancestors` and refuse to be shown in a frame. Google, YouTube, GitHub, and DuckDuckGo's own site are known examples, so NEXUS does not even try them (that also avoids a console error from the refusal). For everyone else, the frame is attempted. If the site refuses, the window says **this site can't open inside NEXUS yet** and offers Safari. There is no proxy and no paid service in front of the page.

Search uses DuckDuckGo's free instant-answer API (no account, no key) and Wikipedia's public search API. Both allow a page to read the results. The links that can be embedded open here. **Open full results in Safari** goes to `https://duckduckgo.com/?q=…` for the real results list, which cannot be embedded.

Bookmarks and history are settings in the same IndexedDB workspace as your files (`browser.bookmarks`, `browser.history`). They survive a reload. In Private Browsing they last until the tab closes, like everything else. Tabs themselves are part of the window layout, so an open Browser comes back with its tabs.

Downloads: **Save to Downloads** reads the current address when the site allows another origin to read it, and writes text into `/Downloads` (open it from Files). A binary file is stored beside a short note, and Browser → Downloads can hand a copy to the iPhone. A site that refuses the read is not fetched through a workaround. Background tabs are not kept loaded. Hiding the window or leaving Safari unloads the page too.

The App Store build swaps the iframe for a `WKWebView`. Two ways, neither required for the website:

- If `Capacitor.Plugins.NexusWebView` exists and has `load`, the adapter uses it.
- Or call `NexusWebView.register(factory)` before Browser opens.

The method names, events, and a Swift starting point are in `capacitor/nexus-webview/`. That code is not part of the Pages site and is not compiled here.

## Limits

- This is a PC emulator in JavaScript, not a native Linux install. It is slower than the iPhone's own CPU and uses a fixed 128 MB of guest memory.
- Boot is lazy, but the first boot in a visit still has to emulate the firmware and the kernel. Pausing is instant; the next visit boots again.
- iOS may kill a background tab under memory pressure. The files survive. The running shell does not.
- There is no shared-memory fast path. GitHub Pages cannot send the headers browsers require for `SharedArrayBuffer`, so v86 schedules itself with a nested worker instead. The desktop thread is still free.
- The shell is serial (`ttyS0`), not a graphical Linux desktop. The on-screen terminal follows the window size; the guest's line editor keeps the serial port's default width.
- Private Browsing cannot keep files after the tab closes.
- Linux cannot open a raw internet connection from the browser. `ping` is answered inside the emulator and does not prove the internet works. `ssh` and other non-HTTP programs cannot reach the outside. See [Installing programs](#installing-programs).

## On an iPhone

Use iPhone 15 or newer, in Safari (or a Home Screen icon you added from Safari):

1. Open the GitHub Pages site once while online, and leave it until Terminal has booted at least one time. That stores the Linux image for offline use.
2. Add to Home Screen if you want it standalone.
3. Open Terminal. Wait for "Alpine is ready".
4. Tap **Keyboard**, then type `uname -a` and Return.
5. Type `cat /nexus/Documents/Welcome.txt`.
6. Switch to Files and confirm the same Welcome.txt is there.
7. Hide NEXUS (swipe home) and come back. The desktop should still move, and Terminal should still be the same session if iOS did not reload the tab.
8. Turn on airplane mode, kill the tab, and open NEXUS again. The desktop and Terminal should still load. `apk add nano` should still work, because the shelf was saved on the phone.
9. Open Browser, search for a word, then open `example.com`. Star it, reload NEXUS, and confirm the bookmark is still there. Try `google.com` and use **Open in Safari**.

## Technical direction

1. **Desktop shell:** PWA with HTML, CSS, and JavaScript.
2. **Local persistence:** IndexedDB workspace (milestone 0.2) and offline assets. Text files are memory-cached; the Linux image is a static file cached by the service worker, not loaded until Terminal opens.
3. **Linux:** v86 in a worker, Alpine 3.25 over a serial console, NEXUS files shared through 9p. HTTP through the browser's fetch, plus a same-origin package shelf. No RAM snapshots, for the reasons above.
4. **Browser:** an iframe behind `js/browser/webview.js`. Search is DuckDuckGo's free API plus Wikipedia. Bookmarks, history, and downloads stay in the local workspace.
5. **Native option:** a native iOS wrapper may improve integration, but building and signing it requires Apple's supported development toolchain. The same Browser adapter can then use a Capacitor `WKWebView` (`capacitor/nexus-webview/`). That native build is also what would let Linux reach more of the network, as described under [Installing programs](#installing-programs). iOS still does not permit replacing the operating system or running arbitrary persistent background services.

## Constraints we will not pretend away

- iOS apps and browser tabs are sandboxed.
- A PWA cannot become a native Linux host or gain unrestricted filesystem access.
- External-display behaviour is controlled by iOS and does not provide a general-purpose DeX-style independent desktop to a web app.
- A local emulator runs within browser/app resource limits; it is not equivalent to a native Linux installation.
- A website cannot open raw network sockets. Linux can download from addresses the page itself is allowed to download. It cannot replace that rule.
- The Browser cannot show a site that forbids framing. That is the site's choice. The App Store web view is what removes the limit, not a proxy.

## Project principles

- €0 budget: no paid APIs, hosting, subscriptions or build services.
- Local-first runtime: no remote PC or cloud compute.
- Internet may be used for updates and optional online services, not as the machine running the desktop.
- No jailbreak.

## Licenses

NEXUS application code in this repository is the project's own work. Third-party pieces are vendored so the app does not call a CDN at runtime:

- v86, BSD-2-Clause: `vendor/v86/LICENSE`
- SeaBIOS and VGA BIOS, LGPL-2.1: `vendor/v86/SeaBIOS-COPYING.LESSER`
- Alpine Linux userland and the Linux kernel (GPL-2.0 for the kernel; other packages keep their own licenses): `vendor/linux/NOTICE.md`
- xterm.js and the fit addon, MIT: `vendor/xterm/LICENSE` and `vendor/xterm/LICENSE-addon-fit`
