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
  captureSummary: document.querySelector("#captureSummary"),
  capturePage: document.querySelector("#capturePage"),
  recorderSummary: document.querySelector("#recorderSummary"),
  openRecorder: document.querySelector("#openRecorder"),
  mediaSummary: document.querySelector("#mediaSummary"),
  scanMedia: document.querySelector("#scanMedia"),
  mediaResults: document.querySelector("#mediaResults"),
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
let mediaCandidates = [];

const DIRECT_MEDIA_EXTENSIONS = new Map([
  [".mp4", "video"],
  [".m4v", "video"],
  [".mov", "video"],
  [".webm", "video"],
  [".ogv", "video"],
  [".mp3", "audio"],
  [".m4a", "audio"],
  [".aac", "audio"],
  [".wav", "audio"],
  [".flac", "audio"],
  [".ogg", "audio"],
  [".oga", "audio"]
]);
const STREAMING_MEDIA_EXTENSIONS = new Set([".m3u8", ".mpd", ".m4s", ".ts"]);
const CAPTURE_DELAY_MS = 180;
const MAX_SCREENSHOT_DIMENSION = 32000;
const MAX_SCREENSHOT_PIXELS = 48000000;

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

  controls.capturePage.addEventListener("click", () => {
    runAction("Screenshot saved.", () => captureFullPageScreenshot());
  });

  controls.openRecorder.addEventListener("click", () => {
    runAction("Opened screen recorder.", () => openScreenRecorder());
  });

  controls.scanMedia.addEventListener("click", () => {
    runAction("Media scan complete.", () => scanActivePageMedia());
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
  const currentStats = state?.stats?.current || {
    totalTabs: 0,
    duplicateTabs: 0,
    duplicateGroups: 0,
    domains: 0
  };
  const settings = state?.settings || {};
  const audio = state?.audio || {};
  currentTabId = audio.activeTab?.id || currentTabId;
  controls.totalTabs.textContent = String(currentStats.totalTabs);
  controls.duplicateTabs.textContent = String(currentStats.duplicateTabs);
  controls.domainCount.textContent = String(currentStats.domains);
  controls.sortMode.value = settings.defaultSortMode || "domain";

  controls.autoStatus.textContent = settings.autoDeduplicate ? "Auto on" : "Auto off";
  controls.autoStatus.classList.toggle("is-off", !settings.autoDeduplicate);
  controls.searchSummary.textContent = settings.forceGoogleWebSearch
    ? "Google searches open clean Web results."
    : "Google search guard is off.";
  controls.darkSummary.textContent = settings.darkModeEnabled
    ? `On at ${settings.darkModeBrightness}% brightness.`
    : "Off. Customize brightness in Options.";
  controls.toggleDarkMode.dataset.enabled = String(Boolean(settings.darkModeEnabled));
  controls.darkToggleLabel.textContent = settings.darkModeEnabled ? "Off" : "On";
  controls.focusSummary.textContent = getFocusSummary(state?.focus);
  renderAudioState(audio);

  if (currentStats.duplicateTabs > 0) {
    controls.duplicateSummary.textContent = `${currentStats.duplicateTabs} duplicate tab${pluralize(
      currentStats.duplicateTabs
    )} in ${currentStats.duplicateGroups} group${pluralize(currentStats.duplicateGroups)}.`;
  } else {
    controls.duplicateSummary.textContent = "No duplicates in this window.";
  }
}

function renderAudioState(audio) {
  const profile = audio?.activeProfile || { enabled: false, volume: 100, bass: 0 };
  audioCaptureActive = Boolean(audio?.activeCaptured);
  controls.audioVolume.value = profile.volume;
  controls.audioBass.value = profile.bass;
  renderAudioInputLabels();

  controls.audioSummary.textContent = audio?.activeTab
    ? truncateText(audio.activeTab.title || "Active tab", 42)
    : "No active web tab.";
  controls.audioStatus.textContent = audioCaptureActive ? "Boosted" : profile.enabled ? "Apply" : "Normal";
  controls.audioStatus.classList.toggle("is-off", !audioCaptureActive);
  renderAudibleTabs(audio?.audibleTabs || []);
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

async function captureFullPageScreenshot() {
  if (!api?.scripting?.executeScript || !api?.tabs?.captureVisibleTab || !api?.downloads?.download) {
    throw new Error("Web Capture requires Chrome tab capture and downloads APIs.");
  }

  const tab = await getCurrentTab();
  currentTabId = tab?.id || currentTabId;

  if (!tab?.id || !Number.isInteger(tab.windowId) || !isNormalWebUrl(tab.url)) {
    throw new Error("Web Capture works on normal web pages.");
  }

  const metrics = await prepareCapture(tab.id);
  const positions = buildCapturePositions(metrics.pageHeight, metrics.viewportHeight);
  const output = getScreenshotOutputSize(metrics);
  const canvas = document.createElement("canvas");
  canvas.width = output.width;
  canvas.height = output.height;
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Unable to create screenshot canvas.");
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  controls.captureSummary.textContent = `Capturing 0/${positions.length} slices...`;

  try {
    for (let index = 0; index < positions.length; index += 1) {
      const scrollState = await scrollCaptureTab(tab.id, positions[index]);
      await sleep(CAPTURE_DELAY_MS);

      const dataUrl = await api.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      const image = await loadImage(dataUrl);
      drawCaptureSlice(context, image, metrics, output, scrollState.scrollY);
      controls.captureSummary.textContent = `Capturing ${index + 1}/${positions.length} slices...`;
    }
  } finally {
    await restoreCapture(tab.id, metrics.originalX, metrics.originalY).catch(() => {});
  }

  const blob = await canvasToBlob(canvas);
  const objectUrl = URL.createObjectURL(blob);
  const downloadId = await api.downloads.download({
    url: objectUrl,
    filename: buildScreenshotFilename(tab),
    conflictAction: "uniquify",
    saveAs: false
  });

  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  controls.captureSummary.textContent =
    output.scale < 1 ? "Saved full page PNG, scaled for browser limits." : "Saved full page PNG.";

  return { result: { downloadId, capturedSlices: positions.length } };
}

async function prepareCapture(tabId) {
  const [result] = await api.scripting.executeScript({
    target: { tabId },
    func: preparePageCapture
  });
  const metrics = normalizeCaptureMetrics(result?.result);

  if (!metrics) {
    throw new Error("Unable to read page size for capture.");
  }

  return metrics;
}

function preparePageCapture() {
  const styleId = "browser-guard-web-capture-style";
  if (!document.getElementById(styleId)) {
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      html { scroll-behavior: auto !important; }
      *, *::before, *::after {
        animation-duration: 0s !important;
        animation-delay: 0s !important;
        transition-duration: 0s !important;
        scroll-behavior: auto !important;
      }
    `;
    document.documentElement.append(style);
  }

  const documentElement = document.documentElement;
  const body = document.body;
  const pageWidth = Math.max(
    documentElement?.clientWidth || 0,
    documentElement?.scrollWidth || 0,
    documentElement?.offsetWidth || 0,
    body?.scrollWidth || 0,
    body?.offsetWidth || 0,
    window.innerWidth || 0
  );
  const pageHeight = Math.max(
    documentElement?.clientHeight || 0,
    documentElement?.scrollHeight || 0,
    documentElement?.offsetHeight || 0,
    body?.scrollHeight || 0,
    body?.offsetHeight || 0,
    window.innerHeight || 0
  );

  return {
    originalX: window.scrollX || 0,
    originalY: window.scrollY || 0,
    pageWidth,
    pageHeight,
    viewportWidth: window.innerWidth || documentElement.clientWidth || pageWidth,
    viewportHeight: window.innerHeight || documentElement.clientHeight || pageHeight,
    title: document.title || ""
  };
}

async function scrollCaptureTab(tabId, scrollY) {
  const [result] = await api.scripting.executeScript({
    target: { tabId },
    func: scrollPageForCapture,
    args: [scrollY]
  });

  return result?.result || { scrollY };
}

function scrollPageForCapture(scrollY) {
  window.scrollTo(0, Math.max(0, Number(scrollY) || 0));

  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve({
          scrollX: window.scrollX || 0,
          scrollY: window.scrollY || 0
        });
      });
    });
  });
}

async function restoreCapture(tabId, originalX, originalY) {
  await api.scripting.executeScript({
    target: { tabId },
    func: restorePageAfterCapture,
    args: [originalX, originalY]
  });
}

function restorePageAfterCapture(originalX, originalY) {
  document.getElementById("browser-guard-web-capture-style")?.remove();
  window.scrollTo(Math.max(0, Number(originalX) || 0), Math.max(0, Number(originalY) || 0));
}

function normalizeCaptureMetrics(metrics) {
  if (!metrics || typeof metrics !== "object") return null;

  const viewportWidth = clampNumber(metrics.viewportWidth, 1, MAX_SCREENSHOT_DIMENSION);
  const viewportHeight = clampNumber(metrics.viewportHeight, 1, MAX_SCREENSHOT_DIMENSION);
  const pageHeight = clampNumber(metrics.pageHeight, 1, Number.MAX_SAFE_INTEGER);
  const pageWidth = clampNumber(metrics.pageWidth, viewportWidth, Number.MAX_SAFE_INTEGER);

  return {
    originalX: clampNumber(metrics.originalX, 0, Number.MAX_SAFE_INTEGER),
    originalY: clampNumber(metrics.originalY, 0, Number.MAX_SAFE_INTEGER),
    pageWidth,
    pageHeight,
    viewportWidth,
    viewportHeight,
    title: String(metrics.title || "")
  };
}

function buildCapturePositions(pageHeight, viewportHeight) {
  const maxScrollY = Math.max(0, Math.ceil(pageHeight - viewportHeight));
  const step = Math.max(1, Math.floor(viewportHeight));
  const positions = [];

  for (let scrollY = 0; scrollY < maxScrollY; scrollY += step) {
    positions.push(scrollY);
  }

  positions.push(maxScrollY);
  return [...new Set(positions)];
}

function getScreenshotOutputSize(metrics) {
  const width = Math.max(1, Math.round(metrics.viewportWidth));
  const height = Math.max(1, Math.round(metrics.pageHeight));
  const dimensionScale = Math.min(1, MAX_SCREENSHOT_DIMENSION / width, MAX_SCREENSHOT_DIMENSION / height);
  const pixelScale = Math.min(1, Math.sqrt(MAX_SCREENSHOT_PIXELS / (width * height)));
  const scale = Math.min(dimensionScale, pixelScale);

  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
    scale
  };
}

function drawCaptureSlice(context, image, metrics, output, scrollY) {
  const safeScrollY = clampNumber(scrollY, 0, Math.max(0, metrics.pageHeight - 1));
  const visibleHeight = Math.min(metrics.viewportHeight, Math.max(1, metrics.pageHeight - safeScrollY));
  const sourceScaleX = image.naturalWidth / metrics.viewportWidth;
  const sourceScaleY = image.naturalHeight / metrics.viewportHeight;
  const sourceWidth = Math.min(image.naturalWidth, Math.round(metrics.viewportWidth * sourceScaleX));
  const sourceHeight = Math.min(image.naturalHeight, Math.round(visibleHeight * sourceScaleY));
  const destinationY = Math.round(safeScrollY * output.scale);
  const destinationHeight = Math.min(output.height - destinationY, Math.ceil(visibleHeight * output.scale));

  if (destinationHeight <= 0) return;

  context.drawImage(
    image,
    0,
    0,
    sourceWidth,
    sourceHeight,
    0,
    destinationY,
    output.width,
    destinationHeight
  );
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unable to load captured screenshot slice."));
    image.src = src;
  });
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Unable to create screenshot PNG."));
      }
    }, "image/png");
  });
}

function buildScreenshotFilename(tab) {
  const host = getHostFromUrl(tab?.url) || "page";
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `Browser Guard Captures/${sanitizeDownloadSegment(host)}-${timestamp}.png`;
}

async function openScreenRecorder() {
  const recorderUrl = api.runtime.getURL("src/recorder/recorder.html");

  if (api?.windows?.create) {
    const recorderWindow = await api.windows.create({
      url: recorderUrl,
      type: "popup",
      width: 1040,
      height: 760,
      focused: true
    });

    return { result: { windowId: recorderWindow?.id } };
  }

  const tab = await api.tabs.create({ url: recorderUrl, active: true });
  return { result: { tabId: tab?.id } };
}

async function scanActivePageMedia() {
  if (!api?.scripting?.executeScript) {
    throw new Error("Media Saver requires the Chrome extension scripting API.");
  }

  const tab = await getCurrentTab();
  currentTabId = tab?.id || currentTabId;

  if (!tab?.id || !isNormalWebUrl(tab.url)) {
    throw new Error("Media Saver works on normal web pages.");
  }

  controls.mediaSummary.textContent = "Scanning active page...";
  const results = await api.scripting.executeScript({
    target: { tabId: tab.id },
    func: collectPageMedia
  });

  const pageResult = results?.[0]?.result || {};
  mediaCandidates = normalizeMediaCandidates(pageResult.candidates || [], tab.url);
  renderMediaCandidates(mediaCandidates, {
    streamingDetected: Boolean(pageResult.streamingDetected)
  });

  return { result: { mediaCandidates: mediaCandidates.length } };
}

function collectPageMedia() {
  const directMediaPattern = /\.(mp4|m4v|mov|webm|ogv|mp3|m4a|aac|wav|flac|ogg|oga)(?:[#?]|$)/i;
  const rawDirectMediaPattern =
    /https?:\/\/[^"'<>\\\s]+?\.(?:mp4|m4v|mov|webm|ogv|mp3|m4a|aac|wav|flac|ogg|oga)(?:[^"'<>\\\s]*)?/gi;
  const streamingMediaPattern = /\.(m3u8|mpd|m4s|ts)(?:[#?]|$)/i;
  const candidates = [];
  const seen = new Set();
  const visibleMediaIds = getVisibleMediaIds();
  let streamingDetected = false;

  const addCandidate = (url, label, source) => {
    if (!url || typeof url !== "string") return;

    const trimmedUrl = decodeUrlText(url).trim();
    if (!trimmedUrl) return;

    if (/^(blob|mediastream):/i.test(trimmedUrl) || streamingMediaPattern.test(trimmedUrl)) {
      streamingDetected = true;
      return;
    }

    if (!directMediaPattern.test(trimmedUrl)) return;

    let absoluteUrl;
    try {
      absoluteUrl = new URL(trimmedUrl, document.baseURI).href;
    } catch {
      return;
    }

    if (isNoisyXMediaUrl(absoluteUrl, visibleMediaIds)) return;
    if (seen.has(absoluteUrl)) return;

    seen.add(absoluteUrl);
    candidates.push({
      url: absoluteUrl,
      label: label || document.title || "Media file",
      source
    });
  };

  for (const media of document.querySelectorAll("video, audio")) {
    const tagName = media.tagName.toLowerCase();
    addCandidate(media.currentSrc, media.getAttribute("title") || media.getAttribute("aria-label"), tagName);
    addCandidate(media.src, media.getAttribute("title") || media.getAttribute("aria-label"), tagName);

    for (const source of media.querySelectorAll("source[src]")) {
      addCandidate(source.src || source.getAttribute("src"), source.getAttribute("title"), `${tagName} source`);
    }
  }

  for (const anchor of document.querySelectorAll("a[href]")) {
    addCandidate(anchor.href, anchor.textContent?.trim(), "link");
  }

  for (const entry of performance.getEntriesByType("resource")) {
    addCandidate(entry.name, "", "network");
  }

  for (const match of document.documentElement.innerHTML.matchAll(rawDirectMediaPattern)) {
    addCandidate(match[0], "", "page source");
  }

  for (const meta of document.querySelectorAll(
    'meta[property="og:video"], meta[property="og:video:url"], meta[property="og:video:secure_url"], meta[property="og:audio"], meta[name="twitter:player:stream"]'
  )) {
    addCandidate(meta.content, meta.getAttribute("property") || meta.getAttribute("name"), "metadata");
  }

  for (const candidate of globalThis.browserGuardXMedia?.getAllCandidates?.() || []) {
    addCandidate(candidate.url, candidate.label, "x-api");
  }

  return { candidates, streamingDetected };

  function decodeUrlText(value) {
    const textarea = document.createElement("textarea");
    textarea.innerHTML = String(value || "")
      .replace(/\\u002f/gi, "/")
      .replace(/\\\//g, "/");
    return textarea.value;
  }

  function getVisibleMediaIds() {
    const ids = new Set();
    const mediaIdPattern =
      /\/(?:amplify_video_thumb|amplify_video|ext_tw_video_thumb|ext_tw_video|tweet_video_thumb|tweet_video)\/(\d+)/i;

    for (const media of document.querySelectorAll("video, audio")) {
      for (const value of [media.currentSrc, media.src, media.poster]) {
        const match = mediaIdPattern.exec(value || "");
        if (match) ids.add(match[1]);
      }

      for (const source of media.querySelectorAll("source[src]")) {
        const match = mediaIdPattern.exec(source.src || source.getAttribute("src") || "");
        if (match) ids.add(match[1]);
      }
    }

    for (const image of document.querySelectorAll("img[src]")) {
      const match = mediaIdPattern.exec(image.src || "");
      if (match) ids.add(match[1]);
    }

    return ids;
  }

  function isNoisyXMediaUrl(value, mediaIds) {
    let parsedUrl;
    try {
      parsedUrl = new URL(value);
    } catch {
      return false;
    }

    const hostname = parsedUrl.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = parsedUrl.pathname;
    const isXMediaHost = hostname === "video.twimg.com" || hostname === "abs.twimg.com";

    if (!isXMediaHost) return false;

    if (/\/aud\/mp4a\//i.test(pathname)) return true;
    if (/\/vid\/avc1\/\d+\/\d+\//i.test(pathname)) return true;

    if (mediaIds.size === 0) return false;
    return ![...mediaIds].some((mediaId) => pathname.includes(`/${mediaId}/`));
  }
}

function normalizeMediaCandidates(candidates, pageUrl) {
  const normalizedCandidates = [];
  const seen = new Set();

  if (isDirectMediaUrl(pageUrl)) {
    normalizedCandidates.push(createMediaCandidate({ url: pageUrl, label: "Current tab", source: "page" }, pageUrl));
    seen.add(pageUrl);
  }

  for (const candidate of candidates) {
    const normalized = createMediaCandidate(candidate, pageUrl);
    if (!normalized || seen.has(normalized.url)) continue;

    seen.add(normalized.url);
    normalizedCandidates.push(normalized);
  }

  return normalizedCandidates.slice(0, 12);
}

function createMediaCandidate(candidate, pageUrl) {
  const absoluteUrl = toAbsoluteHttpUrl(candidate?.url, pageUrl);
  if (!absoluteUrl || !isDirectMediaUrl(absoluteUrl)) return null;

  const extension = getUrlExtension(absoluteUrl);
  const kind = DIRECT_MEDIA_EXTENSIONS.get(extension) || "media";
  const urlFileName = getFileNameFromUrl(absoluteUrl);

  return {
    url: absoluteUrl,
    kind,
    extension,
    label: truncateText(getMediaCandidateLabel(candidate, absoluteUrl, kind, urlFileName), 64),
    source: candidate.source || "page"
  };
}

function renderMediaCandidates(candidates, state = {}) {
  controls.mediaResults.textContent = "";

  if (candidates.length === 0) {
    controls.mediaSummary.textContent = state.streamingDetected
      ? "Streaming media found, but no direct file links."
      : "No direct media files found.";
    appendMediaNotice("Media Saver only handles normal direct video or audio files.");
    return;
  }

  controls.mediaSummary.textContent = `${candidates.length} direct media file${pluralize(candidates.length)} found.`;

  candidates.forEach((candidate, index) => {
    const item = document.createElement("div");
    item.className = "media-item";

    const copy = document.createElement("div");
    copy.className = "media-copy";

    const title = document.createElement("strong");
    title.textContent = candidate.label;

    const detail = document.createElement("small");
    detail.textContent = `${capitalize(candidate.kind)} ${candidate.extension.slice(1).toUpperCase()} | ${
      new URL(candidate.url).hostname
    }`;

    const button = document.createElement("button");
    button.className = "secondary-button media-download-button";
    button.type = "button";
    button.textContent = "Download";
    button.addEventListener("click", () => {
      runAction("Download started.", () => downloadMediaCandidate(index));
    });

    copy.append(title, detail);
    item.append(copy, button);
    controls.mediaResults.append(item);
  });
}

function appendMediaNotice(text) {
  const notice = document.createElement("p");
  notice.className = "muted media-notice";
  notice.textContent = text;
  controls.mediaResults.append(notice);
}

async function downloadMediaCandidate(index) {
  if (!api?.downloads?.download) {
    throw new Error("Media Saver requires the Chrome downloads permission.");
  }

  const candidate = mediaCandidates[index];
  if (!candidate || !isDirectMediaUrl(candidate.url)) {
    throw new Error("This media file is not downloadable by Browser Guard.");
  }

  const downloadId = await api.downloads.download({
    url: candidate.url,
    filename: buildMediaFilename(candidate),
    conflictAction: "uniquify",
    saveAs: true
  });

  return { result: { downloadId } };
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
  controls.captureSummary.textContent = "Web Capture activates after loading the extension.";
  controls.recorderSummary.textContent = "Screen Recorder activates after loading the extension.";
  controls.mediaSummary.textContent = "Media Saver activates after loading the extension.";
  appendMediaNotice("Load as an unpacked extension to scan direct media files.");
  controls.focusSummary.textContent = "Focus blocking activates after loading the extension.";
  controls.duplicateSummary.textContent = "Load as an unpacked extension to use Chrome tab controls.";
  controls.toast.textContent = "Extension APIs unavailable in this preview.";
}

function hasExtensionApi() {
  return Boolean(api?.runtime?.sendMessage && api?.tabs?.query);
}

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

function getHostFromUrl(value) {
  try {
    return new URL(value).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function sleep(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

function isNormalWebUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function isDirectMediaUrl(value) {
  const extension = getUrlExtension(value);
  return DIRECT_MEDIA_EXTENSIONS.has(extension) && !STREAMING_MEDIA_EXTENSIONS.has(extension);
}

function toAbsoluteHttpUrl(value, baseUrl) {
  if (!value || typeof value !== "string") return "";

  try {
    const url = new URL(value, baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.href;
  } catch {
    return "";
  }
}

function getUrlExtension(value) {
  try {
    const pathname = new URL(value).pathname.toLowerCase();
    const match = pathname.match(/\.[a-z0-9]{2,5}$/);
    return match?.[0] || "";
  } catch {
    return "";
  }
}

function getFileNameFromUrl(value) {
  try {
    const rawName = new URL(value).pathname.split("/").pop() || "";
    return decodeURIComponent(rawName);
  } catch {
    return "";
  }
}

function getMediaCandidateLabel(candidate, url, kind, urlFileName) {
  const xVideoLabel = getXVideoLabel(url);
  if (xVideoLabel) return xVideoLabel;

  return candidate.label || urlFileName || `${kind} file`;
}

function getXVideoLabel(value) {
  try {
    const parsedUrl = new URL(value);
    if (parsedUrl.hostname.toLowerCase() !== "video.twimg.com") return "";

    const resolution = parsedUrl.pathname.match(/\/(\d+x\d+)\//i)?.[1];
    if (/\/vid\/avc1\//i.test(parsedUrl.pathname)) {
      return resolution ? `X video ${resolution}` : "X video";
    }

    if (/\/tweet_video\//i.test(parsedUrl.pathname)) {
      return "X video";
    }

    return "";
  } catch {
    return "";
  }
}

function buildMediaFilename(candidate) {
  const extension = candidate.extension || ".mp4";
  const urlFileName = getFileNameFromUrl(candidate.url);
  const fallbackName = `${candidate.label || "media"}${extension}`;
  let fileName = urlFileName || fallbackName;

  if (!fileName.toLowerCase().endsWith(extension)) {
    fileName = `${fileName}${extension}`;
  }

  fileName = sanitizeDownloadSegment(fileName) || `media${extension}`;
  if (fileName.length > 150) {
    fileName = `${fileName.slice(0, 150 - extension.length)}${extension}`;
  }

  return `Browser Guard Media/${fileName}`;
}

function sanitizeDownloadSegment(value) {
  return String(value || "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim();
}

function capitalize(value) {
  const text = String(value || "");
  return text ? `${text[0].toUpperCase()}${text.slice(1)}` : "";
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
