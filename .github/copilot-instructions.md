# Copilot instructions

API Flow Recorder is a Chrome extension (Manifest V3, plain JavaScript, no build step) that turns clicking through a website into a working Postman collection. Its users are not technical. Full instructions are in `AGENTS.md`, with background in `requirement.md`.

When writing or reviewing code, check that:

- No website is dropped automatically. Likely tracking is labelled, not removed.
- An empty website list records everything, and ignored websites are named in the panel.
- Exported requests show real addresses, not a `{{baseUrl}}` variable.
- Passwords, PINs, card numbers and security codes are hidden before anything is saved.
- Nothing is recorded before the person has agreed to what is saved.
- Nothing is sent off the user's computer, and no remote code is loaded.
- Recording state is kept in storage, because Chrome can stop the service worker at any time.
- Website data is shown as text, never as HTML.
- Panel wording is short and plain, and errors say how to fix the problem.
- `version` in `extension/manifest.json` goes up when users will see the change.
- Test data is made up. No recordings, HAR files, exported collections, keys or real company names.

Run `npm test` before committing.
