# Focus Blocker and Dark Mode

Browser Guard now includes two site-wide features that require content-page access.

## Dark Mode

The dark-mode feature injects a lightweight content script into HTTP and HTTPS pages. It uses an invert and hue-rotate filter, then reverses images, videos, canvas, SVG, and iframes so media stays readable.

Controls live in the options page:

- Force dark mode on or off.
- Brightness from 50% to 150%.
- Contrast from 50% to 150%.
- Sepia from 0% to 80%.
- Excluded sites, one domain per line.

The default exclusions are document-editor style sites where forced filters are more likely to damage fidelity.

## Focus Blocker

The blocker runs from the background service worker and redirects blocked sites to `src/blocked/blocked.html`.

It supports:

- A configurable blocked-site list.
- Immediate blocking for listed sites.
- Work-hours blocking by day and time.
- Per-site daily time limits.
- Strict mode, which removes the temporary bypass.
- Nuclear Option, which starts strict mode for a fixed timer and preserves the locked settings until the timer ends.
- Auto-resume for blocked tabs when the timer or schedule no longer blocks the original URL.
- A blocked page with current time, unblock countdown, and a clearly labeled five-minute temporary bypass when allowed.

The blocker is intentionally local and extension-controlled. Users can still disable or remove the extension from Chrome, but within Browser Guard the Nuclear Option cannot be turned off through options while the timer is active.
