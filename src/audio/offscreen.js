"use strict";

const DEFAULT_PROFILE = {
  enabled: false,
  volume: 100,
  bass: 0
};
const captures = new Map();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== "offscreen-audio") return false;

  handleAudioMessage(message)
    .then((payload) => sendResponse({ ok: true, ...payload }))
    .catch((error) => sendResponse({ ok: false, error: error.message || "Unable to process tab audio." }));

  return true;
});

async function handleAudioMessage(message) {
  switch (message.type) {
    case "start-tab-audio":
      return startTabAudio(message.tabId, message.streamId, message.profile);
    case "update-audio-profile":
      return updateTabAudio(message.tabId, message.profile);
    case "stop-tab-audio":
      return stopTabAudio(message.tabId);
    default:
      throw new Error("Unknown audio message.");
  }
}

async function startTabAudio(tabId, streamId, profile) {
  const normalizedTabId = normalizeTabId(tabId);
  if (!streamId) {
    throw new Error("Missing captured audio stream.");
  }

  await stopTabAudio(normalizedTabId);

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId
      }
    },
    video: false
  });
  const AudioContextConstructor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContextConstructor) {
    throw new Error("Web Audio is unavailable.");
  }

  const audioContext = new AudioContextConstructor();
  const source = audioContext.createMediaStreamSource(stream);
  const bassFilter = audioContext.createBiquadFilter();
  const gain = audioContext.createGain();

  bassFilter.type = "lowshelf";
  bassFilter.frequency.value = 180;
  source.connect(bassFilter);
  bassFilter.connect(gain);
  gain.connect(audioContext.destination);

  const capture = { audioContext, bassFilter, gain, source, stream };
  captures.set(normalizedTabId, capture);
  applyProfile(capture, profile);
  await resumeContext(audioContext);

  return { tabId: normalizedTabId, captured: true, remaining: captures.size };
}

async function updateTabAudio(tabId, profile) {
  const normalizedTabId = normalizeTabId(tabId);
  const capture = captures.get(normalizedTabId);
  if (!capture) {
    throw new Error("No captured tab audio.");
  }

  applyProfile(capture, profile);
  await resumeContext(capture.audioContext);
  return { tabId: normalizedTabId, captured: true, remaining: captures.size };
}

async function stopTabAudio(tabId) {
  const normalizedTabId = normalizeTabId(tabId);
  const capture = captures.get(normalizedTabId);
  if (!capture) {
    return { tabId: normalizedTabId, stopped: false, remaining: captures.size };
  }

  captures.delete(normalizedTabId);
  disconnectNode(capture.source);
  disconnectNode(capture.bassFilter);
  disconnectNode(capture.gain);

  for (const track of capture.stream.getTracks()) {
    track.stop();
  }

  if (capture.audioContext.state !== "closed") {
    await capture.audioContext.close();
  }

  return { tabId: normalizedTabId, stopped: true, remaining: captures.size };
}

function applyProfile(capture, profile) {
  const normalizedProfile = normalizeProfile(profile);
  const targetVolume = normalizedProfile.enabled ? normalizedProfile.volume / 100 : 1;
  const targetBass = normalizedProfile.enabled ? normalizedProfile.bass : 0;
  const now = capture.audioContext.currentTime;

  capture.gain.gain.cancelScheduledValues(now);
  capture.gain.gain.setTargetAtTime(targetVolume, now, 0.015);
  capture.bassFilter.gain.cancelScheduledValues(now);
  capture.bassFilter.gain.setTargetAtTime(targetBass, now, 0.015);
}

async function resumeContext(audioContext) {
  if (audioContext.state === "suspended") {
    await audioContext.resume();
  }
}

function disconnectNode(node) {
  try {
    node.disconnect();
  } catch {
    // Already disconnected.
  }
}

function normalizeTabId(tabId) {
  const normalizedTabId = Number(tabId);
  if (!Number.isInteger(normalizedTabId)) {
    throw new Error("Missing tab for audio control.");
  }
  return normalizedTabId;
}

function normalizeProfile(profile = DEFAULT_PROFILE) {
  return {
    enabled: Boolean(profile.enabled),
    volume: clamp(profile.volume, 0, 600, DEFAULT_PROFILE.volume),
    bass: clamp(profile.bass, 0, 24, DEFAULT_PROFILE.bass)
  };
}

function clamp(value, min, max, fallback) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return fallback;
  return Math.min(max, Math.max(min, numericValue));
}
