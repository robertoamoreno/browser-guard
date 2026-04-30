"use strict";

const api = globalThis.chrome;
const fields = {
  autoDeduplicate: document.querySelector("#autoDeduplicate"),
  focusExisting: document.querySelector("#focusExisting"),
  protectPinned: document.querySelector("#protectPinned"),
  forceGoogleWebSearch: document.querySelector("#forceGoogleWebSearch"),
  hideGoogleAiBlocks: document.querySelector("#hideGoogleAiBlocks"),
  darkModeEnabled: document.querySelector("#darkModeEnabled"),
  darkModeBrightness: document.querySelector("#darkModeBrightness"),
  darkModeBrightnessValue: document.querySelector("#darkModeBrightnessValue"),
  darkModeContrast: document.querySelector("#darkModeContrast"),
  darkModeContrastValue: document.querySelector("#darkModeContrastValue"),
  darkModeSepia: document.querySelector("#darkModeSepia"),
  darkModeSepiaValue: document.querySelector("#darkModeSepiaValue"),
  darkModeExcludedSites: document.querySelector("#darkModeExcludedSites"),
  focusEnabled: document.querySelector("#focusEnabled"),
  focusAlwaysBlock: document.querySelector("#focusAlwaysBlock"),
  focusStrictMode: document.querySelector("#focusStrictMode"),
  focusScheduleEnabled: document.querySelector("#focusScheduleEnabled"),
  focusScheduleStart: document.querySelector("#focusScheduleStart"),
  focusScheduleEnd: document.querySelector("#focusScheduleEnd"),
  focusDailyLimitMinutes: document.querySelector("#focusDailyLimitMinutes"),
  blockedSites: document.querySelector("#blockedSites"),
  nuclearMinutes: document.querySelector("#nuclearMinutes"),
  nuclearStatus: document.querySelector("#nuclearStatus"),
  startNuclear: document.querySelector("#startNuclear"),
  duplicateMatch: document.querySelector("#duplicateMatch"),
  duplicateScope: document.querySelector("#duplicateScope"),
  defaultSortMode: document.querySelector("#defaultSortMode"),
  resetOptions: document.querySelector("#resetOptions"),
  status: document.querySelector("#status")
};

document.addEventListener("DOMContentLoaded", init);
let latestFocusState = null;

async function init() {
  if (!hasExtensionApi()) {
    fields.status.textContent = "Load as an unpacked extension to edit options.";
    setDisabled(true);
    return;
  }

  wireEvents();
  await loadSettings();
}

function wireEvents() {
  for (const fieldName of Object.keys(fields)) {
    if (
      [
        "resetOptions",
        "status",
        "darkModeBrightnessValue",
        "darkModeContrastValue",
        "darkModeSepiaValue",
        "nuclearStatus",
        "nuclearMinutes",
        "startNuclear"
      ].includes(fieldName)
    ) {
      continue;
    }

    fields[fieldName].addEventListener("change", saveFromForm);
  }

  for (const checkbox of document.querySelectorAll("[name='focusWorkDay']")) {
    checkbox.addEventListener("change", saveFromForm);
  }

  for (const fieldName of ["darkModeBrightness", "darkModeContrast", "darkModeSepia"]) {
    fields[fieldName].addEventListener("input", updateRangeLabels);
  }

  fields.startNuclear.addEventListener("click", async () => {
    try {
      const response = await sendMessage({
        type: "start-nuclear",
        minutes: fields.nuclearMinutes.value
      });
      applySettings(response.settings);
      await loadSettings();
      showStatus("Nuclear Option started.");
    } catch (error) {
      showStatus(error.message || "Unable to start Nuclear Option.");
    }
  });

  fields.resetOptions.addEventListener("click", async () => {
    try {
      const response = await sendMessage({ type: "reset-settings" });
      applySettings(response.settings);
      await loadSettings();
      showStatus("Options reset.");
    } catch (error) {
      showStatus(error.message || "Unable to reset options.");
    }
  });

  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        showStatus("Copied.");
      } catch {
        showStatus(button.dataset.copy);
      }
    });
  }
}

async function loadSettings() {
  const response = await sendMessage({ type: "get-state" });
  latestFocusState = response.state.focus;
  applySettings(response.state.settings);
  renderFocusState();
}

async function saveFromForm() {
  const settings = {
    autoDeduplicate: fields.autoDeduplicate.checked,
    focusExisting: fields.focusExisting.checked,
    protectPinned: fields.protectPinned.checked,
    forceGoogleWebSearch: fields.forceGoogleWebSearch.checked,
    hideGoogleAiBlocks: fields.hideGoogleAiBlocks.checked,
    darkModeEnabled: fields.darkModeEnabled.checked,
    darkModeBrightness: Number(fields.darkModeBrightness.value),
    darkModeContrast: Number(fields.darkModeContrast.value),
    darkModeSepia: Number(fields.darkModeSepia.value),
    darkModeExcludedSites: parseSiteList(fields.darkModeExcludedSites.value),
    focusEnabled: fields.focusEnabled.checked,
    focusAlwaysBlock: fields.focusAlwaysBlock.checked,
    focusStrictMode: fields.focusStrictMode.checked,
    focusScheduleEnabled: fields.focusScheduleEnabled.checked,
    focusScheduleStart: fields.focusScheduleStart.value,
    focusScheduleEnd: fields.focusScheduleEnd.value,
    focusWorkDays: getSelectedWorkDays(),
    focusDailyLimitMinutes: Number(fields.focusDailyLimitMinutes.value),
    blockedSites: parseSiteList(fields.blockedSites.value),
    duplicateMatch: fields.duplicateMatch.value,
    duplicateScope: fields.duplicateScope.value,
    defaultSortMode: fields.defaultSortMode.value
  };

  try {
    const response = await sendMessage({ type: "update-settings", settings });
    applySettings(response.settings);
    await loadSettings();
    showStatus("Options saved.");
  } catch (error) {
    showStatus(error.message || "Unable to save options.");
  }
}

function applySettings(settings) {
  fields.autoDeduplicate.checked = Boolean(settings.autoDeduplicate);
  fields.focusExisting.checked = Boolean(settings.focusExisting);
  fields.protectPinned.checked = Boolean(settings.protectPinned);
  fields.forceGoogleWebSearch.checked = Boolean(settings.forceGoogleWebSearch);
  fields.hideGoogleAiBlocks.checked = Boolean(settings.hideGoogleAiBlocks);
  fields.darkModeEnabled.checked = Boolean(settings.darkModeEnabled);
  fields.darkModeBrightness.value = settings.darkModeBrightness;
  fields.darkModeContrast.value = settings.darkModeContrast;
  fields.darkModeSepia.value = settings.darkModeSepia;
  fields.darkModeExcludedSites.value = formatSiteList(settings.darkModeExcludedSites);
  fields.focusEnabled.checked = Boolean(settings.focusEnabled);
  fields.focusAlwaysBlock.checked = Boolean(settings.focusAlwaysBlock);
  fields.focusStrictMode.checked = Boolean(settings.focusStrictMode);
  fields.focusScheduleEnabled.checked = Boolean(settings.focusScheduleEnabled);
  fields.focusScheduleStart.value = settings.focusScheduleStart;
  fields.focusScheduleEnd.value = settings.focusScheduleEnd;
  fields.focusDailyLimitMinutes.value = settings.focusDailyLimitMinutes;
  fields.blockedSites.value = formatSiteList(settings.blockedSites);
  setSelectedWorkDays(settings.focusWorkDays);
  fields.duplicateMatch.value = settings.duplicateMatch;
  fields.duplicateScope.value = settings.duplicateScope;
  fields.defaultSortMode.value = settings.defaultSortMode;
  updateRangeLabels();
}

function setDisabled(isDisabled) {
  for (const fieldName of Object.keys(fields)) {
    if (fieldName === "status") continue;
    fields[fieldName].disabled = isDisabled;
  }
}

function updateRangeLabels() {
  fields.darkModeBrightnessValue.textContent = `${fields.darkModeBrightness.value}%`;
  fields.darkModeContrastValue.textContent = `${fields.darkModeContrast.value}%`;
  fields.darkModeSepiaValue.textContent = `${fields.darkModeSepia.value}%`;
}

function renderFocusState() {
  if (!latestFocusState) return;

  if (latestFocusState.nuclearActive) {
    const until = new Date(latestFocusState.nuclearModeUntil).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit"
    });
    fields.nuclearStatus.textContent = `Nuclear Option is active until ${until}. Strict blocking stays locked until then.`;
    return;
  }

  const usedMinutes = Math.floor(latestFocusState.usedSeconds / 60);
  fields.nuclearStatus.textContent = `Today: ${usedMinutes} min used across blocked sites. Start strict blocking for a fixed timer.`;
}

function parseSiteList(value) {
  return String(value || "")
    .split(/[\n,]+/)
    .map((site) => site.trim())
    .filter(Boolean);
}

function formatSiteList(sites) {
  return Array.isArray(sites) ? sites.join("\n") : "";
}

function getSelectedWorkDays() {
  return [...document.querySelectorAll("[name='focusWorkDay']:checked")].map((checkbox) =>
    Number(checkbox.value)
  );
}

function setSelectedWorkDays(workDays = []) {
  const selectedDays = new Set(workDays.map(Number));
  for (const checkbox of document.querySelectorAll("[name='focusWorkDay']")) {
    checkbox.checked = selectedDays.has(Number(checkbox.value));
  }
}

function showStatus(message) {
  fields.status.textContent = message;
  clearTimeout(showStatus.timer);
  showStatus.timer = setTimeout(() => {
    fields.status.textContent = "";
  }, 1800);
}

function sendMessage(message) {
  return api.runtime.sendMessage(message).then((response) => {
    if (!response?.ok) {
      throw new Error(response?.error || "The extension did not return a valid response.");
    }

    return response;
  });
}

function hasExtensionApi() {
  return Boolean(api?.runtime?.sendMessage);
}
