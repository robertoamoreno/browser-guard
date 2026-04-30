"use strict";

const params = new URLSearchParams(window.location.search);
const elements = {
  site: document.querySelector("#site"),
  reason: document.querySelector("#reason"),
  message: document.querySelector("#message"),
  currentTime: document.querySelector("#currentTime"),
  unblockTime: document.querySelector("#unblockTime"),
  countdown: document.querySelector("#countdown"),
  status: document.querySelector("#status"),
  goBack: document.querySelector("#goBack"),
  openOptions: document.querySelector("#openOptions"),
  bypass: document.querySelector("#bypass"),
  bypassHelp: document.querySelector("#bypassHelp")
};

let blockState = {
  site: params.get("site") || "",
  reason: params.get("reason") || "blocked",
  returnUrl: params.get("returnUrl") || "",
  blocked: true,
  canBypass: false,
  unblockAt: 0
};
let resumeTimer = null;
let clockTimer = null;
let isRefreshingBlockState = false;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  wireEvents();
  await loadBlockState();
  render();
  startClock();
  startResumePolling();
}

function wireEvents() {
  elements.goBack.addEventListener("click", () => {
    if (history.length > 1) {
      history.back();
      return;
    }

    window.location.href = "about:blank";
  });

  elements.openOptions.addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  elements.bypass.addEventListener("click", async () => {
    try {
      elements.status.textContent = "Opening a five-minute bypass...";
      const response = await sendMessage({
        type: "request-focus-bypass",
        site: blockState.site,
        returnUrl: blockState.returnUrl
      });

      if (!response.result.allowed) {
        elements.status.textContent = "Temporary bypass is unavailable in Strict or Nuclear mode.";
        return;
      }

      window.location.href = response.result.returnUrl;
    } catch (error) {
      elements.status.textContent = error.message || "Unable to create a bypass.";
    }
  });
}

async function loadBlockState() {
  try {
    const response = await sendMessage({
      type: "get-block-page-state",
      url: blockState.returnUrl,
      site: blockState.site,
      reason: blockState.reason
    });
    blockState = response.blockState;
  } catch {
    // Query parameters are enough for a useful fallback if the service worker is waking.
  }
}

function render() {
  if (!blockState.blocked && blockState.returnUrl) {
    window.location.replace(blockState.returnUrl);
    return;
  }

  elements.site.textContent = blockState.site || "blocked site";
  elements.reason.textContent = getReasonLabel(blockState.reason);
  elements.message.textContent = getMessage(blockState);
  elements.bypass.hidden = !blockState.canBypass;
  elements.bypassHelp.hidden = !blockState.canBypass;
  updateTimePanel();
}

function getReasonLabel(reason) {
  const labels = {
    nuclear: "Nuclear Option",
    schedule: "Work hours",
    always: "Blocked now",
    limit: "Daily time limit",
    blocked: "Focus mode"
  };

  return labels[reason] || labels.blocked;
}

function getMessage(state) {
  if (state.reason === "nuclear") {
    return `The Nuclear Option is active${formatUntil(state.nuclearModeUntil)}. This site cannot be bypassed.`;
  }

  if (state.strictMode) {
    return "Strict mode is active. This block cannot be bypassed from the page.";
  }

  if (state.reason === "limit") {
    return "You reached today's time limit for this site.";
  }

  if (state.reason === "always") {
    return "This site is on the immediate block list.";
  }

  return "This site is blocked during your focus schedule.";
}

function startResumePolling() {
  clearInterval(resumeTimer);
  resumeTimer = setInterval(async () => {
    await loadBlockState();
    render();
  }, 10000);
}

function startClock() {
  clearInterval(clockTimer);
  updateTimePanel();
  clockTimer = setInterval(updateTimePanel, 1000);
}

function updateTimePanel() {
  const now = Date.now();
  const unblockAt = Number(blockState.unblockAt || 0);

  elements.currentTime.textContent = formatClock(now);

  if (!unblockAt) {
    elements.unblockTime.textContent = getManualUnblockLabel(blockState);
    elements.countdown.textContent = "No automatic unblock";
    return;
  }

  elements.unblockTime.textContent = formatClock(unblockAt);
  elements.countdown.textContent = formatDuration(Math.max(0, unblockAt - now));

  if (unblockAt <= now) {
    refreshExpiredBlockState();
  }
}

async function refreshExpiredBlockState() {
  if (isRefreshingBlockState) return;
  isRefreshingBlockState = true;

  try {
    await loadBlockState();
    render();
  } finally {
    isRefreshingBlockState = false;
  }
}

function formatUntil(timestamp) {
  if (!timestamp) return "";

  const date = new Date(timestamp);
  return ` until ${date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function formatClock(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  });
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.ceil(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }

  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function getManualUnblockLabel(state) {
  if (state.reason === "always") {
    return "When immediate blocking is turned off";
  }

  if (state.strictMode) {
    return "When Strict mode or settings change";
  }

  return "When settings change";
}

function sendMessage(message) {
  return chrome.runtime.sendMessage(message).then((response) => {
    if (!response?.ok) {
      throw new Error(response?.error || "The extension did not return a valid response.");
    }

    return response;
  });
}
