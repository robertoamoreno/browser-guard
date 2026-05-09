"use strict";

const api = globalThis.chrome;
const elements = {
  form: document.querySelector("#searchForm"),
  input: document.querySelector("#searchInput"),
  dedupeTabs: document.querySelector("#dedupeTabs"),
  groupTabs: document.querySelector("#groupTabs"),
  mergeWindows: document.querySelector("#mergeWindows"),
  openOptions: document.querySelector("#openOptions"),
  organizeTabs: document.querySelector("#organizeTabs"),
  searchMode: document.querySelector("#searchMode"),
  searchHint: document.querySelector("#searchHint"),
  totalTabs: document.querySelector("#totalTabs"),
  duplicateTabs: document.querySelector("#duplicateTabs"),
  tabList: document.querySelector("#tabList"),
  tabListSummary: document.querySelector("#tabListSummary"),
  status: document.querySelector("#status")
};

let settings = {
  forceGoogleWebSearch: true,
  defaultSortMode: "domain"
};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  wireEvents();

  if (!hasExtensionApi()) {
    renderPreviewState();
    return;
  }

  await refreshState();
  elements.input.focus();
}

function wireEvents() {
  elements.form.addEventListener("submit", (event) => {
    event.preventDefault();
    navigateFromInput(elements.input.value).catch((error) => {
      elements.status.textContent = error.message || "Unable to open that site.";
    });
  });

  elements.openOptions.addEventListener("click", () => {
    if (hasExtensionApi()) {
      api.runtime.openOptionsPage();
    }
  });

  elements.dedupeTabs.addEventListener("click", () => {
    runTabAction(
      {
        type: "dedupe-now",
        scope: "current-window"
      },
      "Duplicate tabs closed."
    );
  });

  elements.groupTabs.addEventListener("click", () => {
    runTabAction(
      {
        type: "organize",
        scope: "current-window",
        sortMode: "domain",
        groupByDomain: true
      },
      "Matching domains grouped."
    );
  });

  elements.mergeWindows.addEventListener("click", () => {
    runTabAction(
      {
        type: "merge-windows"
      },
      "Windows merged."
    );
  });

  elements.organizeTabs.addEventListener("click", () => {
    runTabAction(
      {
        type: "organize",
        scope: "current-window",
        sortMode: settings.defaultSortMode
      },
      "Tabs organized."
    );
  });
}

async function runTabAction(message, successMessage) {
  if (!hasExtensionApi()) return;

  setActionBusy(true);
  elements.status.textContent = "";

  try {
    const response = await sendMessage(message);
    await refreshState();
    elements.status.textContent = getActionStatus(response, successMessage);
  } catch (error) {
    elements.status.textContent = error.message || "Unable to update tabs.";
  } finally {
    setActionBusy(false);
  }
}

function setActionBusy(isBusy) {
  for (const button of [elements.dedupeTabs, elements.groupTabs, elements.mergeWindows, elements.organizeTabs]) {
    button.disabled = isBusy;
  }
}

function getActionStatus(response, fallbackMessage) {
  const result = response.result;
  if (result?.closed !== undefined) {
    return `Closed ${result.closed} duplicate tab${pluralize(result.closed)}.`;
  }

  if (result?.grouped !== undefined) {
    return `Grouped ${result.grouped} domain${pluralize(result.grouped)}.`;
  }

  if (result?.movedTabs !== undefined) {
    return `Moved ${result.movedTabs} tab${pluralize(result.movedTabs)}.`;
  }

  return fallbackMessage;
}

async function refreshState() {
  const response = await sendMessage({ type: "get-state" });
  settings = response.state.settings;

  elements.searchMode.textContent = settings.forceGoogleWebSearch ? "Web results" : "Standard Google";
  elements.searchMode.classList.toggle("is-off", !settings.forceGoogleWebSearch);
  elements.searchHint.textContent = settings.forceGoogleWebSearch
    ? "Uses your default search engine. Google result cleanup is active on Google."
    : "Uses your default search engine.";
  elements.totalTabs.textContent = String(response.state.stats.current.totalTabs);
  elements.duplicateTabs.textContent = String(response.state.stats.current.duplicateTabs);
  await renderTabList();
}

async function navigateFromInput(rawValue) {
  const value = rawValue.trim();
  if (!value) return;

  const likelyUrl = isLikelyUrl(value);
  const targetUrl = likelyUrl ? normalizeNavigationUrl(value) : buildSearchUrl(value);
  if (!hasExtensionApi()) {
    window.location.href = targetUrl;
    return;
  }

  const [activeTab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!likelyUrl && api.search?.query && Number.isInteger(activeTab?.id)) {
    elements.status.textContent = "Searching...";
    await api.search.query({ text: value, tabId: activeTab.id });
    return;
  }

  elements.status.textContent = "Opening tab...";
  if (Number.isInteger(activeTab?.id)) {
    await api.tabs.update(activeTab.id, { url: targetUrl });
    return;
  }

  await api.tabs.create({ url: targetUrl });
}

async function renderTabList() {
  const tabs = await api.tabs.query({ currentWindow: true });
  const sortedTabs = normalizeTabList(tabs)
    .filter((tab) => Number.isInteger(tab.id))
    .sort((a, b) => a.index - b.index);

  elements.tabList.textContent = "";
  elements.tabListSummary.textContent = `${sortedTabs.length} open`;

  if (sortedTabs.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "tab-list-empty";
    emptyState.textContent = "No tabs in this window.";
    elements.tabList.append(emptyState);
    return;
  }

  for (const tab of sortedTabs) {
    const button = document.createElement("button");
    button.className = "tab-list-item";
    button.classList.toggle("is-active", Boolean(tab.active));
    button.type = "button";
    button.title = tab.title || tab.url || "Tab";

    const favicon = document.createElement("span");
    favicon.className = "tab-favicon";
    if (tab.favIconUrl) {
      favicon.style.backgroundImage = `url("${tab.favIconUrl}")`;
    }

    const text = document.createElement("span");
    text.className = "tab-text";

    const title = document.createElement("strong");
    title.textContent = truncateText(tab.title || "New tab", 54);

    const domain = document.createElement("span");
    domain.textContent = getTabDomain(tab);

    text.append(title, domain);
    button.append(favicon, text);
    button.addEventListener("click", async () => {
      await api.tabs.update(tab.id, { active: true });
      if (Number.isInteger(tab.windowId)) {
        await api.windows.update(tab.windowId, { focused: true });
      }
    });

    elements.tabList.append(button);
  }
}

function buildSearchUrl(query) {
  const url = new URL("https://www.google.com/search");
  url.searchParams.set("q", query);

  if (settings.forceGoogleWebSearch) {
    url.searchParams.set("udm", "14");
  }

  return url.toString();
}

function isLikelyUrl(value) {
  return (
    /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ||
    /^chrome:\/\//i.test(value) ||
    /^localhost(:\d+)?(\/|$)/i.test(value) ||
    (/^[^\s]+\.[^\s]+$/.test(value) && !value.includes("@"))
  );
}

function normalizeNavigationUrl(value) {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^chrome:\/\//i.test(value)) {
    return value;
  }

  return `https://${value}`;
}

function sendMessage(message) {
  return api.runtime.sendMessage(message).then((response) => {
    if (!response?.ok) {
      throw new Error(response?.error || "The extension did not return a valid response.");
    }

    return response;
  });
}

function renderPreviewState() {
  elements.searchMode.textContent = "Preview";
  elements.searchHint.textContent = "Load as an unpacked extension to use your default search engine.";
  elements.totalTabs.textContent = "0";
  elements.duplicateTabs.textContent = "0";
  elements.tabListSummary.textContent = "Preview";
  elements.tabList.textContent = "";
}

function hasExtensionApi() {
  return Boolean(
    api?.runtime?.sendMessage &&
      api?.tabs?.create &&
      api?.tabs?.query &&
      api?.tabs?.update &&
      api?.windows?.update
  );
}

function pluralize(value) {
  return value === 1 ? "" : "s";
}

function getTabDomain(tab) {
  if (!tab || typeof tab !== "object") return "local";

  const url = tab.url || tab.pendingUrl || "";

  try {
    const parsedUrl = new URL(url);
    if (["http:", "https:"].includes(parsedUrl.protocol)) {
      return parsedUrl.hostname.replace(/^www\./i, "");
    }

    if (parsedUrl.protocol === "chrome-extension:") {
      return "Browser Guard";
    }

    return parsedUrl.protocol.replace(":", "") || "local";
  } catch {
    return "local";
  }
}

function truncateText(value, maxLength) {
  const text = String(value || "");
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}...` : text;
}

function normalizeTabList(tabs) {
  return Array.isArray(tabs) ? tabs.filter((tab) => tab && typeof tab === "object") : [];
}
