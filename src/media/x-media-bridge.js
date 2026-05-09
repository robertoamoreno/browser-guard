"use strict";

(() => {
  if (window.__browserGuardXMediaBridgeLoaded) return;
  window.__browserGuardXMediaBridgeLoaded = true;

  const MESSAGE_SOURCE = "browser-guard-x-media-bridge";
  const INTERESTING_ENDPOINT_PATTERN = /(api\.)?(twitter|x)\.com\/(i\/api\/)?(2|graphql|1\.1)\//i;
  const MEDIA_HINT_PATTERN = /(extended_entities|video_info|media_url_https|unified_card|\.mp4\?)/i;

  const nativeFetch = window.fetch;
  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function open(method, url) {
    this.__browserGuardRequestUrl = normalizeRequestUrl(url);
    return nativeOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function send() {
    this.addEventListener("loadend", () => {
      if (!shouldInspectResponse(this.__browserGuardRequestUrl, this.status)) return;

      try {
        inspectResponseText(this.__browserGuardRequestUrl, this.responseText);
      } catch {}
    });

    return nativeSend.apply(this, arguments);
  };

  if (typeof nativeFetch === "function") {
    window.fetch = async function fetch(input, init) {
      const response = await nativeFetch.apply(this, arguments);
      const requestUrl = normalizeRequestUrl(input);

      if (shouldInspectResponse(requestUrl, response.status)) {
        response
          .clone()
          .text()
          .then((text) => inspectResponseText(requestUrl, text))
          .catch(() => {});
      }

      return response;
    };
  }

  function shouldInspectResponse(url, status) {
    return Boolean(url && status >= 200 && status < 300 && INTERESTING_ENDPOINT_PATTERN.test(url));
  }

  function inspectResponseText(_url, text) {
    if (!text || typeof text !== "string" || !MEDIA_HINT_PATTERN.test(text)) return;

    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return;
    }

    const records = extractMediaRecords(payload);
    if (records.length === 0) return;

    window.postMessage(
      {
        source: MESSAGE_SOURCE,
        type: "media-records",
        records
      },
      window.location.origin
    );
  }

  function extractMediaRecords(payload) {
    const mediaRecords = [];
    const seen = new Set();
    const visited = new WeakSet();

    visit(payload);
    return mediaRecords;

    function visit(value) {
      if (!value || typeof value !== "object") return;
      if (visited.has(value)) return;
      visited.add(value);

      if (Array.isArray(value)) {
        for (const item of value) visit(item);
        return;
      }

      const record = createMediaRecord(value);
      if (record && !seen.has(record.key)) {
        seen.add(record.key);
        mediaRecords.push(record);
      }

      for (const child of Object.values(value)) {
        if (typeof child === "string" && child.startsWith("{") && child.includes("media_entities")) {
          try {
            visit(JSON.parse(child));
          } catch {}
        } else {
          visit(child);
        }
      }
    }
  }

  function createMediaRecord(value) {
    if (!value || typeof value !== "object") return null;

    const variants = normalizeVariants(value.video_info?.variants);
    const type = String(value.type || value.media_type || "").toLowerCase();
    const posterUrl = normalizeUrl(value.media_url_https || value.media_url || value.thumbnail_url || "");
    const mediaId = String(value.id_str || value.id || extractMediaId(posterUrl) || extractMediaId(variants[0]?.url) || "");
    const mediaKey = String(value.media_key || "");

    if (variants.length === 0 || !["video", "animated_gif"].includes(type)) return null;

    const key = mediaId || mediaKey || posterUrl || variants[0].url;
    if (!key) return null;

    return {
      key,
      id: mediaId,
      mediaKey,
      type,
      posterUrl,
      variants
    };
  }

  function normalizeVariants(variants) {
    if (!Array.isArray(variants)) return [];

    const seen = new Set();
    return variants
      .map((variant) => {
        const url = normalizeUrl(variant?.url || "");
        if (!url || seen.has(url)) return null;
        seen.add(url);

        const contentType = String(variant.content_type || "").toLowerCase();
        if (contentType && !contentType.includes("mp4")) return null;
        if (!/\.mp4(?:[?#]|$)/i.test(url)) return null;

        const resolution = getResolutionFromUrl(url);
        return {
          url,
          bitrate: Number(variant.bitrate) || 0,
          width: resolution.width,
          height: resolution.height
        };
      })
      .filter(Boolean)
      .sort((a, b) => getVariantScore(b) - getVariantScore(a));
  }

  function getVariantScore(variant) {
    return variant.bitrate + variant.width * variant.height;
  }

  function normalizeRequestUrl(input) {
    if (typeof input === "string") return input;
    if (input instanceof URL) return input.href;
    if (input instanceof Request) return input.url;
    return "";
  }

  function normalizeUrl(value) {
    if (!value || typeof value !== "string") return "";

    try {
      return new URL(value, window.location.href).href;
    } catch {
      return "";
    }
  }

  function extractMediaId(value) {
    const match = String(value || "").match(
      /\/(?:amplify_video_thumb|amplify_video|ext_tw_video_thumb|ext_tw_video|tweet_video_thumb|tweet_video)\/(\d+)/i
    );
    return match?.[1] || "";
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
})();
