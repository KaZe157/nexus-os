(() => {
  window.NexusApps = window.NexusApps || {};
  window.NexusApps.terminal = {
    title: "Terminal — prototype",
    launch(win, content) {
      content.innerHTML = '<div class="terminal-box"><div>NEXUS OS [browser shell]</div><div>Copyright (c) NEXUS Project</div><br><div>$ help</div><div>Available demo commands: help, about, clear</div><br><div class="warning">Notice: this is not a Linux terminal yet.</div><div class="warning">Linux guest integration is a separate development milestone.</div><div class="terminal-output"></div><form class="terminal-form"><span>$ </span><input class="terminal-input" aria-label="Terminal command" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></form></div>';
      const form = content.querySelector(".terminal-form");
      const input = content.querySelector(".terminal-input");
      const output = content.querySelector(".terminal-output");
      form.addEventListener("submit", event => {
        event.preventDefault();
        const cmd = input.value.trim();
        const line = document.createElement("div");
        line.textContent = "$ " + cmd;
        output.append(line);
        const result = document.createElement("div");
        if (cmd === "help") result.textContent = "help · about · clear";
        else if (cmd === "about") result.textContent = "NEXUS browser shell. Linux is not connected yet.";
        else if (cmd === "clear") {
          output.textContent = "";
          input.value = "";
          return;
        } else if (cmd) result.textContent = "Command not found in demo shell.";
        if (result.textContent) output.append(result);
        input.value = "";
      });
    }
  };
})();
