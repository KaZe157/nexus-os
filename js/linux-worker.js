/* Linux guest.
 *
 * v86 runs in this worker so the desktop thread only receives terminal output.
 * The guest is Alpine (see vendor/linux/NOTICE.md). Its /nexus mount is a 9p
 * filesystem whose files are the NEXUS workspace. The main thread sends the
 * file tree before boot and receives writes afterwards.
 *
 * A full RAM snapshot is intentionally not taken. save_state() is about as
 * large as the guest RAM (128 MB). Writing that to IndexedDB on iPhone Safari
 * is slow and often fails, and restoring it would roll the shared folder
 * back. The files themselves are already stored by NexusStorage.
 */
importScripts(new URL("../vendor/v86/libv86.js", self.location.href).href);

const MEMORY = 128 * 1024 * 1024;
const TEXT_LIMIT = 256 * 1024;
const root = new URL("../", self.location.href);

let emulator = null;
let fs = null;
let mute = 0;
let online = false;
let shouldRun = false;
let booting = false;
const inbox = [];
const pushTimers = new Map();
let out = [];
let outTimer = 0;
let readySent = false;
let tail = "";

function post(message, transfer) {
  self.postMessage(message, transfer || []);
}

function asset(path) {
  return new URL(path, root).href;
}

function withMute(fn) {
  mute += 1;
  try {
    return fn();
  } finally {
    mute -= 1;
  }
}

function findPath(tree, id) {
  if (id === 0) return "/";
  const stack = [{ id: 0, path: "" }];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur.id)) continue;
    seen.add(cur.id);
    let entries;
    try { entries = tree.GetInode(cur.id).direntries; } catch (error) { continue; }
    if (!entries) continue;
    for (const [name, child] of entries) {
      if (name === "." || name === "..") continue;
      const childPath = cur.path + "/" + name;
      if (child === id) return childPath;
      try {
        if (tree.IsDirectory(child)) stack.push({ id: child, path: childPath });
      } catch (error) { /* skip a broken inode */ }
    }
  }
  return "";
}

function childPath(parentId, name) {
  if (!parentId) return "/" + name;
  const parent = fs.GetFullPath(parentId);
  return parent ? "/" + parent + "/" + name : "/" + name;
}

function flushOut() {
  outTimer = 0;
  if (!out.length) return;
  const bytes = new Uint8Array(out);
  out = [];
  post({ type: "output", bytes: bytes }, [bytes.buffer]);
}

function onByte(byte) {
  out.push(byte & 255);
  if (!outTimer) outTimer = setTimeout(flushOut, 16);
  if (readySent) return;
  tail += String.fromCharCode(byte & 255);
  if (tail.length > 64) tail = tail.slice(-64);
  if (tail.indexOf("nexus:~#") !== -1) {
    readySent = true;
    flushOut();
    post({ type: "ready" });
  }
}

async function pushFile(path) {
  if (!fs || mute) return;
  let data = null;
  try { data = await fs.read_file(path); } catch (error) { return; }
  if (!data || !data.length) {
    post({ type: "write", path: path, text: "" });
    return;
  }
  if (data.length > TEXT_LIMIT) {
    post({ type: "skipped", path: path });
    return;
  }
  try {
    post({ type: "write", path: path, text: new TextDecoder("utf-8", { fatal: true }).decode(data) });
  } catch (error) {
    post({ type: "skipped", path: path });
  }
}

function schedulePush(id) {
  if (mute || !fs) return;
  const path = findPath(fs, id);
  if (!path || path === "/") return;
  const prev = pushTimers.get(path);
  if (prev) clearTimeout(prev);
  pushTimers.set(path, setTimeout(() => {
    pushTimers.delete(path);
    pushFile(path);
  }, 80));
}

function installHooks() {
  const write = fs.Write.bind(fs);
  fs.Write = async function(id, offset, count, buffer) {
    await write(id, offset, count, buffer);
    schedulePush(id);
  };
  const unlink = fs.Unlink.bind(fs);
  fs.Unlink = function(parentId, name) {
    const path = mute ? "" : childPath(parentId, name);
    const result = unlink(parentId, name);
    if (!mute && result === 0 && path) post({ type: "remove", path: path });
    return result;
  };
  const mkdir = fs.CreateDirectory.bind(fs);
  fs.CreateDirectory = function(name, parentId) {
    const id = mkdir(name, parentId);
    if (!mute) post({ type: "mkdir", path: childPath(parentId, name) });
    return id;
  };
  const rename = fs.Rename.bind(fs);
  fs.Rename = async function(oldDir, oldName, newDir, newName) {
    const from = mute ? "" : childPath(oldDir, oldName);
    const to = mute ? "" : childPath(newDir, newName);
    const result = await rename(oldDir, oldName, newDir, newName);
    if (!mute && result === 0 && from && to && from !== to) post({ type: "rename", from: from, to: to });
    return result;
  };
}

function ensureDir(path) {
  const parts = String(path || "").split("/").filter(Boolean);
  let parent = 0;
  let built = "";
  for (let i = 0; i < parts.length; i += 1) {
    built += "/" + parts[i];
    const info = fs.SearchPath(built);
    if (info.id === -1) parent = fs.CreateDirectory(parts[i], parent);
    else parent = info.id;
  }
  return parent;
}

async function writeFile(path, text) {
  const bytes = new TextEncoder().encode(String(text ?? ""));
  if (bytes.length > TEXT_LIMIT) return;
  const info = fs.SearchPath(path);
  if (info.id !== -1) {
    if (fs.IsDirectory(info.id)) return;
    const inode = fs.GetInode(info.id);
    inode.size = bytes.length;
    inode.mtime = Math.round(Date.now() / 1000);
    if (inode.qid) inode.qid.version = (inode.qid.version || 0) + 1;
    await fs.set_data(info.id, bytes);
    return;
  }
  const slash = path.lastIndexOf("/");
  const parentPath = slash > 0 ? path.slice(0, slash) : "/";
  const name = path.slice(slash + 1);
  const parent = parentPath === "/" ? 0 : ensureDir(parentPath);
  await fs.CreateBinaryFile(name, parent, bytes);
}

async function seed(message) {
  const dirs = (message.dirs || []).slice().sort((a, b) => a.length - b.length);
  const files = message.files || [];
  await withMute(() => {
    dirs.forEach(dir => ensureDir(dir));
    return Promise.all(files.map(file => writeFile(file.path, file.text)));
  });
}

function applyRun() {
  if (!emulator || !online) return;
  if (shouldRun) emulator.run();
  else emulator.stop();
}

function start(message) {
  if (booting || emulator) return;
  booting = true;
  post({ type: "status", stage: "loading", text: "Loading Linux on this iPhone…" });
  try {
    emulator = new V86({
      wasm_path: asset("vendor/v86/v86.wasm"),
      memory_size: MEMORY,
      vga_memory_size: 2 * 1024 * 1024,
      bios: { url: asset("vendor/v86/seabios.bin") },
      vga_bios: { url: asset("vendor/v86/vgabios.bin") },
      bzimage: { url: asset("vendor/linux/vmlinuz") },
      initrd: { url: asset("vendor/linux/initrd.gz") },
      cmdline: "console=ttyS0,115200 tsc=reliable mitigations=off random.trust_cpu=on quiet loglevel=0",
      filesystem: {},
      autostart: false,
      disable_keyboard: true,
      disable_mouse: true,
      disable_speaker: true,
      fastboot: true
    });
  } catch (error) {
    post({ type: "error", message: "The Linux engine didn't start." });
    return;
  }
  emulator.add_listener("download-progress", event => {
    post({
      type: "progress",
      loaded: event.loaded || 0,
      total: event.total || 0,
      name: event.file_name || ""
    });
  });
  emulator.add_listener("download-error", () => {
    post({ type: "error", message: "A Linux file didn't load. Connect once so it can be saved on this iPhone." });
  });
  emulator.add_listener("serial0-output-byte", onByte);
  emulator.add_listener("emulator-loaded", () => {
    fs = emulator.fs9p;
    if (!fs) {
      post({ type: "error", message: "Linux has no shared folder." });
      return;
    }
    installHooks();
    seed(message).then(() => {
      online = true;
      post({ type: "status", stage: "booting", text: "Booting Alpine…" });
      applyRun();
      drain();
    }).catch(() => {
      post({ type: "error", message: "Linux couldn't read the shared files." });
    });
  });
}

function handle(message) {
  if (!message || !message.type) return;
  if (message.type === "boot") {
    shouldRun = true;
    start(message);
    return;
  }
  if (message.type === "pause") {
    shouldRun = false;
    applyRun();
    return;
  }
  if (message.type === "resume") {
    shouldRun = true;
    applyRun();
    return;
  }
  if (!online || !fs) {
    inbox.push(message);
    return;
  }
  if (message.type === "input" && typeof message.text === "string" && message.text) {
    emulator.serial_send_bytes(0, new TextEncoder().encode(message.text));
    return;
  }
  const run = () => {
    if (message.type === "put") return writeFile(message.path, message.text);
    if (message.type === "mkdir") {
      ensureDir(message.path);
      return null;
    }
    if (message.type === "remove") {
      fs.DeleteNode(message.path);
      return null;
    }
    if (message.type === "rename") return relocate(message.from, message.to);
    return null;
  };
  Promise.resolve(withMute(run)).catch(() => {});
}

function relocate(from, to) {
  const src = fs.SearchPath(from);
  if (!src || src.id === -1) return null;
  const slash = to.lastIndexOf("/");
  const parentPath = slash > 0 ? to.slice(0, slash) : "/";
  const name = to.slice(slash + 1);
  const parent = parentPath === "/" ? 0 : ensureDir(parentPath);
  return fs.Rename(src.parentid, from.slice(from.lastIndexOf("/") + 1), parent, name);
}

function drain() {
  const waiting = inbox.splice(0, inbox.length);
  waiting.forEach(handle);
}

self.onmessage = event => {
  try { handle(event.data); } catch (error) {
    post({ type: "error", message: "Linux stopped unexpectedly." });
  }
};
