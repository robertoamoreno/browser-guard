"use strict";

if (!globalThis.__browserGuardDarkModeLoaded) {
  globalThis.__browserGuardDarkModeLoaded = true;

const DARK_STYLE_ID = "browser-guard-dark-mode-style";
const DARK_CLASS = "browser-guard-dark-mode";
const DEFAULT_DARK_SETTINGS = {
  darkModeEnabled: false,
  darkModeBrightness: 95,
  darkModeContrast: 100,
  darkModeSepia: 0,
  darkModeExcludedSites: []
};

applyDarkModeFromStorage();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.settings) return;
  applyDarkMode({ ...DEFAULT_DARK_SETTINGS, ...(changes.settings.newValue || {}) });
});

async function applyDarkModeFromStorage() {
  const data = await chrome.storage.local.get({ settings: DEFAULT_DARK_SETTINGS });
  applyDarkMode({ ...DEFAULT_DARK_SETTINGS, ...(data.settings || {}) });
}

function applyDarkMode(settings) {
  const root = document.documentElement;
  if (!root) return;

  const enabled = Boolean(settings.darkModeEnabled) && !isExcludedSite(settings.darkModeExcludedSites);
  root.classList.toggle(DARK_CLASS, enabled);

  if (!enabled) {
    root.style.removeProperty("--browser-guard-dark-brightness");
    root.style.removeProperty("--browser-guard-dark-contrast");
    root.style.removeProperty("--browser-guard-dark-sepia");
    return;
  }

  ensureDarkStyle();
  root.style.setProperty("--browser-guard-dark-brightness", `${clamp(settings.darkModeBrightness, 50, 150) / 100}`);
  root.style.setProperty("--browser-guard-dark-contrast", `${clamp(settings.darkModeContrast, 50, 150) / 100}`);
  root.style.setProperty("--browser-guard-dark-sepia", `${clamp(settings.darkModeSepia, 0, 80) / 100}`);
}

function ensureDarkStyle() {
  if (document.getElementById(DARK_STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = DARK_STYLE_ID;
  style.textContent = `
    html.${DARK_CLASS} {
      background: #111 !important;
      color-scheme: dark !important;
      filter:
        invert(1)
        hue-rotate(180deg)
        brightness(var(--browser-guard-dark-brightness, 0.95))
        contrast(var(--browser-guard-dark-contrast, 1))
        sepia(var(--browser-guard-dark-sepia, 0)) !important;
    }

    html.${DARK_CLASS} img,
    html.${DARK_CLASS} picture,
    html.${DARK_CLASS} video,
    html.${DARK_CLASS} canvas,
    html.${DARK_CLASS} svg,
    html.${DARK_CLASS} iframe,
    html.${DARK_CLASS} [style*="background-image"] {
      filter: invert(1) hue-rotate(180deg) !important;
    }

    html.${DARK_CLASS} ::selection {
      background: #5eead4 !important;
      color: #042f2e !important;
    }
  `;

  const parent = document.head || document.documentElement;
  parent.appendChild(style);
}

function isExcludedSite(excludedSites) {
  const domain = stripWww(window.location.hostname.toLowerCase());
  return normalizeSiteList(excludedSites).some((site) => domain === site || domain.endsWith(`.${site}`));
}

function normalizeSiteList(sites) {
  const siteArray = Array.isArray(sites) ? sites : String(sites || "").split(/[\s,]+/);
  return siteArray.map(normalizeSiteRule).filter(Boolean);
}

function normalizeSiteRule(site) {
  const trimmedSite = String(site || "").trim().toLowerCase();
  if (!trimmedSite) return "";

  try {
    const url = new URL(trimmedSite.includes("://") ? trimmedSite : `https://${trimmedSite}`);
    return stripWww(url.hostname);
  } catch {
    return stripWww(trimmedSite.replace(/^\*\./, "").split("/")[0]);
  }
}

function stripWww(value = "") {
  return value.replace(/^www\./i, "");
}

function clamp(value, min, max) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return min;
  return Math.min(max, Math.max(min, numericValue));
}
}
