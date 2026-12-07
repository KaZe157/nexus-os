(() => {
  window.NexusApps = window.NexusApps || {};
  const KEYS = ["7", "8", "9", "÷", "4", "5", "6", "×", "1", "2", "3", "−", "0", ".", "C", "+", "="];
  window.NexusApps.calculator = {
    title: "Calculator",
    launch(win, content) {
      const calc = document.createElement("div");
      calc.className = "calc";
      const display = document.createElement("input");
      display.className = "calc-display";
      display.value = "0";
      display.readOnly = true;
      display.setAttribute("aria-label", "Calculator display");
      const grid = document.createElement("div");
      grid.className = "calc-grid";
      for (const key of KEYS) {
        const keyBtn = document.createElement("button");
        keyBtn.type = "button";
        keyBtn.dataset.calc = key;
        keyBtn.textContent = key;
        grid.append(keyBtn);
      }
      calc.append(display, grid);
      content.append(calc);
      let expression = "";
      grid.addEventListener("click", event => {
        const keyBtn = event.target.closest("[data-calc]");
        if (!keyBtn) return;
        const key = keyBtn.dataset.calc;
        if (key === "C") expression = "";
        else if (key === "=") {
          try {
            const safe = expression.replace(/÷/g, "/").replace(/×/g, "*").replace(/−/g, "-");
            if (!/^[0-9+*/().\s-]+$/.test(safe)) throw new Error("invalid");
            const value = Function('"use strict"; return (' + safe + ")")();
            expression = Number.isFinite(value) ? String(value) : "";
          } catch (error) {
            expression = "Error";
          }
        } else if (expression === "Error") expression = key;
        else expression += key;
        display.value = expression || "0";
      });
    }
  };
})();
