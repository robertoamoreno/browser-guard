# Changelog

Original author: Roberto Moreno.

## 0.7.2 - 2026-05-08

- Added a local X/Twitter media bridge that captures sanitized video variant metadata from page API responses.
- Upgraded the in-page Media Saver overlay to prefer X/Twitter API variants and expose a quality menu when multiple MP4 variants are available.

## 0.7.1 - 2026-05-08

- Minimized the Screen Recorder control surface while recording and kept a compact recording bar with timer, pause/resume, and stop controls.

## 0.7.0 - 2026-05-08

- Added a local Screen Recorder window that records a user-selected screen, window, or tab with `getDisplayMedia()` and `MediaRecorder`.
- Added optional system/tab audio, optional microphone mixing, recording pause/resume, local preview, and local save to Chrome downloads.

## 0.6.4 - 2026-05-03

- Added an in-page Media Saver overlay that places a Download button over videos when Browser Guard detects a direct downloadable media file.
- Added background download handling so video overlay downloads do not depend on the popup staying open.

## 0.6.3 - 2026-05-03

- Improved Media Saver detection for X videos that expose MP4 variants in page/runtime metadata while using blob-backed video playback.
- Filtered out unrelated X promotional MP4 assets and adaptive HLS fragments from Media Saver results.

## 0.6.2 - 2026-05-03

- Removed the Media Saver page-level skip for YouTube, X, and Twitter pages.
- Kept Media Saver limited to direct downloadable media file URLs.

## 0.6.1 - 2026-05-03

- Improved duplicate tab matching for single-page apps that store real page state in URL fragments, including the AWS EC2 console.
- Kept ordinary page anchors ignored under smart fragment matching.

## 0.6.0 - 2026-05-03

- Added Web Capture for user-triggered full-page scrolling PNG screenshots.
- Added screenshot stitching, browser-safe image scaling, and Chrome downloads save flow.

## 0.5.1 - 2026-05-02

- Hardened tab/domain state handling so incomplete Chrome tab records cannot crash the popup, new-tab page, or background service worker.

## 0.5.0 - 2026-05-01

- Added Media Saver for user-triggered downloads of direct video/audio files.
- Added direct-media-only guardrails for streaming, blob, YouTube, X, and Twitter player pages.
- Added Chrome downloads permission disclosure.

## 0.4.0 - 2026-04-29

- Added Browser Guard new-tab page with open-tab list and top actions.
- Added duplicate prevention for Browser Guard's own new-tab page.
- Added domain grouping that places grouped tabs before single pages.
- Added focus blocker blocked-page countdown and five-minute bypass labeling.
- Added tab audio boost using Chrome tab capture and an offscreen audio document.
- Added dark mode, search cleanup, merge windows, and tab organization workflows.
- Added Chrome Web Store and open-source release metadata.
