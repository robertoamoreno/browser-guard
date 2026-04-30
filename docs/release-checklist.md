# Release Checklist

## Before Packaging

- [ ] Update `manifest.json` version.
- [ ] Update `package.json` version to match.
- [ ] Update `CHANGELOG.md`.
- [ ] Run `npm run validate`.
- [ ] Reload unpacked extension in Chrome and smoke test popup, options, new tab, blocked page, and audio boost.
- [ ] Review `PRIVACY.md` and `docs/store-listing.md` for permission changes.

## Build

```sh
npm run package
```

The Chrome Web Store ZIP is written to `dist/browser-guard-<version>.zip`.

## Chrome Web Store

- [ ] Upload the ZIP in the Chrome Developer Dashboard.
- [ ] Fill Store Listing using `docs/store-listing.md`.
- [ ] Upload the required 128x128 icon, 440x280 promotional image, and at least one 1280x800 or 640x400 screenshot.
- [ ] Complete privacy disclosures.
- [ ] Add test instructions from `docs/store-listing.md`.
- [ ] Submit for review.

## Open Source Repository

- [ ] Confirm `LICENSE`, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, and `CODE_OF_CONDUCT.md` are present.
- [ ] Confirm `.github/` templates are present.
- [ ] Push a tagged release after the store package is final.
