"use strict";

(() => {
  const X_HOST_PATTERN = /(^|\.)x\.com$|(^|\.)twitter\.com$/i;
  const MESSAGE_SOURCE = "browser-guard-x-media-bridge";
  const STORE_LIMIT = 120;

  if (!X_HOST_PATTERN.test(location.hostname)) return;
  if (globalThis.browserGuardXMedia) return;

  const records = new Map();

  globalThis.browserGuardXMedia = {
    getCandidatesForElement,
    getAllCandidates,
    getRecordCount: () => records.size
  };

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const message = event.data;
    if (!message || message.source !== MESSAGE_SOURCE || message.type !== "media-records") return;

    const changed = mergeRecords(message.records);
    if (changed) {
      window.dispatchEvent(new CustomEvent("browserGuardXMediaUpdated"));
    }
  });

  injectBridge();

  function injectBridge() {
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("src/media/x-media-bridge.js");
    script.async = false;

    const target = document.documentElement || document.head;
    if (target) {
      target.append(script);
      script.addEventListener("load", () => script.remove(), { once: true });
      script.addEventListener("error", () => script.remove(), { once: true });
    } else {
      document.addEventListener("DOMContentLoaded", injectBridge, { once: true });
    }
  }

  function mergeRecords(incomingRecords) {
    let changed = false;

    for (const rawRecord of Array.isArray(incomingRecords) ? incomingRecords : []) {
      const record = normalizeRecord(rawRecord);
      if (!record) continue;

      records.set(record.key, record);
      changed = true;
    }

    pruneRecords();
    return changed;
  }

  function normalizeRecord(record) {
    if (!record || typeof record !== "object") return null;

    const variants = normalizeVariants(record.variants);
    if (variants.length === 0) return null;

    const id = sanitizeToken(record.id);
    const mediaKey = sanitizeToken(record.mediaKey);
    const posterUrl = toHttpUrl(record.posterUrl);
    const key = sanitizeToken(record.key) || id || mediaKey || posterUrl || variants[0].url;

    if (!key) return null;

    return {
      key,
      id,
      mediaKey,
      posterUrl,
      variants,
      updatedAt: Date.now()
    };
  }

  function normalizeVariants(variants) {
    const seen = new Set();
    return (Array.isArray(variants) ? variants : [])
      .map((variant) => {
        const url = toHttpUrl(variant?.url);
        if (!url || seen.has(url) || !/\.mp4(?:[?#]|$)/i.test(url)) return null;
        seen.add(url);

        const resolution = getResolutionFromUrl(url);
        return {
          url,
          bitrate: Number(variant.bitrate) || 0,
          width: Number(variant.width) || resolution.width,
          height: Number(variant.height) || resolution.height
        };
      })
      .filter(Boolean)
      .sort((a, b) => getVariantScore(b) - getVariantScore(a));
  }

  function getCandidatesForElement(element) {
    const mediaIds = getMediaIdsFromElement(element);
    if (mediaIds.size === 0) return [];

    const matches = [...records.values()].filter((record) => recordMatchesIds(record, mediaIds));
    return recordsToCandidates(matches);
  }

  function getAllCandidates() {
    return recordsToCandidates([...records.values()]);
  }

  function recordsToCandidates(mediaRecords) {
    const candidates = [];

    for (const record of mediaRecords) {
      for (const variant of record.variants) {
        candidates.push({
          url: variant.url,
          kind: "video",
          extension: ".mp4",
          label: getVariantLabel(variant),
          source: "x-api",
          width: variant.width,
          height: variant.height,
          bitrate: variant.bitrate,
          mediaId: record.id || record.mediaKey || record.key
        });
      }
    }

    return candidates;
  }

  function recordMatchesIds(record, mediaIds) {
    for (const mediaId of mediaIds) {
      if (record.id === mediaId) return true;
      if (record.mediaKey && record.mediaKey.endsWith(`_${mediaId}`)) return true;
      if (record.key === mediaId || record.key.endsWith(`_${mediaId}`)) return true;
      if (record.posterUrl.includes(`/${mediaId}/`)) return true;
      if (record.variants.some((variant) => variant.url.includes(`/${mediaId}/`))) return true;
    }

    return false;
  }

  function getMediaIdsFromElement(element) {
    const ids = new Set();
    if (!element) return ids;

    for (const value of [element.currentSrc, element.src, element.poster]) {
      addMediaIds(ids, value);
    }

    for (const source of element.querySelectorAll?.("source[src]") || []) {
      addMediaIds(ids, source.src || source.getAttribute("src"));
    }

    const article = element.closest?.("article");
    for (const image of article?.querySelectorAll?.("img[src]") || []) {
      addMediaIds(ids, image.src || image.getAttribute("src"));
    }

    return ids;
  }

  function addMediaIds(ids, value) {
    const pattern =
      /\/(?:amplify_video_thumb|amplify_video|ext_tw_video_thumb|ext_tw_video|tweet_video_thumb|tweet_video)\/(\d+)/gi;

    for (const match of String(value || "").matchAll(pattern)) {
      ids.add(match[1]);
    }
  }

  function getVariantLabel(variant) {
    if (variant.width > 0 && variant.height > 0) {
      return `X video ${variant.width}x${variant.height}`;
    }

    if (variant.bitrate > 0) {
      return `X video ${Math.round(variant.bitrate / 1000)}kbps`;
    }

    return "X video";
  }

  function pruneRecords() {
    if (records.size <= STORE_LIMIT) return;

    const orderedRecords = [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    records.clear();
    for (const record of orderedRecords.slice(0, STORE_LIMIT)) {
      records.set(record.key, record);
    }
  }

  function getVariantScore(variant) {
    return variant.bitrate + variant.width * variant.height;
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

  function sanitizeToken(value) {
    return String(value || "")
      .replace(/[^\w.-]/g, "")
      .slice(0, 120);
  }

  function toHttpUrl(value) {
    if (!value || typeof value !== "string") return "";

    try {
      const url = new URL(value, location.href);
      if (!["http:", "https:"].includes(url.protocol)) return "";
      return url.href;
    } catch {
      return "";
    }
  }
})();
