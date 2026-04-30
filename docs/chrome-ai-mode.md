# Chrome AI Mode Notes

The Reddit thread that motivated this feature is about Chrome adding AI Mode affordances to the address bar and new-tab search box. Browser Guard can mitigate the parts extensions are allowed to control, but Chrome's native UI requires Chrome settings outside the extension sandbox.

## What Browser Guard Handles

- Replaces the default new-tab page with `src/newtab/newtab.html`.
- Sends searches from that page through Chrome's default search provider with `chrome.search.query`.
- Redirects ordinary `https://www.google.com/search?q=...` navigations to the Web results view when Search Guard is enabled.
- Hides common AI Mode and AI Overview blocks on Google results pages.

## What Browser Guard Cannot Directly Change

- `chrome://flags` values.
- Chrome enterprise policy registry or plist values.
- The native omnibox AI Mode button inside Chrome's browser UI.

For that native layer, the thread points users at `chrome://flags/#ai-mode-omnibox-entry-point`. Google also documents AI Mode as a Chrome generative AI integration covered by `GenAiDefaultSettings` policy.

## Useful Chrome Pages

- `chrome://flags/#ai-mode-omnibox-entry-point`
- `chrome://flags/#omnibox-allow-ai-mode-matches`
- `chrome://policy`
- `chrome://settings/searchEngines`

## References

- Reddit discussion: https://www.reddit.com/r/chrome/comments/1q888nr/permanently_disable_chrome_search_bars_stupid_ai/
- Chrome new-tab override docs: https://developer.chrome.com/docs/extensions/develop/ui/override-chrome-pages
- Chrome settings override docs: https://developer.chrome.com/docs/extensions/reference/manifest/chrome-settings-override
- Chrome generative AI policy docs: https://support.google.com/chrome/a/answer/14443058
