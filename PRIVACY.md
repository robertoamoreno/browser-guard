# Privacy Policy

Browser Guard is a local-first Chrome extension. It does not sell data, does not include ads, and does not send browsing data to a remote server.

## Data Stored Locally

Browser Guard stores the following data in Chrome extension storage on the user's device:

- Extension settings, such as duplicate handling, dark mode, focus blocker, and audio controls.
- Tab first-seen timestamps used to sort tabs by creation time.
- Focus blocker usage totals for blocked sites so daily limits can work.
- Temporary bypass timers for the focus blocker.
- Per-tab audio boost settings while a tab is being controlled.

## Browser Data Access

Browser Guard reads tab URLs and titles so it can detect duplicates, organize tabs, group tabs by domain, show open tabs in its new-tab page, enforce focus blocking, and clean supported Google result pages when enabled.

Browser Guard injects content scripts into HTTP and HTTPS pages for dark mode and Google result cleanup. These scripts run locally in the browser.

Browser Guard can capture the active page as a full-page screenshot only after the user clicks Capture in the popup. Screenshots are assembled locally in the popup and saved through Chrome's downloads UI.

Browser Guard can record a user-selected screen, window, or tab only after the user starts Screen Recorder and accepts Chrome's screen sharing prompt. Optional microphone audio is requested only when the microphone toggle is enabled. Recordings are assembled locally in the recorder window and saved through Chrome's downloads UI.

Browser Guard can scan the active page for direct video or audio file URLs after the user clicks Scan in the popup or uses a detected in-page media overlay. Selected media downloads are handled by Chrome's downloads UI and are not sent to the extension author.

On X/Twitter pages, Browser Guard locally reads page API responses in the browser page to extract only sanitized media IDs and direct MP4 variant URLs for visible download controls. Raw response payloads are not stored by Browser Guard or sent to the extension author.

Browser Guard can capture active-tab audio only after the user applies audio boost from the popup. Captured audio is processed locally in an offscreen extension document and played back to the user. Audio is not recorded, stored, or transmitted.

## Network Use

Browser Guard does not operate a backend service and does not transmit personal data to the extension author.

Normal browser navigation and search still contact the websites or search provider the user chooses. The new-tab search uses Chrome's default search provider through Chrome's Search API.

## Contact

For privacy or security questions, use the issue tracker for the open-source repository or the support contact listed in the Chrome Web Store listing.
