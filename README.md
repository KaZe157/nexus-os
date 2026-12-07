# NEXUS OS

**An experimental local-first desktop environment for iPhone.**

NEXUS OS explores how far a desktop-style computing environment can go inside Apple's iOS restrictions, without jailbreaking and without depending on a remote computer.

## Current status

Milestone 0.2 is a browser desktop with a real on-device workspace:

- Desktop, dock, app launcher, and draggable, resizable windows
- Virtual filesystem (folders and text files) stored in IndexedDB
- Files, Notes, Calculator, Settings, and a demo Terminal
- Wallpaper and open-window layout restored after reload
- PWA manifest and service worker so the shell opens offline

**Important:** The Terminal is a demo shell, not Linux. Files are a private workspace inside the browser, not the iPhone's system filesystem. This project does not replace iOS and does not jailbreak the device.

## Run it

The project is static HTML, CSS, and JavaScript. Publish the repository with GitHub Pages, then open the Pages URL in Safari. On iPhone, use Safari's Share menu → Add to Home Screen.

For local development, serve the repository root over HTTP. Service workers do not work from a plain `file://` URL.

## Try the workspace

Open Files → Documents → Welcome.txt. Change the text, pick a wallpaper in Settings, move a window, then reload. The file, wallpaper, and window layout should still be there. After the first online load, the same check works offline.

In Safari Private Browsing the desktop still opens. Files last only until you close the tab, and Settings says so.

## Performance & device target

NEXUS OS targets iPhone 15 and newer (A16, A17 Pro, and later) on a current iOS Safari. Older phones are not a goal.

Window movement uses `translate3d` and is applied once per frame. Pointer listeners are passive, and IndexedDB is not on that path: the workspace is cached in memory, and writes are batched and debounced. A future virtual-machine disk belongs in blob storage and is not loaded at startup. App scripts download the first time that app opens. The dock is the only frosted-glass blur, so large windows stay opaque and cheap to move.

## Roadmap

- [x] **0.1 — Desktop shell.** Window manager, dock, launcher, demo apps, PWA manifest, offline app shell.
- [x] **0.2 — Local storage.** IndexedDB virtual filesystem, File Manager, Notes saved as files, persisted wallpaper and window layout. If IndexedDB is blocked, the desktop still runs for the session.
- [ ] **0.3 — Linux experiment.** Evaluate an in-browser emulator such as v86 with a small guest. Performance, memory, browser lifecycle, and guest compatibility have to be tested on an iPhone before this path is chosen. The guest disk would use the blob storage API.
- [ ] **0.4 — Native option.** A native iOS wrapper may improve integration, but building and signing it requires Apple's supported toolchain. iOS still does not permit replacing the operating system or running arbitrary persistent background services.

## Technical direction

1. **Desktop shell:** PWA with HTML, CSS, and JavaScript.
2. **Local persistence:** IndexedDB workspace (milestone 0.2) and offline assets. Text files are memory-cached; large binaries stay in a separate blob store.
3. **Linux experiment:** evaluate an in-browser emulator such as v86 with a compatible lightweight guest. Performance, memory pressure, browser lifecycle, and guest compatibility must be tested on-device before choosing this path.
4. **Native option:** a native iOS wrapper may improve integration, but building and signing it requires Apple's supported development toolchain. iOS still does not permit replacing the operating system or running arbitrary persistent background services.

## Constraints we will not pretend away

- iOS apps and browser tabs are sandboxed.
- A PWA cannot become a native Linux host or gain unrestricted filesystem access.
- External-display behaviour is controlled by iOS and does not provide a general-purpose DeX-style independent desktop to a web app.
- A local emulator, if feasible, runs within browser/app resource limits; it is not equivalent to a native Linux installation.

## Project principles

- €0 budget: no paid APIs, hosting, subscriptions or build services.
- Local-first runtime: no remote PC or cloud compute.
- Internet may be used for updates and optional online services, not as the machine running the desktop.
- No jailbreak.
