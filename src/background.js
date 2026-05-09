"use strict";

const DEFAULT_SETTINGS = {
  autoDeduplicate: true,
  duplicateMatch: "ignore-fragment",
  duplicateScope: "same-window",
  focusExisting: true,
  protectPinned: true,
  defaultSortMode: "domain",
  forceGoogleWebSearch: true,
  hideGoogleAiBlocks: true,
  darkModeEnabled: false,
  darkModeBrightness: 95,
  darkModeContrast: 100,
  darkModeSepia: 0,
  darkModeExcludedSites: ["docs.google.com", "sheets.google.com", "slides.google.com"],
  focusEnabled: false,
  focusAlwaysBlock: false,
  focusStrictMode: false,
  focusScheduleEnabled: true,
  focusScheduleStart: "09:00",
  focusScheduleEnd: "17:00",
  focusWorkDays: [1, 2, 3, 4, 5],
  focusDailyLimitMinutes: 30,
  nuclearModeUntil: 0,
  nuclearRestoreSettings: null,
  blockedSites: [
    "reddit.com",
    "youtube.com",
    "x.com",
    "twitter.com",
    "facebook.com",
    "instagram.com",
    "tiktok.com",
    "netflix.com",
    "twitch.tv"
  ]
};

const TAB_CREATED_AT_KEY = "tabCreatedAt";
const SETTINGS_KEY = "settings";
const FOCUS_USAGE_KEY = "focusUsage";
const FOCUS_BYPASSES_KEY = "focusBypasses";
const AUDIO_PROFILES_KEY = "audioProfiles";
const OFFSCREEN_AUDIO_PATH = "src/audio/offscreen.html";
const BROWSER_GUARD_NEW_TAB_PATH = "/src/newtab/newtab.html";
const FOCUS_ALARM_NAME = "focus-tick";
const FOCUS_TICK_MINUTES = 0.5;
const DEFAULT_AUDIO_PROFILE = {
  enabled: false,
  volume: 100,
  bass: 0
};
const DIRECT_MEDIA_DOWNLOAD_EXTENSIONS = new Set([
  ".mp4",
  ".m4v",
  ".mov",
  ".webm",
  ".ogv",
  ".mp3",
  ".m4a",
  ".aac",
  ".wav",
  ".flac",
  ".ogg",
  ".oga"
]);
const duplicateTimers = new Map();
let activeFocusSession = null;
let creatingOffscreenAudioDocument = null;

chrome.runtime.onInstalled.addListener(() => {
  ensureFocusAlarm();
  seedOpenTabs().catch(console.error);
  syncDarkModeWithOpenTabs().catch(console.error);
});

chrome.runtime.onStartup.addListener(() => {
  ensureFocusAlarm();
  seedOpenTabs().catch(console.error);
  refreshFocusSession().catch(console.error);
  syncDarkModeWithOpenTabs().catch(console.error);
});

chrome.tabs.onCreated.addListener((tab) => {
  rememberTab(tab.id).then(() => scheduleDuplicateCheck(tab.id)).catch(console.error);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) {
    enforceCleanGoogleSearch(tabId, changeInfo.url).catch(console.error);
    enforceFocusForTab(tabId, changeInfo.url).catch(console.error);
    refreshFocusSession().catch(console.error);
  }

  if (changeInfo.url || changeInfo.status === "complete") {
    scheduleDuplicateCheck(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  forgetTab(tabId).catch(console.error);
  forgetAudioProfile(tabId).catch(console.error);
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  replaceRememberedTab(addedTabId, removedTabId).catch(console.error);
});

chrome.tabs.onActivated.addListener(() => {
  refreshFocusSession().catch(console.error);
});

chrome.windows.onFocusChanged.addListener(() => {
  refreshFocusSession().catch(console.error);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FOCUS_ALARM_NAME) {
    refreshFocusSession().catch(console.error);
    resumeUnblockedTabs().catch(console.error);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target === "offscreen-audio") return false;

  handleMessage(message)
    .then((payload) => sendResponse({ ok: true, ...payload }))
    .catch((error) => {
      console.error(error);
      sendResponse({ ok: false, error: error.message || "Unexpected extension error." });
    });

  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case "get-state":
      return { state: await getState(message.windowId) };
    case "dedupe-now":
      return { result: await closeDuplicateTabs(message.scope, message.windowId) };
    case "organize":
      return {
        result: await organizeTabs({
          scope: message.scope,
          windowId: message.windowId,
          sortMode: message.sortMode,
          groupByDomain: Boolean(message.groupByDomain)
        })
      };
    case "merge-windows":
      return { result: await mergeWindows(message.windowId) };
    case "set-audio-profile":
      return { audio: await updateAudioProfile(message.tabId, message.profile) };
    case "reset-audio-profile":
      return { audio: await resetAudioProfile(message.tabId) };
    case "activate-tab":
      return { result: await activateTab(message.tabId) };
    case "toggle-dark-mode":
      return { settings: await updateSettings({ darkModeEnabled: Boolean(message.enabled) }) };
    case "start-nuclear":
      return { settings: await startNuclearMode(message.minutes) };
    case "get-block-page-state":
      return { blockState: await getBlockPageState(message.url, message.site, message.reason) };
    case "request-focus-bypass":
      return { result: await createFocusBypass(message.site, message.returnUrl) };
    case "download-media-url":
      return { result: await downloadMediaUrl(message.media) };
    case "update-settings":
      return { settings: await updateSettings(message.settings) };
    case "reset-settings":
      return { settings: await updateSettings(DEFAULT_SETTINGS) };
    default:
      throw new Error("Unknown Browser Guard message.");
  }
}

function ensureFocusAlarm() {
  chrome.alarms.create(FOCUS_ALARM_NAME, { periodInMinutes: FOCUS_TICK_MINUTES });
}

async function getState(windowId) {
  const [settings, queriedTabs, activeTab] = await Promise.all([
    getSettings(),
    chrome.tabs.query({}),
    getActiveTabForWindow(windowId)
  ]);
  const allTabs = normalizeTabList(queriedTabs);
  const currentWindowTabs = Number.isInteger(windowId)
    ? allTabs.filter((tab) => tab.windowId === windowId)
    : allTabs;

  return {
    settings,
    stats: {
      all: buildStats(allTabs, settings),
      current: buildStats(currentWindowTabs, settings)
    },
    focus: await buildFocusState(settings),
    audio: await buildAudioState(activeTab, allTabs)
  };
}

async function getActiveTabForWindow(windowId) {
  try {
    const query = Number.isInteger(windowId) ? { active: true, windowId } : { active: true, lastFocusedWindow: true };
    const [activeTab] = await chrome.tabs.query(query);
    return activeTab || null;
  } catch {
    return null;
  }
}

async function getSettings() {
  const data = await chrome.storage.local.get({ [SETTINGS_KEY]: DEFAULT_SETTINGS });
  const settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...(data[SETTINGS_KEY] || {}) });

  if (settings.nuclearModeUntil && settings.nuclearModeUntil <= Date.now()) {
    const restoredSettings = normalizeSettings({
      ...settings,
      ...(settings.nuclearRestoreSettings || {}),
      nuclearModeUntil: 0,
      nuclearRestoreSettings: null
    });
    await chrome.storage.local.set({ [SETTINGS_KEY]: restoredSettings });
    return restoredSettings;
  }

  return settings;
}

async function updateSettings(partialSettings = {}) {
  const currentSettings = await getSettings();
  const nextSettings = { ...currentSettings, ...partialSettings };

  if (isNuclearModeActive(currentSettings)) {
    nextSettings.focusEnabled = true;
    nextSettings.focusAlwaysBlock = true;
    nextSettings.focusStrictMode = true;
    nextSettings.nuclearModeUntil = currentSettings.nuclearModeUntil;
    nextSettings.nuclearRestoreSettings = currentSettings.nuclearRestoreSettings;
    nextSettings.blockedSites = currentSettings.blockedSites;
  }

  const savedSettings = await saveSettings(nextSettings);
  if (hasDarkModeSetting(partialSettings)) {
    syncDarkModeWithOpenTabs().catch(console.error);
  }
  refreshFocusSession().catch(console.error);
  resumeUnblockedTabs().catch(console.error);
  return savedSettings;
}

async function saveSettings(settings) {
  const nextSettings = normalizeSettings({ ...DEFAULT_SETTINGS, ...settings });
  await chrome.storage.local.set({ [SETTINGS_KEY]: nextSettings });
  return nextSettings;
}

function normalizeSettings(settings) {
  return {
    ...settings,
    darkModeBrightness: clampNumber(settings.darkModeBrightness, 50, 150, DEFAULT_SETTINGS.darkModeBrightness),
    darkModeContrast: clampNumber(settings.darkModeContrast, 50, 150, DEFAULT_SETTINGS.darkModeContrast),
    darkModeSepia: clampNumber(settings.darkModeSepia, 0, 80, DEFAULT_SETTINGS.darkModeSepia),
    darkModeExcludedSites: normalizeSiteList(settings.darkModeExcludedSites),
    focusDailyLimitMinutes: clampNumber(
      settings.focusDailyLimitMinutes,
      0,
      1440,
      DEFAULT_SETTINGS.focusDailyLimitMinutes
    ),
    focusWorkDays: normalizeWorkDays(settings.focusWorkDays),
    blockedSites: normalizeSiteList(settings.blockedSites),
    nuclearModeUntil: Number(settings.nuclearModeUntil) || 0,
    nuclearRestoreSettings: normalizeNuclearRestoreSettings(settings.nuclearRestoreSettings)
  };
}

function hasDarkModeSetting(settings = {}) {
  return [
    "darkModeEnabled",
    "darkModeBrightness",
    "darkModeContrast",
    "darkModeSepia",
    "darkModeExcludedSites"
  ].some((key) => Object.prototype.hasOwnProperty.call(settings, key));
}

function normalizeNuclearRestoreSettings(settings) {
  if (!settings || typeof settings !== "object") return null;

  return {
    focusEnabled: Boolean(settings.focusEnabled),
    focusAlwaysBlock: Boolean(settings.focusAlwaysBlock),
    focusStrictMode: Boolean(settings.focusStrictMode),
    focusScheduleEnabled: Boolean(settings.focusScheduleEnabled)
  };
}

async function buildAudioState(activeTab, allTabs) {
  const activeProfile = await getAudioProfile(activeTab?.id);

  return {
    activeTab: isTabRecord(activeTab)
      ? {
          id: activeTab.id,
          title: activeTab.title || getDomainKey(activeTab),
          url: activeTab.url || activeTab.pendingUrl || "",
          audible: Boolean(activeTab.audible)
        }
      : null,
    activeProfile,
    activeCaptured: activeProfile.enabled && (await isTabCaptureActive(activeTab?.id)),
    audibleTabs: await getAudibleTabs(allTabs)
  };
}

async function getAudibleTabs(allTabs = []) {
  const audibleTabs = normalizeTabList(allTabs).filter((tab) => tab.audible && isNormalTab(tab));
  return audibleTabs.slice(0, 8).map((tab) => ({
    id: tab.id,
    windowId: tab.windowId,
    title: tab.title || getDomainKey(tab),
    domain: getDomainKey(tab),
    active: Boolean(tab.active)
  }));
}

async function getAudioProfile(tabId) {
  if (!Number.isInteger(tabId)) return { ...DEFAULT_AUDIO_PROFILE };

  const profiles = await getAudioProfiles();
  return normalizeAudioProfile(profiles[String(tabId)]);
}

async function updateAudioProfile(tabId, partialProfile = {}) {
  if (!Number.isInteger(tabId)) {
    throw new Error("No active tab available for audio control.");
  }

  const profiles = await getAudioProfiles();
  const profile = normalizeAudioProfile({
    ...profiles[String(tabId)],
    ...partialProfile
  });

  if (profile.enabled) {
    const tab = await chrome.tabs.get(tabId);
    if (!isCapturableAudioTab(tab)) {
      throw new Error("Audio boost works on normal web tabs.");
    }
  }

  await applyCapturedAudioProfileToTab(tabId, profile);

  if (profile.enabled) {
    profiles[String(tabId)] = profile;
  } else {
    delete profiles[String(tabId)];
  }
  await chrome.storage.local.set({ [AUDIO_PROFILES_KEY]: profiles });
  return { tabId, profile };
}

async function resetAudioProfile(tabId) {
  if (!Number.isInteger(tabId)) {
    throw new Error("No active tab available for audio control.");
  }

  const profiles = await getAudioProfiles();
  delete profiles[String(tabId)];
  await chrome.storage.local.set({ [AUDIO_PROFILES_KEY]: profiles });
  await stopCapturedAudioForTab(tabId);
  return { tabId, profile: { ...DEFAULT_AUDIO_PROFILE } };
}

async function forgetAudioProfile(tabId) {
  const profiles = await getAudioProfiles();
  delete profiles[String(tabId)];
  await chrome.storage.local.set({ [AUDIO_PROFILES_KEY]: profiles });
  await stopCapturedAudioForTab(tabId).catch(() => {});
}

async function getAudioProfiles() {
  const data = await chrome.storage.local.get({ [AUDIO_PROFILES_KEY]: {} });
  return data[AUDIO_PROFILES_KEY] || {};
}

function normalizeAudioProfile(profile = DEFAULT_AUDIO_PROFILE) {
  return {
    enabled: Boolean(profile.enabled),
    volume: clampNumber(profile.volume, 0, 600, DEFAULT_AUDIO_PROFILE.volume),
    bass: clampNumber(profile.bass, 0, 24, DEFAULT_AUDIO_PROFILE.bass)
  };
}

async function applyCapturedAudioProfileToTab(tabId, profile) {
  if (!profile.enabled) {
    await stopCapturedAudioForTab(tabId);
    return;
  }

  await ensureOffscreenAudioDocument();

  if (await isTabCaptureActive(tabId)) {
    const response = await sendOffscreenAudioMessage({
      type: "update-audio-profile",
      tabId,
      profile
    });

    if (response?.ok) return;
  }

  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  const response = await sendOffscreenAudioMessage({
    type: "start-tab-audio",
    tabId,
    streamId,
    profile
  });

  if (!response?.ok) {
    throw new Error(response?.error || "Unable to capture tab audio.");
  }
}

async function stopCapturedAudioForTab(tabId) {
  if (!(await hasOffscreenAudioDocument())) return;

  const response = await sendOffscreenAudioMessage({
    type: "stop-tab-audio",
    tabId
  }).catch(() => null);

  if (response?.remaining === 0) {
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}

async function isTabCaptureActive(tabId) {
  if (!Number.isInteger(tabId)) return false;

  try {
    const capturedTabs = await chrome.tabCapture.getCapturedTabs();
    return capturedTabs.some(
      (captureInfo) =>
        captureInfo.tabId === tabId && ["active", "pending"].includes(captureInfo.status)
    );
  } catch {
    return false;
  }
}

async function ensureOffscreenAudioDocument() {
  if (await hasOffscreenAudioDocument()) return;

  if (!creatingOffscreenAudioDocument) {
    creatingOffscreenAudioDocument = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_AUDIO_PATH,
        reasons: ["AUDIO_PLAYBACK", "USER_MEDIA"],
        justification: "Process captured tab audio for volume and bass controls."
      })
      .finally(() => {
        creatingOffscreenAudioDocument = null;
      });
  }

  await creatingOffscreenAudioDocument;
}

async function hasOffscreenAudioDocument() {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_AUDIO_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [offscreenUrl]
  });
  return contexts.length > 0;
}

function sendOffscreenAudioMessage(message) {
  return chrome.runtime.sendMessage({
    target: "offscreen-audio",
    ...message
  });
}

function isCapturableAudioTab(tab) {
  return Number.isInteger(tab?.id) && /^https?:\/\//i.test(tab.url || tab.pendingUrl || "");
}

async function activateTab(tabId) {
  if (!Number.isInteger(tabId)) {
    throw new Error("No tab selected.");
  }

  const tab = await chrome.tabs.get(tabId);
  await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.tabs.update(tab.id, { active: true });
  return { tabId };
}

function clampNumber(value, min, max, fallback) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return fallback;
  return Math.min(max, Math.max(min, numericValue));
}

function normalizeWorkDays(workDays) {
  if (!Array.isArray(workDays)) return DEFAULT_SETTINGS.focusWorkDays;

  const days = [...new Set(workDays.map(Number))]
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => a - b);

  return days.length > 0 ? days : DEFAULT_SETTINGS.focusWorkDays;
}

function normalizeSiteList(sites) {
  const siteArray = Array.isArray(sites) ? sites : String(sites || "").split(/[\s,]+/);
  const normalizedSites = siteArray
    .map((site) => normalizeSiteRule(site))
    .filter(Boolean);

  return [...new Set(normalizedSites)];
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

async function enforceCleanGoogleSearch(tabId, url) {
  const settings = await getSettings();
  if (!settings.forceGoogleWebSearch) return;

  const cleanUrl = getCleanGoogleSearchUrl(url);
  if (!cleanUrl || cleanUrl === url) return;

  try {
    await chrome.tabs.update(tabId, { url: cleanUrl });
  } catch (error) {
    if (!String(error?.message || "").includes("No tab with id")) {
      throw error;
    }
  }
}

function getCleanGoogleSearchUrl(url) {
  if (!url) return null;

  try {
    const parsedUrl = new URL(url);
    const isGoogleSearch =
      ["www.google.com", "google.com"].includes(parsedUrl.hostname.toLowerCase()) &&
      parsedUrl.pathname === "/search";

    if (!isGoogleSearch || !parsedUrl.searchParams.has("q")) {
      return null;
    }

    const currentMode = parsedUrl.searchParams.get("udm");
    if (currentMode === "14") {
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

async function startNuclearMode(minutes = 25) {
  const durationMinutes = clampNumber(minutes, 5, 480, 25);
  const currentSettings = await getSettings();
  const settings = await saveSettings({
    ...currentSettings,
    focusEnabled: true,
    focusAlwaysBlock: true,
    focusStrictMode: true,
    nuclearModeUntil: Date.now() + durationMinutes * 60 * 1000,
    nuclearRestoreSettings: currentSettings.nuclearRestoreSettings || {
      focusEnabled: currentSettings.focusEnabled,
      focusAlwaysBlock: currentSettings.focusAlwaysBlock,
      focusStrictMode: currentSettings.focusStrictMode,
      focusScheduleEnabled: currentSettings.focusScheduleEnabled
    }
  });

  refreshFocusSession().catch(console.error);
  return settings;
}

async function getBlockPageState(returnUrl, site, reason) {
  const settings = await getSettings();
  const decision = await getFocusDecision(returnUrl, settings);
  const blockKind = decision.blockKind || reason || "blocked";
  const blockedSite = decision.site || normalizeSiteRule(site);
  const canBypass = Boolean(decision.block && blockKind !== "nuclear" && !settings.focusStrictMode);
  const now = new Date();

  return {
    site: blockedSite,
    reason: blockKind,
    blocked: Boolean(decision.block),
    canBypass,
    strictMode: settings.focusStrictMode,
    nuclearModeUntil: settings.nuclearModeUntil,
    unblockAt: getFocusUnblockAt(blockKind, settings, now),
    returnUrl: sanitizeReturnUrl(returnUrl)
  };
}

async function createFocusBypass(site, returnUrl) {
  const settings = await getSettings();
  if (settings.focusStrictMode || isNuclearModeActive(settings)) {
    return { allowed: false, reason: "strict" };
  }

  const normalizedSite = normalizeSiteRule(site);
  if (!normalizedSite) {
    return { allowed: false, reason: "site" };
  }

  const data = await chrome.storage.local.get({ [FOCUS_BYPASSES_KEY]: {} });
  const bypasses = data[FOCUS_BYPASSES_KEY] || {};
  bypasses[normalizedSite] = Date.now() + 5 * 60 * 1000;
  await chrome.storage.local.set({ [FOCUS_BYPASSES_KEY]: bypasses });

  return {
    allowed: true,
    returnUrl: sanitizeReturnUrl(returnUrl)
  };
}

async function buildFocusState(settings) {
  const usage = await getTodayFocusUsage();
  const usedSeconds = Object.values(usage).reduce((total, seconds) => total + Number(seconds || 0), 0);
  const nuclearActive = isNuclearModeActive(settings);

  return {
    active: Boolean(settings.focusEnabled),
    alwaysBlock: Boolean(settings.focusAlwaysBlock),
    blockedSiteCount: settings.blockedSites.length,
    nuclearActive,
    nuclearModeUntil: settings.nuclearModeUntil,
    strictMode: Boolean(settings.focusStrictMode),
    usedSeconds,
    dailyLimitSeconds: settings.focusDailyLimitMinutes * 60,
    scheduleActive: isScheduleActive(settings, new Date())
  };
}

async function refreshFocusSession() {
  await flushFocusSession();

  const activeTab = await getActiveNormalTab();
  if (!activeTab || !isNormalTab(activeTab)) return;

  const settings = await getSettings();
  const decision = await getFocusDecision(activeTab.url || activeTab.pendingUrl, settings);

  if (decision.block) {
    await blockTab(activeTab.id, activeTab.url || activeTab.pendingUrl, decision);
    return;
  }

  if (settings.focusEnabled && decision.site) {
    activeFocusSession = {
      tabId: activeTab.id,
      domain: decision.site,
      startedAt: Date.now()
    };
  }
}

async function flushFocusSession() {
  const focusSession = activeFocusSession;
  activeFocusSession = null;
  if (!focusSession?.domain) return;

  const elapsedSeconds = Math.floor((Date.now() - focusSession.startedAt) / 1000);
  if (elapsedSeconds > 0) {
    const usage = await getFocusUsageMap();
    const todayKey = getTodayKey();
    usage[todayKey] = usage[todayKey] || {};
    usage[todayKey][focusSession.domain] = Number(usage[todayKey][focusSession.domain] || 0) + elapsedSeconds;
    await chrome.storage.local.set({ [FOCUS_USAGE_KEY]: pruneFocusUsage(usage) });
  }
}

async function enforceFocusForTab(tabId, url) {
  const settings = await getSettings();
  const decision = await getFocusDecision(url, settings);
  if (decision.block) {
    await blockTab(tabId, url, decision);
  }
}

async function getFocusDecision(url, settings) {
  const domain = getUrlDomain(url);
  const site = domain ? findMatchingSite(domain, settings.blockedSites) : null;

  if (!settings.focusEnabled || !site) {
    return { block: false, site };
  }

  if (isNuclearModeActive(settings)) {
    return { block: true, site, blockKind: "nuclear" };
  }

  if (await hasActiveFocusBypass(site)) {
    return { block: false, site };
  }

  if (settings.focusAlwaysBlock) {
    return { block: true, site, blockKind: "always" };
  }

  if (settings.focusScheduleEnabled && isScheduleActive(settings, new Date())) {
    return { block: true, site, blockKind: "schedule" };
  }

  if (settings.focusDailyLimitMinutes > 0) {
    const usage = await getTodayFocusUsage();
    const usedSeconds = Number(usage[site] || 0);
    if (usedSeconds >= settings.focusDailyLimitMinutes * 60) {
      return { block: true, site, blockKind: "limit" };
    }
  }

  return { block: false, site };
}

async function getActiveNormalTab() {
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return activeTab || null;
  } catch {
    return null;
  }
}

async function blockTab(tabId, returnUrl, decision) {
  const safeReturnUrl = sanitizeReturnUrl(returnUrl);
  if (!safeReturnUrl) return;

  const blockedUrl = chrome.runtime.getURL(
    `src/blocked/blocked.html?site=${encodeURIComponent(decision.site)}&reason=${encodeURIComponent(
      decision.blockKind
    )}&returnUrl=${encodeURIComponent(safeReturnUrl)}`
  );

  try {
    await chrome.tabs.update(tabId, { url: blockedUrl });
  } catch (error) {
    if (!String(error?.message || "").includes("No tab with id")) {
      throw error;
    }
  }
}

async function resumeUnblockedTabs() {
  const tabs = await chrome.tabs.query({});

  for (const tab of normalizeTabList(tabs)) {
    if (!Number.isInteger(tab.id) || !isBrowserGuardBlockedUrl(tab.url)) continue;

    const returnUrl = getBlockedReturnUrl(tab.url);
    if (!returnUrl) continue;

    const settings = await getSettings();
    const decision = await getFocusDecision(returnUrl, settings);
    if (decision.block) continue;

    try {
      await chrome.tabs.update(tab.id, { url: returnUrl });
    } catch (error) {
      if (!String(error?.message || "").includes("No tab with id")) {
        throw error;
      }
    }
  }
}

function isBrowserGuardBlockedUrl(url) {
  if (!url) return false;

  try {
    const parsedUrl = new URL(url);
    return parsedUrl.protocol === "chrome-extension:" && parsedUrl.pathname.endsWith("/src/blocked/blocked.html");
  } catch {
    return false;
  }
}

function getBlockedReturnUrl(url) {
  try {
    const parsedUrl = new URL(url);
    return sanitizeReturnUrl(parsedUrl.searchParams.get("returnUrl"));
  } catch {
    return "";
  }
}

async function hasActiveFocusBypass(site) {
  const data = await chrome.storage.local.get({ [FOCUS_BYPASSES_KEY]: {} });
  const bypasses = data[FOCUS_BYPASSES_KEY] || {};
  const now = Date.now();

  for (const [domain, expiresAt] of Object.entries(bypasses)) {
    if (Number(expiresAt) <= now) {
      delete bypasses[domain];
    }
  }

  await chrome.storage.local.set({ [FOCUS_BYPASSES_KEY]: bypasses });
  return Number(bypasses[site] || 0) > now;
}

async function getTodayFocusUsage() {
  const usage = await getFocusUsageMap();
  return usage[getTodayKey()] || {};
}

async function getFocusUsageMap() {
  const data = await chrome.storage.local.get({ [FOCUS_USAGE_KEY]: {} });
  return data[FOCUS_USAGE_KEY] || {};
}

function pruneFocusUsage(usage) {
  const keys = Object.keys(usage).sort();
  while (keys.length > 14) {
    const oldestKey = keys.shift();
    delete usage[oldestKey];
  }

  return usage;
}

function isNuclearModeActive(settings) {
  return Number(settings.nuclearModeUntil || 0) > Date.now();
}

function isScheduleActive(settings, date) {
  if (!settings.focusScheduleEnabled) return false;
  if (!settings.focusWorkDays.includes(date.getDay())) return false;

  const currentMinutes = date.getHours() * 60 + date.getMinutes();
  const startMinutes = parseTimeToMinutes(settings.focusScheduleStart);
  const endMinutes = parseTimeToMinutes(settings.focusScheduleEnd);

  if (startMinutes === endMinutes) return true;
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

function getFocusUnblockAt(blockKind, settings, now = new Date()) {
  if (blockKind === "nuclear" && settings.nuclearModeUntil > Date.now()) {
    return settings.nuclearModeUntil;
  }

  if (blockKind === "schedule") {
    return getScheduleUnblockAt(settings, now);
  }

  if (blockKind === "limit") {
    return getNextLocalMidnight(now);
  }

  return 0;
}

function getScheduleUnblockAt(settings, now = new Date()) {
  if (!settings.focusScheduleEnabled || !settings.focusWorkDays.includes(now.getDay())) return 0;

  const startMinutes = parseTimeToMinutes(settings.focusScheduleStart);
  const endMinutes = parseTimeToMinutes(settings.focusScheduleEnd);
  if (startMinutes === endMinutes) return 0;

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const endDate = new Date(now);
  endDate.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);

  if (startMinutes > endMinutes && currentMinutes >= startMinutes) {
    endDate.setDate(endDate.getDate() + 1);
  }

  return endDate.getTime();
}

function getNextLocalMidnight(now = new Date()) {
  const nextMidnight = new Date(now);
  nextMidnight.setDate(nextMidnight.getDate() + 1);
  nextMidnight.setHours(0, 0, 0, 0);
  return nextMidnight.getTime();
}

function parseTimeToMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
  if (!match) return 0;

  const hours = Math.min(23, Math.max(0, Number(match[1])));
  const minutes = Math.min(59, Math.max(0, Number(match[2])));
  return hours * 60 + minutes;
}

function getTodayKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getUrlDomain(url) {
  try {
    const parsedUrl = new URL(url);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) return "";
    return stripWww(parsedUrl.hostname.toLowerCase());
  } catch {
    return "";
  }
}

function findMatchingSite(domain, sites) {
  return normalizeSiteList(sites).find((site) => domain === site || domain.endsWith(`.${site}`)) || "";
}

function sanitizeReturnUrl(url) {
  try {
    const parsedUrl = new URL(url);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) return "";
    return parsedUrl.toString();
  } catch {
    return "";
  }
}

async function syncDarkModeWithOpenTabs() {
  const tabs = await chrome.tabs.query({});
  const scriptFile = "src/darkmode/darkmode.js";

  for (const tab of normalizeTabList(tabs)) {
    if (!Number.isInteger(tab.id) || !/^https?:\/\//i.test(tab.url || tab.pendingUrl || "")) continue;

    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: [scriptFile]
      });
    } catch (error) {
      const message = String(error?.message || "");
      if (!message.includes("Cannot access") && !message.includes("No tab with id")) {
        console.warn("Unable to sync dark mode", tab.id, message);
      }
    }
  }
}

async function seedOpenTabs() {
  const [tabs, createdAt] = await Promise.all([chrome.tabs.query({}), getCreatedAtMap()]);
  const now = Date.now();
  let changed = false;

  for (const tab of normalizeTabList(tabs)) {
    if (!Number.isInteger(tab.id)) continue;

    const key = String(tab.id);
    if (!createdAt[key]) {
      createdAt[key] = now + tab.index;
      changed = true;
    }
  }

  if (changed) {
    await saveCreatedAtMap(createdAt);
  }
}

async function rememberTab(tabId) {
  if (!Number.isInteger(tabId)) return;

  const createdAt = await getCreatedAtMap();
  const key = String(tabId);
  if (!createdAt[key]) {
    createdAt[key] = Date.now();
    await saveCreatedAtMap(createdAt);
  }
}

async function forgetTab(tabId) {
  const createdAt = await getCreatedAtMap();
  delete createdAt[String(tabId)];
  await saveCreatedAtMap(createdAt);
}

async function replaceRememberedTab(addedTabId, removedTabId) {
  const createdAt = await getCreatedAtMap();
  const removedKey = String(removedTabId);
  const addedKey = String(addedTabId);

  createdAt[addedKey] = createdAt[removedKey] || Date.now();
  delete createdAt[removedKey];
  await saveCreatedAtMap(createdAt);
  scheduleDuplicateCheck(addedTabId);
}

async function getCreatedAtMap() {
  const data = await chrome.storage.local.get({ [TAB_CREATED_AT_KEY]: {} });
  return data[TAB_CREATED_AT_KEY] || {};
}

async function saveCreatedAtMap(createdAt) {
  await chrome.storage.local.set({ [TAB_CREATED_AT_KEY]: createdAt });
}

function scheduleDuplicateCheck(tabId) {
  if (!Number.isInteger(tabId)) return;

  const existingTimer = duplicateTimers.get(tabId);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }

  const timerId = setTimeout(() => {
    duplicateTimers.delete(tabId);
    closeIfDuplicate(tabId).catch(console.error);
  }, 350);

  duplicateTimers.set(tabId, timerId);
}

async function closeIfDuplicate(tabId) {
  const settings = await getSettings();

  let candidate;
  try {
    candidate = await chrome.tabs.get(tabId);
  } catch {
    return;
  }

  if (!isTabRecord(candidate)) return;
  if (settings.protectPinned && candidate.pinned) return;

  const candidateUrl = candidate.url || candidate.pendingUrl;
  const duplicateKey = normalizeTabUrl(candidateUrl, settings.duplicateMatch);
  if (!duplicateKey) return;
  if (!settings.autoDeduplicate && !isBrowserGuardNewTabUrl(candidateUrl)) return;

  const query = settings.duplicateScope === "same-window" ? { windowId: candidate.windowId } : {};
  const tabs = normalizeTabList(await chrome.tabs.query(query));
  const matches = tabs.filter((tab) => {
    if (tab.id === candidate.id) return false;
    return normalizeTabUrl(tab.url || tab.pendingUrl, settings.duplicateMatch) === duplicateKey;
  });

  if (matches.length === 0) return;

  const createdAt = await getCreatedAtMap();
  const keepTab = chooseTabToKeep([candidate, ...matches], settings, createdAt);
  if (keepTab.id === candidate.id) return;

  if (settings.focusExisting) {
    await focusTab(keepTab);
  }

  await chrome.tabs.remove(candidate.id);
}

async function closeDuplicateTabs(scope = "current-window", windowId) {
  const settings = await getSettings();
  const createdAt = await getCreatedAtMap();
  const tabs = await getTabsForScope(scope, windowId);
  const duplicateGroups = getDuplicateGroups(tabs, settings);
  const tabIdsToClose = [];

  for (const group of duplicateGroups) {
    const keepTab = chooseTabToKeep(group.tabs, settings, createdAt);

    for (const tab of group.tabs) {
      if (tab.id === keepTab.id) continue;
      if (settings.protectPinned && tab.pinned) continue;
      tabIdsToClose.push(tab.id);
    }
  }

  if (tabIdsToClose.length > 0) {
    await chrome.tabs.remove(tabIdsToClose);
  }

  return {
    closed: tabIdsToClose.length,
    groups: duplicateGroups.length,
    scanned: tabs.length
  };
}

async function organizeTabs({ scope = "current-window", windowId, sortMode, groupByDomain = false }) {
  const settings = await getSettings();
  const selectedSortMode = sortMode || settings.defaultSortMode;
  const createdAt = await getCreatedAtMap();
  const windows = await getWindowsForScope(scope, windowId);
  let moved = 0;
  let grouped = 0;
  let scanned = 0;

  for (const window of windows) {
    const tabs = normalizeTabList(await chrome.tabs.query({ windowId: window.id }));
    scanned += tabs.length;
    moved += await sortWindowTabs(tabs, selectedSortMode, createdAt);

    if (groupByDomain) {
      const sortedTabs = normalizeTabList(await chrome.tabs.query({ windowId: window.id }));
      const groupResult = await groupWindowTabsByDomain(sortedTabs);
      grouped += groupResult.grouped;
      moved += groupResult.moved;
    }
  }

  return {
    moved,
    grouped,
    scanned,
    sortMode: selectedSortMode
  };
}

async function mergeWindows(targetWindowId) {
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] });
  if (windows.length <= 1) {
    return { movedTabs: 0, mergedWindows: 0 };
  }

  const resolvedTargetWindowId = Number.isInteger(targetWindowId)
    ? targetWindowId
    : (await chrome.windows.getLastFocused({ windowTypes: ["normal"] })).id;
  const targetWindow = windows.find((window) => window.id === resolvedTargetWindowId) || windows[0];
  let targetPinnedIndex = normalizeTabList(targetWindow.tabs).filter((tab) => tab.pinned).length;
  let movedTabs = 0;
  let mergedWindows = 0;

  for (const window of windows) {
    if (window.id === targetWindow.id) continue;

    const sortedTabs = normalizeTabList(window.tabs)
      .filter((tab) => Number.isInteger(tab.id))
      .sort((a, b) => a.index - b.index);
    const pinnedTabIds = sortedTabs.filter((tab) => tab.pinned).map((tab) => tab.id);
    const regularTabIds = sortedTabs.filter((tab) => !tab.pinned).map((tab) => tab.id);

    if (pinnedTabIds.length === 0 && regularTabIds.length === 0) continue;

    if (pinnedTabIds.length > 0) {
      await chrome.tabs.move(pinnedTabIds, { windowId: targetWindow.id, index: targetPinnedIndex });
      targetPinnedIndex += pinnedTabIds.length;
    }

    if (regularTabIds.length > 0) {
      await chrome.tabs.move(regularTabIds, { windowId: targetWindow.id, index: -1 });
    }

    movedTabs += pinnedTabIds.length + regularTabIds.length;
    mergedWindows += 1;
  }

  await chrome.windows.update(targetWindow.id, { focused: true });
  return { movedTabs, mergedWindows };
}

async function getTabsForScope(scope, windowId) {
  if (scope === "current-window") {
    return normalizeTabList(await chrome.tabs.query({ windowId: await resolveWindowId(windowId) }));
  }

  return normalizeTabList(await chrome.tabs.query({}));
}

async function getWindowsForScope(scope, windowId) {
  if (scope === "current-window") {
    return [{ id: await resolveWindowId(windowId) }];
  }

  return chrome.windows.getAll({ windowTypes: ["normal"] });
}

async function resolveWindowId(windowId) {
  if (Number.isInteger(windowId)) {
    return windowId;
  }

  const window = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
  return window.id;
}

async function sortWindowTabs(tabs, sortMode, createdAt) {
  const safeTabs = normalizeTabList(tabs);
  const pinnedTabs = safeTabs
    .filter((tab) => tab.pinned)
    .sort((a, b) => a.index - b.index);
  const sortableTabs = safeTabs
    .filter((tab) => !tab.pinned)
    .sort((a, b) => compareTabs(a, b, sortMode, createdAt));

  let targetIndex = pinnedTabs.length;
  for (const tab of sortableTabs) {
    await chrome.tabs.move(tab.id, { windowId: tab.windowId, index: targetIndex });
    targetIndex += 1;
  }

  return sortableTabs.length;
}

async function groupWindowTabsByDomain(tabs) {
  const orderedTabs = normalizeTabList(tabs)
    .filter((tab) => Number.isInteger(tab.id))
    .sort((a, b) => a.index - b.index);
  const pinnedCount = orderedTabs.filter((tab) => tab.pinned).length;
  const regularTabs = orderedTabs.filter((tab) => !tab.pinned);
  const groups = new Map();

  for (const tab of regularTabs) {
    if (!isNormalTab(tab)) continue;

    const domain = getDomainKey(tab);
    if (!domain || domain === "local" || domain.startsWith("chrome")) continue;

    if (!groups.has(domain)) {
      groups.set(domain, []);
    }
    groups.get(domain).push(tab);
  }

  const matchingGroups = [...groups.entries()].filter(([, groupTabs]) => groupTabs.length > 1);
  if (matchingGroups.length === 0) {
    return { grouped: 0, moved: 0 };
  }

  const groupedTabIds = matchingGroups.flatMap(([, groupTabs]) => groupTabs.map((tab) => tab.id));
  const groupedTabIdSet = new Set(groupedTabIds);
  const singleTabIds = regularTabs
    .filter((tab) => !groupedTabIdSet.has(tab.id))
    .map((tab) => tab.id);
  const desiredTabIds = [...groupedTabIds, ...singleTabIds];
  const currentTabIds = regularTabs.map((tab) => tab.id);
  let moved = 0;

  if (!haveSameOrder(currentTabIds, desiredTabIds)) {
    await chrome.tabs.move(desiredTabIds, {
      windowId: regularTabs[0].windowId,
      index: pinnedCount
    });
    moved = desiredTabIds.length;
  }

  const colors = ["blue", "green", "yellow", "red", "purple", "cyan", "orange", "pink"];
  let groupCount = 0;

  for (const [domain, groupTabs] of matchingGroups) {
    const tabIds = groupTabs.map((tab) => tab.id);
    const groupId = await chrome.tabs.group({ tabIds });
    await chrome.tabGroups.update(groupId, {
      title: domain,
      color: colors[groupCount % colors.length]
    });
    groupCount += 1;
  }

  return { grouped: groupCount, moved };
}

function haveSameOrder(currentIds, desiredIds) {
  if (currentIds.length !== desiredIds.length) return false;
  return currentIds.every((id, index) => id === desiredIds[index]);
}

function buildStats(tabs, settings) {
  const safeTabs = normalizeTabList(tabs);
  const duplicateGroups = getDuplicateGroups(safeTabs, settings);
  const domains = new Set();

  for (const tab of safeTabs) {
    if (isNormalTab(tab)) {
      domains.add(getDomainKey(tab));
    }
  }

  const duplicateTabs = duplicateGroups.reduce((total, group) => total + group.tabs.length - 1, 0);

  return {
    totalTabs: safeTabs.length,
    domains: domains.size,
    duplicateGroups: duplicateGroups.length,
    duplicateTabs
  };
}

function getDuplicateGroups(tabs, settings) {
  const grouped = new Map();

  for (const tab of normalizeTabList(tabs)) {
    const key = normalizeTabUrl(tab.url || tab.pendingUrl, settings.duplicateMatch);
    if (!key) continue;

    if (!grouped.has(key)) {
      grouped.set(key, []);
    }
    grouped.get(key).push(tab);
  }

  return [...grouped.entries()]
    .filter(([, matchingTabs]) => matchingTabs.length > 1)
    .map(([key, matchingTabs]) => ({ key, tabs: matchingTabs }));
}

function chooseTabToKeep(tabs, settings, createdAt) {
  return [...tabs].sort((a, b) => {
    if (settings.protectPinned && a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }

    const aCreated = createdAt[String(a.id)] || Number.MAX_SAFE_INTEGER;
    const bCreated = createdAt[String(b.id)] || Number.MAX_SAFE_INTEGER;
    if (aCreated !== bCreated) return aCreated - bCreated;

    if (a.windowId !== b.windowId) return a.windowId - b.windowId;
    return a.index - b.index;
  })[0];
}

function compareTabs(a, b, sortMode, createdAt) {
  if (!isTabRecord(a) || !isTabRecord(b)) return 0;

  const aDomain = getDomainKey(a);
  const bDomain = getDomainKey(b);

  switch (sortMode) {
    case "created":
      return compareNumbers(getCreatedTime(a, createdAt), getCreatedTime(b, createdAt)) || compareByIndex(a, b);
    case "title":
      return compareStrings(a.title, b.title) || compareStrings(aDomain, bDomain) || compareByIndex(a, b);
    case "url":
      return compareStrings(a.url, b.url) || compareByIndex(a, b);
    case "domain":
    default:
      return (
        compareStrings(aDomain, bDomain) ||
        compareStrings(stripWww(getUrlPath(a.url)), stripWww(getUrlPath(b.url))) ||
        compareByIndex(a, b)
      );
  }
}

function getCreatedTime(tab, createdAt) {
  if (!isTabRecord(tab)) return Number.MAX_SAFE_INTEGER;
  return createdAt[String(tab.id)] || tab.lastAccessed || Number.MAX_SAFE_INTEGER;
}

function compareByIndex(a, b) {
  return Number(a?.index || 0) - Number(b?.index || 0);
}

function compareNumbers(a, b) {
  return a - b;
}

function compareStrings(a = "", b = "") {
  return String(a).localeCompare(String(b), undefined, { sensitivity: "base", numeric: true });
}

function normalizeTabUrl(url, duplicateMatch) {
  if (!url) return null;

  try {
    const parsedUrl = new URL(url);
    if (isBrowserGuardNewTabParsedUrl(parsedUrl)) {
      return "browser-guard:newtab";
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) return null;

    parsedUrl.hostname = parsedUrl.hostname.toLowerCase();
    if (duplicateMatch !== "exact" && !shouldKeepFragmentForDuplicateMatch(parsedUrl)) {
      parsedUrl.hash = "";
    }

    return parsedUrl.toString();
  } catch {
    return null;
  }
}

function shouldKeepFragmentForDuplicateMatch(parsedUrl) {
  const hash = parsedUrl.hash || "";
  if (!hash || hash === "#") return false;

  const hostname = stripWww(parsedUrl.hostname.toLowerCase());
  const decodedHash = safeDecodeHash(hash.slice(1));

  if (hostname.endsWith(".console.aws.amazon.com")) return true;
  if (/^!?\//.test(decodedHash)) return true;
  return /[?=&;:]/.test(decodedHash);
}

function safeDecodeHash(hash) {
  try {
    return decodeURIComponent(hash);
  } catch {
    return hash;
  }
}

async function downloadMediaUrl(media = {}) {
  const url = normalizeDirectMediaDownloadUrl(media.url);
  if (!url) {
    throw new Error("This media file is not downloadable by Browser Guard.");
  }

  const downloadId = await chrome.downloads.download({
    url,
    filename: buildMediaDownloadFilename(media, url),
    conflictAction: "uniquify",
    saveAs: true
  });

  return { downloadId };
}

function normalizeDirectMediaDownloadUrl(value) {
  try {
    const parsedUrl = new URL(value);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) return "";

    const extension = getDownloadUrlExtension(parsedUrl);
    if (!DIRECT_MEDIA_DOWNLOAD_EXTENSIONS.has(extension)) return "";

    return parsedUrl.toString();
  } catch {
    return "";
  }
}

function getDownloadUrlExtension(parsedUrl) {
  const match = parsedUrl.pathname.toLowerCase().match(/\.[a-z0-9]{2,5}$/);
  return match?.[0] || "";
}

function buildMediaDownloadFilename(media, url) {
  const extension = getDownloadUrlExtension(new URL(url)) || media.extension || ".mp4";
  const urlFileName = getDownloadUrlFileName(url);
  const labelFileName = media.label ? `${media.label}${extension}` : "";
  let fileName = urlFileName || labelFileName || `media${extension}`;

  if (!fileName.toLowerCase().endsWith(extension)) {
    fileName = `${fileName}${extension}`;
  }

  fileName = sanitizeDownloadPathSegment(fileName) || `media${extension}`;
  if (fileName.length > 150) {
    fileName = `${fileName.slice(0, 150 - extension.length)}${extension}`;
  }

  return `Browser Guard Media/${fileName}`;
}

function getDownloadUrlFileName(value) {
  try {
    const rawName = new URL(value).pathname.split("/").pop() || "";
    return decodeURIComponent(rawName);
  } catch {
    return "";
  }
}

function sanitizeDownloadPathSegment(value) {
  return String(value || "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim();
}

function isBrowserGuardNewTabUrl(url) {
  try {
    return isBrowserGuardNewTabParsedUrl(new URL(url));
  } catch {
    return false;
  }
}

function isBrowserGuardNewTabParsedUrl(parsedUrl) {
  return (
    parsedUrl.protocol === "chrome-extension:" &&
    parsedUrl.hostname === chrome.runtime.id &&
    parsedUrl.pathname === BROWSER_GUARD_NEW_TAB_PATH
  );
}

function getDomainKey(tab) {
  if (!isTabRecord(tab)) return "local";

  const url = tab.url || tab.pendingUrl || "";

  try {
    const parsedUrl = new URL(url);
    if (["http:", "https:"].includes(parsedUrl.protocol)) {
      return stripWww(parsedUrl.hostname.toLowerCase());
    }

    return parsedUrl.protocol.replace(":", "") || "local";
  } catch {
    return "local";
  }
}

function getUrlPath(url = "") {
  try {
    const parsedUrl = new URL(url);
    return `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`;
  } catch {
    return url;
  }
}

function stripWww(value = "") {
  return value.replace(/^www\./i, "");
}

function isNormalTab(tab) {
  if (!isTabRecord(tab)) return false;

  const url = tab.url || tab.pendingUrl || "";
  return Number.isInteger(tab.id) && /^https?:\/\//i.test(url);
}

function isTabRecord(tab) {
  return Boolean(tab && typeof tab === "object");
}

function normalizeTabList(tabs) {
  return Array.isArray(tabs) ? tabs.filter(isTabRecord) : [];
}

async function focusTab(tab) {
  await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.tabs.update(tab.id, { active: true });
}
