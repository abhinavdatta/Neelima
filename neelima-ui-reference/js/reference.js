/* Interactive controls for the standalone Neelima design reference. */
(() => {
  const root = document.body;
  const themeSelect = document.getElementById("themeSelect");
  const modeSelect = document.getElementById("modeSelect");
  const settingsOverlay = document.getElementById("settingsOverlay");
  const openSettings = document.getElementById("openSettings");
  const settingsToggle = document.getElementById("settingsToggle");
  const closeSettings = document.getElementById("closeSettings");
  const doneSettings = document.getElementById("doneSettings");
  const contentArea = document.getElementById("contentArea");
  const taskManagerPage = document.getElementById("taskManagerPage");
  const context = document.getElementById("viewContext");

  function setTheme(value) {
    root.dataset.style = value;
    themeSelect.value = value;
    document.querySelectorAll("[data-pick]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.pick === value);
    });
  }
  function setMode(value) {
    root.dataset.theme = value;
    modeSelect.value = value;
  }
  themeSelect.addEventListener("change", () => setTheme(themeSelect.value));
  modeSelect.addEventListener("change", () => setMode(modeSelect.value));
  document.querySelectorAll("[data-pick]").forEach((button) => {
    button.addEventListener("click", () => setTheme(button.dataset.pick));
  });

  function showSettings(show) {
    settingsOverlay.classList.toggle("hidden", !show);
  }
  [openSettings, settingsToggle].forEach((button) => button.addEventListener("click", () => showSettings(true)));
  [closeSettings, doneSettings].forEach((button) => button.addEventListener("click", () => showSettings(false)));
  settingsOverlay.addEventListener("click", (event) => {
    if (event.target === settingsOverlay) showSettings(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") showSettings(false);
  });

  document.querySelectorAll(".side-item[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".side-item[data-view]").forEach((item) => item.classList.toggle("active", item === button));
      const isMonitor = button.dataset.view === "task-manager";
      contentArea.classList.toggle("hidden", isMonitor);
      taskManagerPage.classList.toggle("hidden", !isMonitor);
      context.textContent = isMonitor ? "Task Manager" : "workspace · private workspace";
    });
  });
})();
