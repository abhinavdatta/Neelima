(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const $$ = (s, r=document) => [...r.querySelectorAll(s)];
  const backdrop = $("#settingsBackdrop");
  const openSettings = () => { backdrop.hidden = false; $("#closeSettings").focus(); };
  const closeSettings = () => { backdrop.hidden = true; $("#openSettings").focus(); };
  $("#openSettings").addEventListener("click", openSettings);
  $("#closeSettings").addEventListener("click", closeSettings);
  $("#cancelSettings").addEventListener("click", closeSettings);
  $("#saveSettings").addEventListener("click", () => {
    closeSettings();
    const toast = document.createElement("div");
    toast.className = "toast-info"; toast.textContent = "Design preview only — settings are not connected.";
    $("#toastArea").append(toast); setTimeout(() => toast.remove(), 2200);
  });
  backdrop.addEventListener("click", e => { if (e.target === backdrop) closeSettings(); });
  function activateTab(name) {
    $$(".settings-nav [data-tab]").forEach(tab => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    $$(".settings-tab-panel").forEach(panel => {
      const active = panel.id === `tab-${name}`;
      panel.hidden = !active;
      panel.classList.toggle("active", active);
    });
  }
  $$(".settings-nav [data-tab]").forEach(tab => tab.addEventListener("click", () => activateTab(tab.dataset.tab)));
  $$(".theme-option").forEach(option => option.addEventListener("click", () => {
    $$(".theme-option").forEach(item => item.classList.remove("selected"));
    option.classList.add("selected");
  }));
  const panel = $("#railPanel");
  const showRail = (title) => {
    $("#railPanelTitle").textContent = title;
    panel.hidden = false;
  };
  $("#historyToggle").addEventListener("click", () => showRail("Projects and recent tasks"));
  $("#toolsToggle").addEventListener("click", () => showRail("Tools"));
  $("#closeRail").addEventListener("click", () => { panel.hidden = true; });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (!backdrop.hidden) closeSettings();
      else if (!panel.hidden) panel.hidden = true;
    }
  });
  // This is a static visual reference. No filesystem, provider, credential,
  // model-server, browser-session, or Tauri command is executed.
})();