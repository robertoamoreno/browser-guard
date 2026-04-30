# Contributing

Thanks for helping improve Browser Guard.

## Local Setup

1. Clone the repository.
2. Run `npm run validate`.
3. Open `chrome://extensions`.
4. Enable Developer mode.
5. Click Load unpacked and select the repository folder.

## Development Notes

- Keep the extension dependency-free unless a dependency removes meaningful complexity.
- Keep Manifest V3 service-worker code compatible with Chrome's extension APIs.
- Run `npm run validate` before opening a pull request.
- Use `npm run package` to create the Chrome Web Store ZIP in `dist/`.

## Pull Requests

Pull requests should include:

- A concise summary of the user-facing change.
- Any permission changes and why they are needed.
- Manual test notes for Chrome extension behavior.
- Screenshots for visible UI changes when useful.
