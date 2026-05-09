# Chrome Web Store Listing Draft

## Name

Browser Guard

## Original Author

Roberto Moreno

## Short Description

Clean tabs, capture pages, record locally, block distractions, force dark mode, save media, and control tab audio.

## Category

Productivity

## Single Purpose

Browser Guard helps users control their Chrome workspace by organizing tabs, reducing duplicate/noisy pages, and applying local focus and display controls.

## Detailed Description

Browser Guard keeps Chrome calmer when your tab strip gets crowded.

Core features:

- Prevent duplicate tabs and focus the existing tab when possible.
- Keep single-page app routes distinct when URL fragments carry real page state.
- Sort tabs by domain, title, URL, or first-seen creation time.
- Group matching domains and place grouped tabs before single pages.
- Merge all normal browser windows into one.
- Replace the new-tab page with a clean workspace that lists open tabs.
- Capture full-page scrolling screenshots as PNG files.
- Record a selected screen, window, or tab as a local video file with optional audio.
- Block distracting sites during work hours, after daily limits, or with a timed Nuclear Option.
- Show blocked-page current time, unblock countdown, and a five-minute bypass when allowed.
- Force dark mode on HTTP and HTTPS pages with brightness, contrast, sepia, and excluded-site controls.
- Save direct downloadable video/audio files from the active page or an in-page video overlay through Chrome downloads.
- Boost active-tab volume up to 600% and add bass boost with local tab audio capture.
- Clean supported Google result pages by hiding common AI blocks and opening Web result mode when enabled.

Browser Guard stores settings locally in Chrome. It does not sell data, does not include ads, and does not operate a backend service.

## Privacy Disclosure Draft

Browser Guard uses Chrome storage for local settings, tab first-seen timestamps, focus usage totals, temporary bypass timers, and per-tab audio control state.

Browser Guard reads tab URLs and titles to detect duplicates, organize tabs, group by domain, show open tabs, enforce focus blocking, and clean supported Google result pages when enabled.

Browser Guard injects local content scripts for dark mode, direct-media video overlays, X/Twitter media variant detection, and Google result cleanup. Full-page screenshot capture only runs after the user clicks Capture in the popup, and the page scroll position is restored after capture. Screen recording only runs after the user opens Screen Recorder, chooses a source in Chrome's sharing prompt, and starts recording; optional microphone audio is requested only when enabled. Active-tab media scanning only runs after the user clicks Scan in the popup or uses a detected in-page media overlay, and downloads are handled by Chrome's downloads UI. X/Twitter media variant detection locally extracts only sanitized media IDs and MP4 variant URLs from page API responses so the in-page overlay can offer quality choices. Active-tab audio is captured only after the user applies audio boost, processed locally, and not recorded, stored, or transmitted.

## Permission Justification

- `tabs`: read tab URLs/titles, capture the visible active tab for user-triggered screenshots, update active tabs, sort, group, merge, and deduplicate tabs.
- `tabGroups`: create and update Chrome tab groups by domain.
- `storage`: persist local settings, tab timestamps, focus usage, bypass timers, and audio profiles.
- `downloads`: save user-triggered screenshots, local screen recordings, and selected direct media files found on the active page.
- `alarms`: refresh focus blocker state and resume blocked tabs when timers expire.
- `scripting`: sync dark mode content script into already-open tabs after settings change.
- `activeTab`: work with the currently selected tab for user-triggered controls.
- `tabCapture`: capture active-tab audio when the user applies audio boost.
- `offscreen`: process captured tab audio in an offscreen document.
- `search`: run new-tab searches through Chrome's default search provider.
- Host permissions for `http://*/*` and `https://*/*`: support duplicate detection, focus blocking, dark mode, and page cleanup on normal web pages.

## Test Instructions For Review

1. Load the extension and open several HTTP/HTTPS tabs, including duplicate URLs.
2. Use the popup to close duplicates, sort tabs, group matching domains, and merge windows.
3. Open a new tab and confirm Browser Guard lists current tabs and uses Chrome's default search provider.
4. Open a tall normal web page, click Web Capture > Capture, and confirm Chrome saves a full-page PNG.
5. Click Screen Recorder > Record, choose a screen/window/tab in Chrome's prompt, stop recording, and confirm Chrome saves a local video file.
6. Enable dark mode in Options and confirm a normal website is filtered.
7. Enable Focus Blocker, add a test domain, and confirm the blocked page shows current time and countdown/bypass state.
8. Open a page with a direct `.mp4` or `.mp3` link, click Media Saver > Scan, and confirm Chrome opens a save dialog for the selected file.
9. Open a page with audio, use the popup audio sliders, and confirm the tab-capture indicator appears while audio is boosted.

## Assets

- Extension icons: `assets/icons/icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png`.
- Small promotional image: `store-assets/promotional/promo-small-440x280.png`.
- Screenshots: `store-assets/screenshots/`.

## Known Review Risk

Browser Guard intentionally combines several browser-workspace controls. If Chrome Web Store review flags single-purpose scope, narrow the public positioning to tab/workspace control and consider moving less central features, such as dark mode or audio boost, into separate extensions.
