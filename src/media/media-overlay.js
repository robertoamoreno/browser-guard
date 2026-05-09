"use strict";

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
const OVERLAY_CLASS = "browser-guard-media-overlay";
const DOWNLOAD_BUTTON_CLASS = "browser-guard-media-download";
const MENU_TOGGLE_CLASS = "browser-guard-media-menu-toggle";
const MENU_CLASS = "browser-guard-media-menu";
const SCAN_DELAY_MS = 350;
const SCAN_INTERVAL_MS = 1800;
const MIN_VIDEO_WIDTH = 160;
const MIN_VIDEO_HEIGHT = 90;

const overlays = new Map();
let scanTimer = null;
let positionTimer = null;

initMediaOverlay();

function initMediaOverlay() {
  scheduleOverlayScan(250);

  const observer = new MutationObserver(() => {
    scheduleOverlayScan();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src", "poster"]
  });

  window.addEventListener("scroll", scheduleOverlayPositionUpdate, { passive: true });
  window.addEventListener("resize", scheduleOverlayPositionUpdate);
  window.addEventListener("browserGuardXMediaUpdated", () => scheduleOverlayScan(80));
  document.addEventListener("click", (event) => {
    if (event.target?.closest?.(`.${OVERLAY_CLASS}`)) return;
    closeOpenMenus();
  }, true);
  window.setInterval(() => scheduleOverlayScan(), SCAN_INTERVAL_MS);
}

function scheduleOverlayScan(delay = SCAN_DELAY_MS) {
  window.clearTimeout(scanTimer);
  scanTimer = window.setTimeout(refreshMediaOverlays, delay);
}

function refreshMediaOverlays() {
  const videos = [...document.querySelectorAll("video")].filter(isUsableVideoElement);
  const genericCandidates = normalizeMediaCandidates(collectPageMedia().candidates, location.href);

  for (const [video, overlay] of overlays) {
    if (!document.contains(video) || !videos.includes(video)) {
      overlay.remove();
      overlays.delete(video);
    }
  }

  for (const video of videos) {
    const candidates = mergeMediaCandidates(getXMediaCandidatesForVideo(video), genericCandidates);
    const videoCandidates = chooseCandidatesForVideo(video, candidates);
    if (videoCandidates.length === 0) {
      removeOverlay(video);
      continue;
    }

    upsertOverlay(video, videoCandidates);
  }

  updateOverlayPositions();
}

function isUsableVideoElement(video) {
  if (!video || !(video instanceof HTMLVideoElement)) return false;

  const rect = video.getBoundingClientRect();
  return rect.width >= MIN_VIDEO_WIDTH && rect.height >= MIN_VIDEO_HEIGHT;
}

function chooseCandidatesForVideo(video, candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];

  const mediaIds = getMediaIdsFromElement(video);
  let scopedCandidates = [];

  if (mediaIds.size > 0) {
    scopedCandidates = candidates.filter((candidate) => {
      return [...mediaIds].some((mediaId) => candidate.url.includes(`/${mediaId}/`));
    });
  }

  if (scopedCandidates.length === 0 && isDirectMediaUrl(video.currentSrc)) {
    scopedCandidates = normalizeMediaCandidates(
      [{ url: video.currentSrc, label: video.title || "Video", source: "video" }],
      location.href
    );
  }

  if (scopedCandidates.length === 0 && candidates.length === 1) {
    scopedCandidates = candidates;
  }

  return scopedCandidates
    .filter((candidate) => candidate.kind === "video")
    .sort((a, b) => getCandidateScore(b) - getCandidateScore(a));
}

function getCandidateScore(candidate) {
  const resolution = getResolutionFromUrl(candidate.url);
  let score = resolution.width * resolution.height;

  if (/\/vid\//i.test(candidate.url)) score += 100000000;
  if (/\/aud\//i.test(candidate.url)) score -= 100000000;
  if (candidate.extension === ".mp4") score += 1000000;
  if (candidate.source === "video" || candidate.source === "video source") score += 500000;
  if (candidate.source === "x-api") score += 2000000;
  if (candidate.source === "page source") score += 250000;

  return score;
}

function upsertOverlay(video, candidates) {
  const candidate = candidates[0];
  let overlay = overlays.get(video);
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = OVERLAY_CLASS;

    const downloadButton = document.createElement("button");
    downloadButton.className = DOWNLOAD_BUTTON_CLASS;
    downloadButton.type = "button";
    downloadButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      downloadOverlayCandidate(overlay, video);
    });

    const menuToggle = document.createElement("button");
    menuToggle.className = MENU_TOGGLE_CLASS;
    menuToggle.type = "button";
    menuToggle.title = "Choose quality";
    menuToggle.textContent = "Quality";
    menuToggle.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleOverlayMenu(overlay);
    });

    const menu = document.createElement("div");
    menu.className = MENU_CLASS;
    menu.hidden = true;

    overlay.append(downloadButton, menuToggle, menu);
    document.documentElement.append(overlay);
    overlays.set(video, overlay);
  }

  overlay.browserGuardCandidate = candidate;
  overlay.browserGuardCandidates = candidates;
  overlay.dataset.state = "";
  overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).textContent = getOverlayLabel(candidate);
  overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).title = `Download ${candidate.label}`;
  renderQualityMenu(overlay, candidates);
}

function getOverlayLabel(candidate) {
  const resolution = getResolutionFromUrl(candidate.url);
  return resolution.width > 0 && resolution.height > 0 ? `Download ${resolution.width}x${resolution.height}` : "Download";
}

async function downloadOverlayCandidate(overlay, video) {
  const genericCandidates = normalizeMediaCandidates(collectPageMedia().candidates, location.href);
  const candidate =
    overlay.browserGuardCandidate ||
    chooseCandidatesForVideo(video, mergeMediaCandidates(getXMediaCandidatesForVideo(video), genericCandidates))[0];
  if (!candidate) return;

  overlay.dataset.state = "saving";
  overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).textContent = "Saving...";
  closeOverlayMenu(overlay);

  try {
    const response = await sendRuntimeMessage({
      type: "download-media-url",
      media: {
        url: candidate.url,
        label: candidate.label,
        extension: candidate.extension
      }
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Unable to download media.");
    }

    overlay.dataset.state = "saved";
    overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).textContent = "Saved";
    window.setTimeout(() => {
      if (document.contains(overlay)) {
        overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).textContent = getOverlayLabel(candidate);
        overlay.dataset.state = "";
      }
    }, 1400);
  } catch (error) {
    overlay.dataset.state = "error";
    overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).textContent = "Error";
    overlay.title = error.message || "Unable to download media.";
    window.setTimeout(() => {
      if (document.contains(overlay)) {
        overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).textContent = getOverlayLabel(candidate);
        overlay.dataset.state = "";
      }
    }, 1800);
  }
}

function renderQualityMenu(overlay, candidates) {
  const menuToggle = overlay.querySelector(`.${MENU_TOGGLE_CLASS}`);
  const menu = overlay.querySelector(`.${MENU_CLASS}`);
  menu.textContent = "";

  if (candidates.length <= 1) {
    menu.hidden = true;
    menuToggle.hidden = true;
    return;
  }

  menuToggle.hidden = false;

  for (const candidate of candidates.slice(0, 6)) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = getQualityLabel(candidate);
    item.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      overlay.browserGuardCandidate = candidate;
      overlay.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`).textContent = getOverlayLabel(candidate);
      closeOverlayMenu(overlay);
      downloadOverlayCandidate(overlay, null);
    });
    menu.append(item);
  }
}

function getQualityLabel(candidate) {
  const resolution = getResolutionFromUrl(candidate.url);
  if (resolution.width > 0 && resolution.height > 0) {
    return `${resolution.width}x${resolution.height}`;
  }

  if (candidate.bitrate > 0) {
    return `${Math.round(candidate.bitrate / 1000)}kbps`;
  }

  return candidate.label || "Video";
}

function toggleOverlayMenu(overlay) {
  const menu = overlay.querySelector(`.${MENU_CLASS}`);
  const shouldShow = menu.hidden;
  closeOpenMenus();
  menu.hidden = !shouldShow;
}

function closeOverlayMenu(overlay) {
  overlay.querySelector(`.${MENU_CLASS}`).hidden = true;
}

function closeOpenMenus() {
  for (const overlay of overlays.values()) {
    closeOverlayMenu(overlay);
  }
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve(response);
    });
  });
}

function scheduleOverlayPositionUpdate() {
  if (positionTimer) return;

  positionTimer = window.requestAnimationFrame(() => {
    positionTimer = null;
    updateOverlayPositions();
  });
}

function updateOverlayPositions() {
  for (const [video, overlay] of overlays) {
    const rect = video.getBoundingClientRect();
    const isVisible =
      rect.width >= MIN_VIDEO_WIDTH &&
      rect.height >= MIN_VIDEO_HEIGHT &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth;

    if (!isVisible) {
      overlay.style.display = "none";
      continue;
    }

    overlay.style.display = "inline-flex";
    const overlayWidth = overlay.offsetWidth || 116;
    const left = Math.max(8, Math.min(window.innerWidth - overlayWidth - 8, rect.right - overlayWidth - 10));
    const top = Math.max(8, Math.min(window.innerHeight - 42, rect.top + 10));
    overlay.style.left = `${left}px`;
    overlay.style.top = `${top}px`;
  }
}

function removeOverlay(video) {
  const overlay = overlays.get(video);
  if (overlay) {
    overlay.remove();
    overlays.delete(video);
  }
}

function getXMediaCandidatesForVideo(video) {
  try {
    const candidates = globalThis.browserGuardXMedia?.getCandidatesForElement?.(video);
    return normalizeXMediaCandidates(candidates);
  } catch {
    return [];
  }
}

function normalizeXMediaCandidates(candidates) {
  return (Array.isArray(candidates) ? candidates : [])
    .map((candidate) => {
      const absoluteUrl = toAbsoluteHttpUrl(candidate?.url, location.href);
      if (!absoluteUrl || !isDirectMediaUrl(absoluteUrl)) return null;

      const resolution = getResolutionFromUrl(absoluteUrl);
      return {
        url: absoluteUrl,
        kind: "video",
        extension: ".mp4",
        label: truncateText(candidate.label || getXVideoLabel(absoluteUrl) || "X video", 64),
        source: "x-api",
        width: Number(candidate.width) || resolution.width,
        height: Number(candidate.height) || resolution.height,
        bitrate: Number(candidate.bitrate) || 0,
        mediaId: String(candidate.mediaId || "")
      };
    })
    .filter(Boolean);
}

function mergeMediaCandidates(...candidateGroups) {
  const mergedCandidates = [];
  const seen = new Set();

  for (const candidates of candidateGroups) {
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      if (!candidate?.url || seen.has(candidate.url)) continue;
      seen.add(candidate.url);
      mergedCandidates.push(candidate);
    }
  }

  return mergedCandidates;
}

function collectPageMedia() {
  const directMediaPattern = /\.(mp4|m4v|mov|webm|ogv|mp3|m4a|aac|wav|flac|ogg|oga)(?:[#?]|$)/i;
  const rawDirectMediaPattern =
    /https?:\/\/[^"'<>\\\s]+?\.(?:mp4|m4v|mov|webm|ogv|mp3|m4a|aac|wav|flac|ogg|oga)(?:[^"'<>\\\s]*)?/gi;
  const streamingMediaPattern = /\.(m3u8|mpd|m4s|ts)(?:[#?]|$)/i;
  const candidates = [];
  const seen = new Set();
  const visibleMediaIds = getVisibleMediaIds();

  const addCandidate = (url, label, source) => {
    if (!url || typeof url !== "string") return;

    const trimmedUrl = decodeUrlText(url).trim();
    if (!trimmedUrl || /^(blob|mediastream):/i.test(trimmedUrl) || streamingMediaPattern.test(trimmedUrl)) return;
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

  return { candidates };
}

function normalizeMediaCandidates(candidates, pageUrl) {
  const normalizedCandidates = [];
  const seen = new Set();

  if (isDirectMediaUrl(pageUrl)) {
    normalizedCandidates.push(createMediaCandidate({ url: pageUrl, label: "Current tab", source: "page" }, pageUrl));
    seen.add(pageUrl);
  }

  for (const candidate of candidates || []) {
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

function getVisibleMediaIds() {
  const ids = new Set();

  for (const media of document.querySelectorAll("video, audio")) {
    for (const mediaId of getMediaIdsFromElement(media)) {
      ids.add(mediaId);
    }
  }

  for (const image of document.querySelectorAll("img[src]")) {
    for (const mediaId of getMediaIdsFromValue(image.src)) {
      ids.add(mediaId);
    }
  }

  return ids;
}

function getMediaIdsFromElement(element) {
  const ids = new Set();
  if (!element) return ids;

  for (const value of [element.currentSrc, element.src, element.poster]) {
    for (const mediaId of getMediaIdsFromValue(value)) {
      ids.add(mediaId);
    }
  }

  for (const source of element.querySelectorAll?.("source[src]") || []) {
    for (const mediaId of getMediaIdsFromValue(source.src || source.getAttribute("src") || "")) {
      ids.add(mediaId);
    }
  }

  const article = element.closest?.("article");
  for (const image of article?.querySelectorAll?.("img[src]") || []) {
    for (const mediaId of getMediaIdsFromValue(image.src || "")) {
      ids.add(mediaId);
    }
  }

  return ids;
}

function getMediaIdsFromValue(value) {
  const ids = [];
  const mediaIdPattern =
    /\/(?:amplify_video_thumb|amplify_video|ext_tw_video_thumb|ext_tw_video|tweet_video_thumb|tweet_video)\/(\d+)/gi;

  for (const match of String(value || "").matchAll(mediaIdPattern)) {
    ids.push(match[1]);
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

function decodeUrlText(value) {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = String(value || "")
    .replace(/\\u002f/gi, "/")
    .replace(/\\\//g, "/");
  return textarea.value;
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

function getResolutionFromUrl(value) {
  try {
    const match = new URL(value).pathname.match(/\/(\d+)x(\d+)\//);
    return {
      width: Number(match?.[1] || 0),
      height: Number(match?.[2] || 0)
    };
  } catch {
    return { width: 0, height: 0 };
  }
}

function truncateText(value, maxLength) {
  const text = String(value || "");
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}...` : text;
}
