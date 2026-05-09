"use strict";

const api = globalThis.chrome;
const controls = {
  recorderShell: document.querySelector("#recorderShell"),
  statusPill: document.querySelector("#statusPill"),
  recordingToolbar: document.querySelector("#recordingToolbar"),
  miniRecordingStatus: document.querySelector("#miniRecordingStatus"),
  miniRecordingTimer: document.querySelector("#miniRecordingTimer"),
  miniPauseRecording: document.querySelector("#miniPauseRecording"),
  miniResumeRecording: document.querySelector("#miniResumeRecording"),
  miniStopRecording: document.querySelector("#miniStopRecording"),
  recorderStatus: document.querySelector("#recorderStatus"),
  recordingTimer: document.querySelector("#recordingTimer"),
  recordingDetail: document.querySelector("#recordingDetail"),
  startRecording: document.querySelector("#startRecording"),
  pauseRecording: document.querySelector("#pauseRecording"),
  resumeRecording: document.querySelector("#resumeRecording"),
  stopRecording: document.querySelector("#stopRecording"),
  recordSystemAudio: document.querySelector("#recordSystemAudio"),
  recordMicrophone: document.querySelector("#recordMicrophone"),
  autoSaveRecording: document.querySelector("#autoSaveRecording"),
  recordingQuality: document.querySelector("#recordingQuality"),
  previewStatus: document.querySelector("#previewStatus"),
  previewVideo: document.querySelector("#previewVideo"),
  previewEmpty: document.querySelector("#previewEmpty"),
  saveRecording: document.querySelector("#saveRecording"),
  newRecording: document.querySelector("#newRecording"),
  toast: document.querySelector("#toast")
};

const MIME_CANDIDATES = [
  { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", extension: "mp4" },
  { mimeType: "video/webm;codecs=vp9,opus", extension: "webm" },
  { mimeType: "video/webm;codecs=vp8,opus", extension: "webm" },
  { mimeType: "video/webm", extension: "webm" }
];
const QUALITY_SETTINGS = {
  compact: { videoBitsPerSecond: 2500000, audioBitsPerSecond: 96000 },
  balanced: { videoBitsPerSecond: 5000000, audioBitsPerSecond: 128000 },
  high: { videoBitsPerSecond: 9000000, audioBitsPerSecond: 160000 }
};
const DOWNLOAD_DIRECTORY = "Browser Guard Recordings";
const TIMER_TICK_MS = 250;

let displayStream = null;
let microphoneStream = null;
let recordingStream = null;
let audioContext = null;
let audioSources = [];
let mediaRecorder = null;
let recordedChunks = [];
let currentBlob = null;
let currentObjectUrl = "";
let currentExtension = "webm";
let recordingStartedAt = 0;
let pausedStartedAt = 0;
let pausedDuration = 0;
let timerId = 0;
let mode = "idle";
let hasSavedCurrentRecording = false;

document.addEventListener("DOMContentLoaded", init);
window.addEventListener("beforeunload", cleanupRecording);

function init() {
  wireEvents();
  renderMode("idle");

  if (!hasRecorderSupport()) {
    renderUnavailableState();
  }
}

function wireEvents() {
  controls.startRecording.addEventListener("click", () => {
    startRecording().catch(showError);
  });

  controls.pauseRecording.addEventListener("click", () => {
    pauseRecording();
  });

  controls.miniPauseRecording.addEventListener("click", () => {
    pauseRecording();
  });

  controls.resumeRecording.addEventListener("click", () => {
    resumeRecording();
  });

  controls.miniResumeRecording.addEventListener("click", () => {
    resumeRecording();
  });

  controls.stopRecording.addEventListener("click", () => {
    stopRecording();
  });

  controls.miniStopRecording.addEventListener("click", () => {
    stopRecording();
  });

  controls.saveRecording.addEventListener("click", () => {
    saveRecording({ prompt: true }).catch(showError);
  });

  controls.newRecording.addEventListener("click", () => {
    resetRecording();
  });
}

async function startRecording() {
  if (!hasRecorderSupport()) {
    throw new Error("Screen recording is not available in this browser.");
  }

  resetRecording();
  renderMode("selecting");

  const includeSystemAudio = controls.recordSystemAudio.checked;
  const includeMicrophone = controls.recordMicrophone.checked;

  try {
    displayStream = await requestDisplayStream(includeSystemAudio);
    if (includeMicrophone) {
      microphoneStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    }

    recordingStream = await createRecordingStream(displayStream, microphoneStream);
    if (recordingStream.getVideoTracks().length === 0) {
      throw new Error("No video track was captured.");
    }

    const selectedMime = chooseSupportedMimeType();
    const quality = QUALITY_SETTINGS[controls.recordingQuality.value] || QUALITY_SETTINGS.balanced;
    const recorderOptions = {
      videoBitsPerSecond: quality.videoBitsPerSecond,
      audioBitsPerSecond: quality.audioBitsPerSecond
    };

    if (selectedMime.mimeType) {
      recorderOptions.mimeType = selectedMime.mimeType;
    }

    mediaRecorder = new MediaRecorder(recordingStream, recorderOptions);
    currentExtension = getExtensionForMimeType(mediaRecorder.mimeType) || selectedMime.extension;
    recordedChunks = [];
    hasSavedCurrentRecording = false;

    mediaRecorder.addEventListener("dataavailable", (event) => {
      if (event.data?.size > 0) {
        recordedChunks.push(event.data);
      }
    });
    mediaRecorder.addEventListener("stop", () => {
      finalizeRecording().catch(showError);
    });
    mediaRecorder.addEventListener("error", (event) => {
      showError(event.error || new Error("Recording failed."));
    });

    for (const track of displayStream.getVideoTracks()) {
      track.addEventListener("ended", () => {
        if (mode === "recording" || mode === "paused") {
          stopRecording();
        }
      });
    }

    controls.previewVideo.controls = false;
    controls.previewVideo.muted = true;
    controls.previewVideo.src = "";
    controls.previewVideo.srcObject = displayStream;
    await controls.previewVideo.play().catch(() => {});

    recordingStartedAt = Date.now();
    pausedDuration = 0;
    pausedStartedAt = 0;
    mediaRecorder.start(1000);
    startTimer();
    renderMode("recording");
    updateRecordingDetail();
  } catch (error) {
    cleanupRecording();
    renderMode("idle");
    throw error;
  }
}

async function requestDisplayStream(includeSystemAudio) {
  const advancedOptions = {
    video: true,
    audio: Boolean(includeSystemAudio),
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    systemAudio: includeSystemAudio ? "include" : "exclude"
  };

  try {
    return await navigator.mediaDevices.getDisplayMedia(advancedOptions);
  } catch (error) {
    if (error?.name !== "TypeError") {
      throw error;
    }

    return navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: Boolean(includeSystemAudio)
    });
  }
}

async function createRecordingStream(screenStream, micStream) {
  const videoTracks = screenStream.getVideoTracks();
  const screenAudioTracks = screenStream.getAudioTracks();
  const micAudioTracks = micStream?.getAudioTracks?.() || [];
  const audioTracks = [];

  if (screenAudioTracks.length > 0 && micAudioTracks.length > 0) {
    audioContext = new AudioContext();
    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }

    const destination = audioContext.createMediaStreamDestination();
    connectAudioSource(screenStream, destination, 0.9);
    connectAudioSource(micStream, destination, 1);
    audioTracks.push(...destination.stream.getAudioTracks());
  } else if (screenAudioTracks.length > 0) {
    audioTracks.push(...screenAudioTracks);
  } else if (micAudioTracks.length > 0) {
    audioTracks.push(...micAudioTracks);
  }

  return new MediaStream([...videoTracks, ...audioTracks]);
}

function connectAudioSource(stream, destination, gainValue) {
  const source = audioContext.createMediaStreamSource(stream);
  const gain = audioContext.createGain();
  gain.gain.value = gainValue;
  source.connect(gain);
  gain.connect(destination);
  audioSources.push({ source, gain });
}

function pauseRecording() {
  if (mediaRecorder?.state !== "recording") return;

  mediaRecorder.pause();
  pausedStartedAt = Date.now();
  renderMode("paused");
}

function resumeRecording() {
  if (mediaRecorder?.state !== "paused") return;

  pausedDuration += Date.now() - pausedStartedAt;
  pausedStartedAt = 0;
  mediaRecorder.resume();
  renderMode("recording");
}

function stopRecording() {
  if (!mediaRecorder || mediaRecorder.state === "inactive") return;

  if (mediaRecorder.state === "paused") {
    pausedDuration += Date.now() - pausedStartedAt;
    pausedStartedAt = 0;
  }

  renderMode("stopping");
  mediaRecorder.requestData();
  mediaRecorder.stop();
}

async function finalizeRecording() {
  stopTimer();
  stopTracks(displayStream);
  stopTracks(microphoneStream);
  closeAudioContext();

  const type = mediaRecorder?.mimeType || chooseSupportedMimeType().mimeType || "video/webm";
  currentExtension = getExtensionForMimeType(type) || currentExtension || "webm";
  currentBlob = new Blob(recordedChunks, { type });

  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
  }

  currentObjectUrl = URL.createObjectURL(currentBlob);
  controls.previewVideo.srcObject = null;
  controls.previewVideo.src = currentObjectUrl;
  controls.previewVideo.controls = true;
  controls.previewVideo.muted = false;
  controls.previewVideo.load();

  displayStream = null;
  microphoneStream = null;
  recordingStream = null;
  mediaRecorder = null;
  renderMode("complete");
  updateRecordingDetail();

  if (controls.autoSaveRecording.checked) {
    await saveRecording({ prompt: false });
  }
}

async function saveRecording({ prompt }) {
  if (!currentBlob) {
    throw new Error("No recording is ready to save.");
  }

  const filename = buildRecordingFilename(currentExtension);

  if (!api?.downloads?.download) {
    downloadWithAnchor(currentBlob, filename);
    hasSavedCurrentRecording = true;
    renderMode("complete");
    controls.toast.textContent = "Recording saved.";
    return { result: { downloadId: null } };
  }

  const downloadUrl = URL.createObjectURL(currentBlob);
  const downloadId = await api.downloads.download({
    url: downloadUrl,
    filename,
    conflictAction: "uniquify",
    saveAs: Boolean(prompt)
  });

  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 120000);
  hasSavedCurrentRecording = true;
  renderMode("complete");
  controls.toast.textContent = "Recording saved.";
  return { result: { downloadId } };
}

function resetRecording() {
  cleanupRecording();
  recordedChunks = [];
  currentBlob = null;
  currentExtension = "webm";
  hasSavedCurrentRecording = false;
  controls.previewVideo.removeAttribute("src");
  controls.previewVideo.srcObject = null;
  controls.previewVideo.controls = false;
  controls.previewVideo.muted = true;
  controls.previewVideo.load();
  controls.recordingTimer.textContent = "00:00";
  renderMode("idle");
}

function cleanupRecording() {
  stopTimer();

  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    try {
      mediaRecorder.stop();
    } catch {}
  }

  stopTracks(displayStream);
  stopTracks(microphoneStream);
  stopTracks(recordingStream);
  closeAudioContext();

  displayStream = null;
  microphoneStream = null;
  recordingStream = null;
  mediaRecorder = null;

  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = "";
  }
}

function stopTracks(stream) {
  for (const track of stream?.getTracks?.() || []) {
    track.stop();
  }
}

function closeAudioContext() {
  for (const node of audioSources) {
    try {
      node.source.disconnect();
      node.gain.disconnect();
    } catch {}
  }

  audioSources = [];

  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = null;
  }
}

function startTimer() {
  stopTimer();
  updateTimer();
  timerId = window.setInterval(updateTimer, TIMER_TICK_MS);
}

function stopTimer() {
  if (timerId) {
    window.clearInterval(timerId);
    timerId = 0;
  }
}

function updateTimer() {
  let elapsed = Date.now() - recordingStartedAt - pausedDuration;
  if (mode === "paused" && pausedStartedAt) {
    elapsed -= Date.now() - pausedStartedAt;
  }

  const formattedDuration = formatDuration(Math.max(0, elapsed));
  controls.recordingTimer.textContent = formattedDuration;
  controls.miniRecordingTimer.textContent = formattedDuration;
}

function updateRecordingDetail() {
  if (currentBlob) {
    controls.recordingDetail.textContent = `${formatBytes(currentBlob.size)} ${currentExtension.toUpperCase()}`;
    controls.previewStatus.textContent = hasSavedCurrentRecording ? "Saved locally." : "Ready to save.";
    return;
  }

  const audioParts = [];
  if (displayStream?.getAudioTracks?.().length) audioParts.push("system audio");
  if (microphoneStream?.getAudioTracks?.().length) audioParts.push("microphone");
  controls.recordingDetail.textContent = audioParts.length ? `Recording with ${audioParts.join(" and ")}` : "Recording video";
}

function renderMode(nextMode) {
  mode = nextMode;

  const isSelecting = mode === "selecting";
  const isRecording = mode === "recording";
  const isPaused = mode === "paused";
  const isStopping = mode === "stopping";
  const isComplete = mode === "complete";

  controls.startRecording.disabled = isSelecting || isRecording || isPaused || isStopping;
  controls.pauseRecording.disabled = !isRecording;
  controls.resumeRecording.disabled = !isPaused;
  controls.stopRecording.disabled = !(isRecording || isPaused);
  controls.miniPauseRecording.disabled = !isRecording;
  controls.miniResumeRecording.disabled = !isPaused;
  controls.miniStopRecording.disabled = !(isRecording || isPaused);
  controls.recordSystemAudio.disabled = isSelecting || isRecording || isPaused || isStopping;
  controls.recordMicrophone.disabled = isSelecting || isRecording || isPaused || isStopping;
  controls.autoSaveRecording.disabled = isSelecting || isRecording || isPaused || isStopping;
  controls.recordingQuality.disabled = isSelecting || isRecording || isPaused || isStopping;
  controls.saveRecording.disabled = !isComplete || !currentBlob;
  controls.newRecording.disabled = !(isComplete || mode === "idle") || (!currentBlob && mode === "idle");
  controls.previewEmpty.classList.toggle("is-hidden", Boolean(displayStream || currentBlob));

  const shouldCompactToolbar = isRecording || isPaused || isStopping;
  controls.recorderShell.classList.toggle("is-recording-compact", shouldCompactToolbar);
  controls.recordingToolbar.hidden = !shouldCompactToolbar;

  const copy = getModeCopy(mode);
  controls.statusPill.textContent = copy.pill;
  controls.miniRecordingStatus.textContent = copy.pill;
  controls.statusPill.classList.toggle("is-off", !isRecording && !isPaused);
  controls.recorderStatus.textContent = copy.status;
  controls.previewStatus.textContent = copy.preview;
}

function getModeCopy(value) {
  switch (value) {
    case "selecting":
      return { pill: "Selecting", status: "Choose a screen, window, or tab.", preview: "Waiting for permission." };
    case "recording":
      return { pill: "Recording", status: "Recording locally.", preview: "Live preview." };
    case "paused":
      return { pill: "Paused", status: "Recording is paused.", preview: "Preview paused." };
    case "stopping":
      return { pill: "Saving", status: "Preparing recording.", preview: "Finalizing video." };
    case "complete":
      return {
        pill: hasSavedCurrentRecording ? "Saved" : "Done",
        status: hasSavedCurrentRecording ? "Recording saved locally." : "Recording ready.",
        preview: hasSavedCurrentRecording ? "Saved locally." : "Ready to save."
      };
    default:
      return { pill: "Ready", status: "Ready to record locally.", preview: "Waiting for capture." };
  }
}

function chooseSupportedMimeType() {
  for (const candidate of MIME_CANDIDATES) {
    if (globalThis.MediaRecorder?.isTypeSupported?.(candidate.mimeType)) {
      return candidate;
    }
  }

  return { mimeType: "", extension: "webm" };
}

function getExtensionForMimeType(value) {
  const mimeType = String(value || "").toLowerCase();
  if (mimeType.includes("mp4")) return "mp4";
  if (mimeType.includes("webm")) return "webm";
  return "";
}

function buildRecordingFilename(extension) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${DOWNLOAD_DIRECTORY}/screen-recording-${timestamp}.${extension || "webm"}`;
}

function downloadWithAnchor(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename.split("/").pop() || "screen-recording.webm";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 120000);
}

function hasRecorderSupport() {
  return Boolean(navigator.mediaDevices?.getDisplayMedia && globalThis.MediaRecorder);
}

function renderUnavailableState() {
  controls.statusPill.textContent = "Unavailable";
  controls.recorderStatus.textContent = "Screen recording is not available in this browser.";
  controls.previewStatus.textContent = "Unavailable.";
  controls.startRecording.disabled = true;
  controls.pauseRecording.disabled = true;
  controls.resumeRecording.disabled = true;
  controls.stopRecording.disabled = true;
  controls.saveRecording.disabled = true;
  controls.newRecording.disabled = true;
  controls.recordSystemAudio.disabled = true;
  controls.recordMicrophone.disabled = true;
  controls.autoSaveRecording.disabled = true;
  controls.recordingQuality.disabled = true;
}

function showError(error) {
  renderMode(currentBlob ? "complete" : "idle");
  controls.toast.textContent = getFriendlyErrorMessage(error);
}

function getFriendlyErrorMessage(error) {
  if (error?.name === "NotAllowedError") {
    return "Recording permission was not allowed.";
  }

  if (error?.name === "NotReadableError") {
    return "Chrome could not read the selected screen source.";
  }

  if (error?.name === "NotFoundError") {
    return "No screen source was available.";
  }

  return error?.message || "Recording failed.";
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024 * 1024) {
    return `${Math.max(1, Math.round(value / 1024))} KB`;
  }

  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
