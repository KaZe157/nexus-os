# NEXUS OS

**An experimental local-first desktop environment for iPhone.**

NEXUS OS explores how far a desktop-style computing environment can go inside Apple's iOS restrictions, without jailbreaking and without depending on a remote computer.

## Current status

Stage 1 is a browser-based desktop-shell prototype:

- Desktop workspace, dock, app launcher and draggable windows
- Demo File Explorer, Notes, Calculator, Settings and Terminal UI
- Notes saved locally in browser storage
- PWA manifest and service worker for installability/offline shell caching

**Important:** The current Terminal is explicitly a demo shell, not Linux. The File Explorer currently shows sample entries, not the iPhone's unrestricted filesystem. This prototype does not replace iOS.

## Run it

The project is static HTML, CSS and JavaScript. Publish the repository with GitHub Pages, then open the Pages URL in Safari. On iPhone, use Safari's Share menu → Add to Home Screen.

For local development, serve the repository root over HTTP. Service workers do not work from a plain `file://` URL.

## Technical direction

1. **Desktop shell:** PWA with HTML/CSS/JavaScript.
2. **Local persistence:** IndexedDB-backed virtual workspace and offline assets.
3. **Linux experiment:** evaluate an in-browser emulator such as v86 with a compatible lightweight guest. Performance, memory pressure, browser lifecycle and guest compatibility must be tested on-device before choosing this path.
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
