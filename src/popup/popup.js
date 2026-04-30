"use strict";

const api = globalThis.chrome;
const controls = {
  totalTabs: document.querySelector("#totalTabs"),
  duplicateTabs: document.querySelector("#duplicateTabs"),
  domainCount: document.querySelector("#domainCount"),
  audioSummary: document.querySelector("#audioSummary"),
  audioStatus: document.querySelector("#audioStatus"),
  audioVolume: document.querySelector("#audioVolume"),
  audioVolumeValue: document.querySelector("#audioVolumeValue"),
  audioBass: document.querySelector("#audioBass"),
  audioBassValue: document.querySelector("#audioBassValue"),
  applyAudio: document.querySelector("#applyAudio"),
  resetAudio: document.querySelector("#resetAudio"),
  audibleTabs: document.querySelector("#audibleTabs"),
  duplicateSummary: document.querySelector("#duplicateSummary"),
  searchSummary: document.querySelector("#searchSummary"),
  darkSummary: document.querySelector("#darkSummary"),
  darkToggleLabel: document.querySelector("#darkToggleLabel"),
  focusSummary: document.querySelector("#focusSummary"),
  autoStatus: document.querySelector("#autoStatus"),
  sortMode: document.querySelector("#sortMode"),
  openOptions: document.querySelector("#openOptions"),
  openCleanSearch: document.querySelector("#openCleanSearch"),
  toggleDarkMode: document.querySelector("#toggleDarkMode"),
  startNuclear25: document.querySelector("#startNuclear25"),
  organizeWindow: document.querySelector("#organizeWindow"),
  organizeAll: document.querySelector("#organizeAll"),
  groupDomains: document.querySelector("#groupDomains"),
  mergeWindows: document.querySelector("#mergeWindows"),
  dedupeNow: document.querySelector("#dedupeNow"),
  toast: document.querySelector("#toast")
};

let currentWindowId = null;
let currentTabId = null;
let audioCaptureActive = false;
let audioUpdateTimer = null;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  wireEvents();

  if (!hasExtensionApi()) {
    renderUnavailableState();
    return;
  }

  const activeTab = await getCurrentTab();
  currentWindowId = activeTab?.windowId;
  currentTabId = activeTab?.id;
  await refreshState();
}

function wireEvents() {
  controls.openOptions.addEventListener("click", () => {
    if (hasExtensionApi()) {
      api.runtime.openOptionsPage();
    }
  });

  controls.openCleanSearch.addEventListener("click", () => {
    if (hasExtensionApi()) {
      api.tabs.create({ url: api.runtime.getURL("src/newtab/newtab.html") });
    }
  });

  controls.applyAudio.addEventListener("click", () => {
    runAction("Applied audio boost.", () => updateActiveAudioProfile());
  });

  controls.resetAudio.addEventListener("click", () => {
    runAction("Reset audio boost.", () =>
      sendMessage({
        type: "reset-audio-profile",
        tabId: currentTabId
      })
    );
  });

  for (const control of [controls.audioVolume, controls.audioBass]) {
    control.addEventListener("input", () => {
      renderAudioInputLabels();
      if (!audioCaptureActive) return;

      clearTimeout(audioUpdateTimer);
      audioUpdateTimer = setTimeout(() => {
        updateActiveAudioProfile().then(refreshState).catch(showError);
      }, 250);
    });
  }

  controls.toggleDarkMode.addEventListener("click", () => {
    runAction("Updated dark mode.", () =>
      sendMessage({
        type: "toggle-dark-mode",
        enabled: controls.toggleDarkMode.dataset.enabled !== "true"
      })
    );
  });

  controls.startNuclear25.addEventListener("click", () => {
    runAction("Nuclear Option started.", () =>
      sendMessage({
        type: "start-nuclear",
        minutes: 25
      })
    );
  });

  controls.organizeWindow.addEventListener("click", () => {
    runAction("Organized this window.", () =>
      sendMessage({
        type: "organize",
        scope: "current-window",
        windowId: currentWindowId,
        sortMode: controls.sortMode.value
      })
    );
  });

  controls.organizeAll.addEventListener("click", () => {
    runAction("Organized all windows.", () =>
      sendMessage({
        type: "organize",
        scope: "all-windows",
        sortMode: controls.sortMode.value
      })
    );
  });

  controls.groupDomains.addEventListener("click", () => {
    runAction("Grouped matching domains.", () =>
      sendMessage({
        type: "organize",
        scope: "current-window",
        windowId: currentWindowId,
        sortMode: "domain",
        groupByDomain: true
      })
    );
  });

  controls.mergeWindows.addEventListener("click", () => {
    runAction("Merged all windows.", () =>
      sendMessage({
        type: "merge-windows",
        windowId: currentWindowId
      })
    );
  });

  controls.dedupeNow.addEventListener("click", () => {
    runAction("Closed duplicate tabs.", () =>
      sendMessage({
        type: "dedupe-now",
        scope: "current-window",
        windowId: currentWindowId
      })
    );
  });

  controls.sortMode.addEventListener("change", () => {
    if (!hasExtensionApi()) return;

    sendMessage({
      type: "update-settings",
      settings: { defaultSortMode: controls.sortMode.value }
    }).catch(showError);
  });
}

async function refreshState() {
  const response = await sendMessage({ type: "get-state", windowId: currentWindowId });
  renderState(response.state);
}

function renderState(state) {
  const currentStats = state.stats.current;
  currentTabId = state.audio.activeTab?.id || currentTabId;
  controls.totalTabs.textContent = String(currentStats.totalTabs);
  controls.duplicateTabs.textContent = String(currentStats.duplicateTabs);
  controls.domainCount.textContent = String(currentStats.domains);
  controls.sortMode.value = state.settings.defaultSortMode;

  controls.autoStatus.textContent = state.settings.autoDeduplicate ? "Auto on" : "Auto off";
  controls.autoStatus.classList.toggle("is-off", !state.settings.autoDeduplicate);
  controls.searchSummary.textContent = state.settings.forceGoogleWebSearch
    ? "Google searches open clean Web results."
    : "Google search guard is off.";
  controls.darkSummary.textContent = state.settings.darkModeEnabled
    ? `On at ${state.settings.darkModeBrightness}% brightness.`
    : "Off. Customize brightness in Options.";
  controls.toggleDarkMode.dataset.enabled = String(Boolean(state.settings.darkModeEnabled));
  controls.darkToggleLabel.textContent = state.settings.darkModeEnabled ? "Off" : "On";
  controls.focusSummary.textContent = getFocusSummary(state.focus);
  renderAudioState(state.audio);

  if (currentStats.duplicateTabs > 0) {
    controls.duplicateSummary.textContent = `${currentStats.duplicateTabs} duplicate tab${pluralize(
      currentStats.duplicateTabs
    )} in ${currentStats.duplicateGroups} group${pluralize(currentStats.duplicateGroups)}.`;
  } else {
    controls.duplicateSummary.textContent = "No duplicates in this window.";
  }
}

function renderAudioState(audio) {
  const profile = audio.activeProfile || { enabled: false, volume: 100, bass: 0 };
  audioCaptureActive = Boolean(audio.activeCaptured);
  controls.audioVolume.value = profile.volume;
  controls.audioBass.value = profile.bass;
  renderAudioInputLabels();

  controls.audioSummary.textContent = audio.activeTab
    ? truncateText(audio.activeTab.title || "Active tab", 42)
    : "No active web tab.";
  controls.audioStatus.textContent = audioCaptureActive ? "Boosted" : profile.enabled ? "Apply" : "Normal";
  controls.audioStatus.classList.toggle("is-off", !audioCaptureActive);
  renderAudibleTabs(audio.audibleTabs || []);
}

function renderAudioInputLabels() {
  controls.audioVolumeValue.textContent = `${controls.audioVolume.value}%`;
  controls.audioBassValue.textContent = `${controls.audioBass.value} dB`;
}

function renderAudibleTabs(tabs) {
  controls.audibleTabs.textContent = "";
  const safeTabs = Array.isArray(tabs) ? tabs.filter((tab) => tab && Number.isInteger(tab.id)) : [];

  if (safeTabs.length === 0) {
    const emptyText = document.createElement("p");
    emptyText.className = "muted";
    emptyText.textContent = "No tabs are playing audio.";
    controls.audibleTabs.append(emptyText);
    return;
  }

  for (const tab of safeTabs) {
    const button = document.createElement("button");
    button.className = "audible-tab-button";
    button.type = "button";
    button.textContent = truncateText(tab.title || tab.domain || "Audio tab", 48);
    button.addEventListener("click", () => {
      runAction("Focused audio tab.", () =>
        sendMessage({
          type: "activate-tab",
          tabId: tab.id
        })
      );
    });
    controls.audibleTabs.append(button);
  }
}

function updateActiveAudioProfile() {
  const volume = Number(controls.audioVolume.value);
  const bass = Number(controls.audioBass.value);

  return sendMessage({
    type: "set-audio-profile",
    tabId: currentTabId,
    profile: {
      enabled: volume !== 100 || bass !== 0,
      volume,
      bass
    }
  });
}

async function runAction(successMessage, action) {
  setBusy(true);
  controls.toast.textContent = "";

  try {
    const response = await action();
    await refreshState();

    const result = response.result;
    if (result?.closed !== undefined) {
      controls.toast.textContent = `${successMessage} Closed ${result.closed}.`;
    } else if (result?.movedTabs !== undefined) {
      controls.toast.textContent = `${successMessage} Moved ${result.movedTabs} tab${pluralize(
        result.movedTabs
      )}.`;
    } else if (result?.grouped !== undefined) {
      controls.toast.textContent = `${successMessage} Moved ${result.moved}, grouped ${result.grouped}.`;
    } else {
      controls.toast.textContent = successMessage;
    }
  } catch (error) {
    showError(error);
  } finally {
    setBusy(false);
  }
}

function setBusy(isBusy) {
  for (const button of document.querySelectorAll("button")) {
    button.disabled = isBusy;
  }
  controls.sortMode.disabled = isBusy;
}

async function getCurrentTab() {
  const [activeTab] = await api.tabs.query({ active: true, currentWindow: true });
  return activeTab || null;
}

function sendMessage(message) {
  return api.runtime.sendMessage(message).then((response) => {
    if (!response?.ok) {
      throw new Error(response?.error || "The extension did not return a valid response.");
    }

    return response;
  });
}

function showError(error) {
  controls.toast.textContent = error.message || "Something went wrong.";
}

function renderUnavailableState() {
  controls.totalTabs.textContent = "0";
  controls.duplicateTabs.textContent = "0";
  controls.domainCount.textContent = "0";
  controls.audioSummary.textContent = "Load as an unpacked extension to control audio.";
  controls.audioStatus.textContent = "Preview";
  controls.audioVolume.value = "100";
  controls.audioBass.value = "0";
  renderAudioInputLabels();
  controls.autoStatus.textContent = "Preview";
  controls.searchSummary.textContent = "Clean search opens after loading the extension.";
  controls.darkSummary.textContent = "Dark mode activates after loading the extension.";
  controls.focusSummary.textContent = "Focus blocking activates after loading the extension.";
  controls.duplicateSummary.textContent = "Load as an unpacked extension to use Chrome tab controls.";
  controls.toast.textContent = "Extension APIs unavailable in this preview.";
}

function hasExtensionApi() {
  return Boolean(api?.runtime?.sendMessage && api?.tabs?.query);
}

function pluralize(value) {
  return value === 1 ? "" : "s";
}

function truncateText(value, maxLength) {
  const text = String(value || "");
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}...` : text;
}

function getFocusSummary(focus) {
  if (!focus?.active) {
    return "Off. Configure blocked sites in Options.";
  }

  if (focus.nuclearActive) {
    const until = new Date(focus.nuclearModeUntil).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit"
    });
    return `Nuclear active until ${until}.`;
  }

  if (focus.alwaysBlock) {
    return `${focus.blockedSiteCount} sites blocked now.`;
  }

  const usedMinutes = Math.floor(focus.usedSeconds / 60);
  const limitMinutes = Math.floor(focus.dailyLimitSeconds / 60);
  if (limitMinutes > 0) {
    return `${focus.blockedSiteCount} sites. ${usedMinutes} min tracked, ${limitMinutes} min/site.`;
  }

  return `${focus.blockedSiteCount} blocked sites configured.`;
}
