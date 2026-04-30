"use strict";

const DEFAULT_SEARCH_SETTINGS = {
  forceGoogleWebSearch: true,
  hideGoogleAiBlocks: true
};

const AI_LABEL_PATTERNS = [/^AI Overview$/i, /^AI Mode$/i, /^Ask Google$/i, /^Search Labs$/i];
let observer = null;
let sweepTimer = null;

init();

async function init() {
  const settings = await getSearchSettings();
  applySearchSettings(settings);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes.settings) return;

    applySearchSettings({
      ...DEFAULT_SEARCH_SETTINGS,
      ...(changes.settings.newValue || {})
    });
  });
}

async function getSearchSettings() {
  const data = await chrome.storage.local.get({ settings: DEFAULT_SEARCH_SETTINGS });
  return { ...DEFAULT_SEARCH_SETTINGS, ...(data.settings || {}) };
}

function applySearchSettings(settings) {
  redirectToCleanGoogleSearch(settings);
  document.documentElement.classList.toggle("browser-guard-hide-ai", Boolean(settings.hideGoogleAiBlocks));

  if (settings.hideGoogleAiBlocks) {
    startObserver();
    sweepAiElements();
  } else {
    stopObserver();
    for (const node of document.querySelectorAll(".browser-guard-hidden-ai")) {
      node.classList.remove("browser-guard-hidden-ai");
    }
  }
}

function redirectToCleanGoogleSearch(settings) {
  if (!settings.forceGoogleWebSearch) return;

  const cleanUrl = getCleanGoogleSearchUrl(window.location.href);
  if (cleanUrl) {
    window.location.replace(cleanUrl);
  }
}

function getCleanGoogleSearchUrl(url) {
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.hostname !== "www.google.com" || parsedUrl.pathname !== "/search") {
      return null;
    }

    const currentMode = parsedUrl.searchParams.get("udm");
    if (!parsedUrl.searchParams.has("q") || currentMode === "14") {
      return null;
    }

    if (parsedUrl.searchParams.has("tbm") || (currentMode && currentMode !== "50")) {
      return null;
    }

    parsedUrl.searchParams.set("udm", "14");
    parsedUrl.searchParams.delete("aep");
    return parsedUrl.toString();
  } catch {
    return null;
  }
}

function startObserver() {
  if (observer || !document.body) return;

  observer = new MutationObserver(() => {
    clearTimeout(sweepTimer);
    sweepTimer = setTimeout(sweepAiElements, 120);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function stopObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }

  clearTimeout(sweepTimer);
  sweepTimer = null;
}

function sweepAiElements() {
  const candidates = document.querySelectorAll("a, button, [role='button'], h1, h2, h3, span, div[aria-label]");

  for (const node of candidates) {
    if (node.closest("form, input, textarea, [contenteditable='true']")) continue;

    const label = getNodeLabel(node);
    if (!AI_LABEL_PATTERNS.some((pattern) => pattern.test(label))) continue;

    const target = findSafeHideTarget(node);
    if (target) {
      target.classList.add("browser-guard-hidden-ai");
    }
  }
}

function getNodeLabel(node) {
  return (node.getAttribute("aria-label") || node.textContent || "").replace(/\s+/g, " ").trim();
}

function findSafeHideTarget(node) {
  const interactive = node.closest("a, button, [role='button']");
  if (interactive && interactive !== document.body) {
    return interactive;
  }

  const block = node.closest("div[data-hveid], div[jscontroller], g-section-with-header");
  if (block && block !== document.body) {
    return block;
  }

  return node;
}
