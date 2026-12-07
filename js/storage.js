/* NEXUS storage — local workspace for apps and, later, a v86 guest.
 *
 * NexusStorage.fs is a POSIX-style text filesystem. Paths are absolute
 * ("/Documents/Welcome.txt"). The whole text tree is cached in memory after
 * startup; IndexedDB is only touched while loading and during a debounced
 * flush, never while a window is being dragged.
 *
 * NexusStorage.blobs is the place for large binary objects such as a virtual
 * disk. Blobs are not loaded at startup and are not kept in the text cache.
 *
 * If IndexedDB cannot be opened (Safari Private Browsing, for example) the
 * same API keeps working against memory for this visit only.
 */
(() => {
  const DB_NAME = "nexus-os";
  const DB_VERSION = 1;
  const SESSION_KEY = "session:desktop";
  const SETTING_PREFIX = "setting:";
  const FLUSH_DELAY = 320;
  const OPEN_TIMEOUT = 4000;
  const SEED_FOLDERS = ["Desktop", "Documents", "Downloads", "Pictures"];
  const WELCOME_PATH = "/Documents/Welcome.txt";
  const WELCOME_TEXT = [
    "Welcome to NEXUS OS.",
    "",
    "This file lives in the browser on your iPhone, not in the iOS Files app.",
    "It stays here when you reload or reopen NEXUS, including offline.",
    "",
    "Create folders and notes from Files. Wallpaper and window positions are saved on this device the same way.",
    "",
    "Safari Private Browsing cannot keep this data after you close the tab."
  ].join("\n");

  const entries = new Map();
  const byParent = new Map();
  const kv = new Map();
  const memoryBlobs = new Map();
  let dirtyEntries = new Map();
  let dirtyKv = new Map();
  let db = null;
  let mode = "memory";
  let persistent = false;
  let booted = false;
  let fallbackReason = "";
  let lastError = null;
  let flushTimer = 0;
  let writing = null;
  let needsFlush = false;
  let pendingLegacyClear = false;
  const listeners = new Set();

  function emit(event) {
    for (const listener of listeners) {
      try { listener(event); } catch (error) { /* listeners must not break a save */ }
    }
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function fail(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  function parentOf(path) {
    if (!path || path === "/") return null;
    const index = path.lastIndexOf("/");
    return index <= 0 ? "/" : path.slice(0, index);
  }

  function nameOf(path) {
    if (!path || path === "/") return "";
    return path.slice(path.lastIndexOf("/") + 1);
  }

  function join(dir, name) {
    return dir === "/" ? "/" + name : dir + "/" + name;
  }

  function normalize(path) {
    if (typeof path !== "string") throw fail("invalid-path", "Path is required.");
    let value = path.trim().replace(/\\/g, "/");
    if (!value.startsWith("/")) value = "/" + value;
    const parts = [];
    for (const part of value.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (parts.length) parts.pop();
        continue;
      }
      parts.push(part);
    }
    return parts.length ? "/" + parts.join("/") : "/";
  }

  function assertName(name) {
    if (typeof name !== "string") throw fail("invalid-name", "Name is required.");
    const value = name.trim();
    if (!value || value === "." || value === ".." || /[\\/]/.test(value) || /[\u0000-\u001f]/.test(value)) {
      throw fail("invalid-name", "Use a name without slashes.");
    }
    if (value.length > 128) throw fail("invalid-name", "That name is too long.");
    return value;
  }

  function byteSize(text) {
    const value = String(text);
    for (let i = 0; i < value.length; i += 1) {
      if (value.charCodeAt(i) > 0x7f) return new TextEncoder().encode(value).length;
    }
    return value.length;
  }

  function plainClone(value) {
    if (value === undefined) return null;
    return JSON.parse(JSON.stringify(value));
  }

  function publish(entry) {
    if (!entry) return null;
    return {
      path: entry.path,
      name: entry.name,
      parent: entry.parent,
      kind: entry.kind,
      created: entry.created,
      modified: entry.modified,
      size: entry.size
    };
  }

  function link(parent, child) {
    if (parent == null) return;
    let set = byParent.get(parent);
    if (!set) {
      set = new Set();
      byParent.set(parent, set);
    }
    set.add(child);
  }

  function unlink(parent, child) {
    const set = byParent.get(parent);
    if (!set) return;
    set.delete(child);
    if (!set.size) byParent.delete(parent);
  }

  function makeFolder(path) {
    const now = Date.now();
    return {
      path,
      name: nameOf(path),
      parent: parentOf(path),
      kind: "folder",
      content: "",
      created: now,
      modified: now,
      size: 0
    };
  }

  function makeFile(path, content) {
    const now = Date.now();
    const text = String(content ?? "");
    return {
      path,
      name: nameOf(path),
      parent: parentOf(path),
      kind: "file",
      content: text,
      created: now,
      modified: now,
      size: byteSize(text)
    };
  }

  function remember(row) {
    entries.set(row.path, row);
    link(row.parent, row.path);
    dirtyEntries.set(row.path, "put");
  }

  function seedMemory() {
    const root = makeFolder("/");
    root.parent = null;
    root.name = "";
    remember(root);
    for (const name of SEED_FOLDERS) remember(makeFolder("/" + name));
    remember(makeFile(WELCOME_PATH, WELCOME_TEXT));
  }

  function resetMaps() {
    entries.clear();
    byParent.clear();
    kv.clear();
    dirtyEntries = new Map();
    dirtyKv = new Map();
  }

  function failureMessage(error) {
    const name = error && (error.name || error.code);
    if (name === "SecurityError" || name === "InvalidStateError" || name === "unavailable") {
      return "Safari blocked site storage, which is what Private Browsing does. Files last only until you close NEXUS.";
    }
    return "Site storage didn't open, so files last only until you close NEXUS.";
  }

  function resetToMemory(error) {
    try { if (db) db.close(); } catch (closeError) { /* ignore */ }
    db = null;
    mode = "memory";
    fallbackReason = failureMessage(error);
    resetMaps();
    seedMemory();
    dirtyEntries = new Map();
    dirtyKv = new Map();
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      let factory = null;
      try {
        factory = typeof indexedDB === "undefined" ? null : indexedDB;
      } catch (error) {
        reject(error);
        return;
      }
      if (!factory || typeof factory.open !== "function") {
        reject(fail("unavailable", "IndexedDB is not available."));
        return;
      }
      let request;
      try {
        request = factory.open(DB_NAME, DB_VERSION);
      } catch (error) {
        reject(error);
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(fail("timeout", "IndexedDB did not respond."));
      }, OPEN_TIMEOUT);
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      request.onerror = () => finish(reject, request.error || fail("unavailable", "IndexedDB failed to open."));
      request.onblocked = () => finish(reject, fail("blocked", "IndexedDB is blocked."));
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("entries")) {
          const store = database.createObjectStore("entries", { keyPath: "path" });
          store.createIndex("byParent", "parent", { unique: false });
        }
        if (!database.objectStoreNames.contains("kv")) {
          database.createObjectStore("kv", { keyPath: "key" });
        }
        if (!database.objectStoreNames.contains("blobs")) {
          database.createObjectStore("blobs", { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        if (settled) {
          try { request.result.close(); } catch (error) { /* ignore */ }
          return;
        }
        const database = request.result;
        database.onversionchange = () => {
          try { database.close(); } catch (error) { /* ignore */ }
        };
        finish(resolve, database);
      };
    });
  }

  function loadAll() {
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(["entries", "kv"], "readonly");
      } catch (error) {
        reject(error);
        return;
      }
      const entriesReq = tx.objectStore("entries").getAll();
      const kvReq = tx.objectStore("kv").getAll();
      tx.oncomplete = () => {
        for (const row of entriesReq.result || []) {
          if (!row || typeof row.path !== "string" || (row.kind !== "file" && row.kind !== "folder")) continue;
          entries.set(row.path, row);
          link(row.parent, row.path);
        }
        for (const row of kvReq.result || []) kv.set(row.key, row.value);
        resolve();
      };
      tx.onerror = () => reject(tx.error || fail("read", "Could not read storage."));
      tx.onabort = () => reject(tx.error || fail("aborted", "Could not read storage."));
    });
  }

  function migrateLegacy() {
    if (mode !== "indexeddb") return;
    let legacy = null;
    try { legacy = localStorage.getItem("nexus-notes"); } catch (error) { return; }
    if (legacy == null || legacy === "") return;
    if (entries.has("/Documents/Notes.txt")) {
      pendingLegacyClear = true;
      return;
    }
    if (!entries.has("/Documents")) return;
    remember(makeFile("/Documents/Notes.txt", legacy));
    pendingLegacyClear = true;
  }

  function clearLegacy() {
    if (!pendingLegacyClear || mode !== "indexeddb") return;
    pendingLegacyClear = false;
    try { localStorage.removeItem("nexus-notes"); } catch (error) { /* ignore */ }
  }

  function requeue(entryOps, kvOps) {
    for (const [path, op] of entryOps) {
      if (!dirtyEntries.has(path)) dirtyEntries.set(path, op);
    }
    for (const [key, op] of kvOps) {
      if (!dirtyKv.has(key)) dirtyKv.set(key, op);
    }
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || fail("write", "Could not write storage."));
      tx.onabort = () => reject(tx.error || fail("aborted", "Storage write was aborted."));
    });
  }

  function flush() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = 0;
    }
    if (mode !== "indexeddb" || !db) {
      clearLegacy();
      return Promise.resolve();
    }
    if (writing) {
      needsFlush = true;
      return writing;
    }
    if (!dirtyEntries.size && !dirtyKv.size) {
      clearLegacy();
      return Promise.resolve();
    }
    const entryOps = dirtyEntries;
    const kvOps = dirtyKv;
    dirtyEntries = new Map();
    dirtyKv = new Map();
    let tx;
    try {
      tx = db.transaction(["entries", "kv"], "readwrite");
      const entryStore = tx.objectStore("entries");
      const kvStore = tx.objectStore("kv");
      for (const [path, op] of entryOps) {
        if (op === "del" || !entries.has(path)) entryStore.delete(path);
        else entryStore.put(entries.get(path));
      }
      for (const [key, op] of kvOps) {
        if (op === "del" || !kv.has(key)) kvStore.delete(key);
        else kvStore.put({ key, value: kv.get(key) });
      }
      if (typeof tx.commit === "function") tx.commit();
    } catch (error) {
      try { if (tx) tx.abort(); } catch (abortError) { /* ignore */ }
      requeue(entryOps, kvOps);
      lastError = error;
      return Promise.resolve();
    }
    writing = txDone(tx).then(() => {
      writing = null;
      lastError = null;
      clearLegacy();
      if (needsFlush || dirtyEntries.size || dirtyKv.size) {
        needsFlush = false;
        return flush();
      }
      return undefined;
    }).catch(error => {
      writing = null;
      lastError = error;
      requeue(entryOps, kvOps);
    });
    return writing;
  }

  function scheduleFlush() {
    if (writing) needsFlush = true;
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = 0;
      flush();
    }, FLUSH_DELAY);
  }

  function requireFolder(path) {
    const folder = entries.get(path);
    if (!folder || folder.kind !== "folder") throw fail("not-found", "Folder not found.");
    return folder;
  }

  function requireEntry(path) {
    const entry = entries.get(path);
    if (!entry) throw fail("not-found", "Not found.");
    return entry;
  }

  function collect(path, acc) {
    acc.push(path);
    const kids = byParent.get(path);
    if (!kids) return;
    for (const child of kids) collect(child, acc);
  }

  function relocate(path, next, origin) {
    const source = requireEntry(path);
    if (path === "/") throw fail("root", "The home folder stays where it is.");
    if (entries.has(next)) throw fail("exists", "That name is already used.");
    const paths = [];
    collect(path, paths);
    const rows = paths.map(old => entries.get(old));
    unlink(source.parent, path);
    for (const old of paths) {
      const kids = byParent.get(old);
      if (kids) kids.clear();
      byParent.delete(old);
      entries.delete(old);
      dirtyEntries.set(old, "del");
    }
    for (const row of rows) {
      const movedPath = next + row.path.slice(path.length);
      const moved = {
        path: movedPath,
        name: nameOf(movedPath),
        parent: parentOf(movedPath),
        kind: row.kind,
        content: row.content,
        created: row.created,
        modified: row.path === path ? Date.now() : row.modified,
        size: row.size
      };
      entries.set(movedPath, moved);
      link(moved.parent, movedPath);
      dirtyEntries.set(movedPath, "put");
    }
    scheduleFlush();
    emit({ type: "relocate", from: path, to: next, origin: origin || "app" });
    return publish(entries.get(next));
  }

  function stat(path) {
    const run = () => publish(entries.get(normalize(path)) || null);
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function list(path) {
    const run = () => {
      const dir = normalize(path);
      requireFolder(dir);
      const set = byParent.get(dir);
      const out = [];
      if (set) {
        for (const child of set) out.push(publish(entries.get(child)));
      }
      out.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      return out;
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function read(path) {
    const run = () => {
      const entry = requireEntry(normalize(path));
      if (entry.kind !== "file") throw fail("not-file", "That is a folder.");
      return entry.content;
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function write(path, text, origin) {
    const run = () => {
      const target = normalize(path);
      if (target === "/") throw fail("root", "Choose a file name.");
      requireFolder(parentOf(target));
      const existing = entries.get(target);
      if (existing && existing.kind !== "file") throw fail("not-file", "That name is a folder.");
      const data = String(text ?? "");
      const now = Date.now();
      const row = {
        path: target,
        name: nameOf(target),
        parent: parentOf(target),
        kind: "file",
        content: data,
        created: existing ? existing.created : now,
        modified: now,
        size: byteSize(data)
      };
      entries.set(target, row);
      link(row.parent, target);
      dirtyEntries.set(target, "put");
      scheduleFlush();
      emit({ type: "write", path: target, origin: origin || "app" });
      return publish(row);
    };
    if (!booted) return ready.then(run);
    try { return Promise.resolve(run()); }
    catch (error) { return Promise.reject(error); }
  }

  function mkdir(path, origin) {
    const run = () => {
      const target = normalize(path);
      if (target === "/") return publish(entries.get("/"));
      if (entries.has(target)) throw fail("exists", "That name is already used.");
      requireFolder(parentOf(target));
      const row = makeFolder(target);
      remember(row);
      scheduleFlush();
      emit({ type: "mkdir", path: target, origin: origin || "app" });
      return publish(row);
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function rename(path, newName, origin) {
    const run = () => {
      const target = normalize(path);
      const entry = requireEntry(target);
      if (target === "/") throw fail("root", "The home folder cannot be renamed.");
      const name = assertName(newName);
      const next = join(entry.parent, name);
      if (next === target) return publish(entry);
      return relocate(target, next, origin);
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function move(path, destDir, origin) {
    const run = () => {
      const target = normalize(path);
      const dest = normalize(destDir);
      const entry = requireEntry(target);
      if (target === "/") throw fail("root", "The home folder stays where it is.");
      requireFolder(dest);
      if (dest === target || dest.startsWith(target + "/")) {
        throw fail("invalid", "Cannot move a folder into itself.");
      }
      const next = join(dest, entry.name);
      if (next === target) return publish(entry);
      return relocate(target, next, origin);
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function remove(path, origin) {
    const run = () => {
      const target = normalize(path);
      if (target === "/") throw fail("root", "The home folder cannot be deleted.");
      const entry = requireEntry(target);
      const paths = [];
      collect(target, paths);
      unlink(entry.parent, target);
      for (const old of paths) {
        const kids = byParent.get(old);
        if (kids) kids.clear();
        byParent.delete(old);
        entries.delete(old);
        dirtyEntries.set(old, "del");
      }
      scheduleFlush();
      emit({ type: "remove", path: target, origin: origin || "app" });
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function exists(path) {
    const run = () => entries.has(normalize(path));
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function settingKey(key) {
    if (typeof key !== "string" || !key) throw fail("invalid", "Setting name is required.");
    return SETTING_PREFIX + key;
  }

  function settingsGet(key, fallback) {
    const run = () => {
      const stored = settingKey(key);
      return kv.has(stored) ? plainClone(kv.get(stored)) : fallback;
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function settingsSet(key, value) {
    const run = () => {
      kv.set(settingKey(key), plainClone(value));
      dirtyKv.set(settingKey(key), "put");
      scheduleFlush();
    };
    if (!booted) return ready.then(run);
    try { run(); return Promise.resolve(); }
    catch (error) { return Promise.reject(error); }
  }

  function settingsAll() {
    const run = () => {
      const out = {};
      for (const [key, value] of kv) {
        if (key.startsWith(SETTING_PREFIX)) out[key.slice(SETTING_PREFIX.length)] = plainClone(value);
      }
      return out;
    };
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function sessionLoad() {
    const run = () => kv.has(SESSION_KEY) ? plainClone(kv.get(SESSION_KEY)) : null;
    return booted ? Promise.resolve().then(run) : ready.then(run);
  }

  function sessionSave(state) {
    const run = () => {
      kv.set(SESSION_KEY, plainClone(state));
      dirtyKv.set(SESSION_KEY, "put");
      scheduleFlush();
    };
    if (!booted) return ready.then(run);
    try { run(); return Promise.resolve(); }
    catch (error) { return Promise.reject(error); }
  }

  function blobPut(id, data) {
    const key = String(id || "");
    if (!key) return Promise.reject(fail("invalid", "Blob id is required."));
    if (mode !== "indexeddb" || !db) {
      memoryBlobs.set(key, data);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction("blobs", "readwrite");
        tx.objectStore("blobs").put({ id: key, data, modified: Date.now() });
        if (typeof tx.commit === "function") tx.commit();
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || fail("blob", "Could not store the blob."));
      tx.onabort = () => reject(tx.error || fail("aborted", "Could not store the blob."));
    });
  }

  function blobGet(id) {
    const key = String(id || "");
    if (!key) return Promise.resolve(null);
    if (mode !== "indexeddb" || !db) return Promise.resolve(memoryBlobs.has(key) ? memoryBlobs.get(key) : null);
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction("blobs", "readonly");
      } catch (error) {
        reject(error);
        return;
      }
      const request = tx.objectStore("blobs").get(key);
      tx.oncomplete = () => resolve(request.result ? request.result.data : null);
      tx.onerror = () => reject(tx.error || fail("blob", "Could not read the blob."));
      tx.onabort = () => reject(tx.error || fail("aborted", "Could not read the blob."));
    });
  }

  function blobRemove(id) {
    const key = String(id || "");
    if (!key) return Promise.resolve();
    if (mode !== "indexeddb" || !db) {
      memoryBlobs.delete(key);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction("blobs", "readwrite");
        tx.objectStore("blobs").delete(key);
        if (typeof tx.commit === "function") tx.commit();
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || fail("blob", "Could not delete the blob."));
      tx.onabort = () => reject(tx.error || fail("aborted", "Could not delete the blob."));
    });
  }

  async function refreshPersistence() {
    try {
      if (navigator.storage && typeof navigator.storage.persisted === "function") {
        persistent = !!(await navigator.storage.persisted());
      }
    } catch (error) {
      persistent = false;
    }
    return persistent;
  }

  async function requestPersistence() {
    try {
      if (!navigator.storage) return persistent;
      if (typeof navigator.storage.persisted === "function") {
        persistent = !!(await navigator.storage.persisted());
      }
      if (!persistent && typeof navigator.storage.persist === "function") {
        persistent = !!(await navigator.storage.persist());
      }
    } catch (error) {
      persistent = false;
    }
    return persistent;
  }

  async function init() {
    try {
      db = await openDatabase();
      await loadAll();
      mode = "indexeddb";
      if (!entries.has("/")) seedMemory();
      migrateLegacy();
      await flush();
    } catch (error) {
      resetToMemory(error);
    }
    try { await refreshPersistence(); } catch (error) { persistent = false; }
    booted = true;
  }

  const ready = init().catch(error => {
    if (!booted) resetToMemory(error);
    booted = true;
  });

  window.NexusStorage = {
    ready,
    get mode() { return mode; },
    get available() { return mode === "indexeddb"; },
    get persistent() { return persistent; },
    get fallbackReason() { return fallbackReason; },
    get lastError() { return lastError; },
    requestPersistence,
    flush,
    subscribe,
    path: {
      normalize,
      join(dir, name) { return join(normalize(dir), assertName(name)); },
      parent(path) { return parentOf(normalize(path)); },
      basename(path) { return nameOf(normalize(path)); }
    },
    fs: { stat, list, read, write, mkdir, rename, move, remove, exists },
    settings: { get: settingsGet, set: settingsSet, all: settingsAll },
    session: { load: sessionLoad, save: sessionSave },
    blobs: { put: blobPut, get: blobGet, remove: blobRemove }
  };
})();
