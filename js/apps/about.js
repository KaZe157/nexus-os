(() => {
  window.NexusApps = window.NexusApps || {};
  window.NexusApps.about = {
    title: "About NEXUS OS",
    launch(win, content) {
      const heading = document.createElement("h2");
      heading.textContent = "NEXUS OS";
      const lead = document.createElement("p");
      lead.textContent = "An experimental desktop environment designed around the capabilities and restrictions of iPhone.";
      const body = document.createElement("p");
      body.className = "muted";
      body.textContent = "0.1 desktop shell and offline assets. 0.2 files, notes, wallpaper, and window layout saved on this device. 0.3 Alpine Linux in Terminal, sharing those files. 0.4 Browser: tabs, bookmarks, and history on this device. Pages that allow it open here; others can open in Safari. A native iOS wrapper can later replace that frame with a real web view.";
      const foot = document.createElement("p");
      foot.className = "muted";
      foot.textContent = "Files live in this browser, not in the iOS Files app. This project does not replace iOS and does not jailbreak the device.";
      content.append(heading, lead, body, foot);
    }
  };
})();