# Requirements and context

Context for people and AI tools working on this repository. The README covers installing and using the extension; this file covers what it must do and why.

## Problem

A team is moving to new APIs and has no Postman collection or API documentation. Someone with access only to the website must work out which APIs it calls.

Browser HAR exports and Postman Interceptor were tried first. They produced too much noise, one long list, and fixed values that stopped working.

## Users

Non-technical people. They name a task, use the website as normal, and end up with a working collection. They should never need DevTools, code or a command line.

## What it must do

1. Record API calls from the tabs the user chooses, and tabs opened from them, with embedded pages and workers included.
2. Put each named task in its own Postman folder. Allow switching tasks without stopping, renaming tasks, and moving calls between them.
3. Merge repeats of the same request, and keep one example per response status.
4. Export one importable Postman v2.1 file that works: values such as tokens and new order numbers pass from one request to later ones.
5. Show which websites are involved, in the panel and in the collection's description.
6. Hint at what may have been missed, using API paths found in the website's own code.

## Decisions to keep

| Decision | Reason |
|---|---|
| Never drop a website automatically. Label likely tracking and let the user decide. | Users don't know which domains matter, and a silent omission can't be noticed. |
| The optional website list is empty by default, meaning record everything. While recording, name what is being ignored. | Same reason. Ignored calls can't be recovered. |
| Show real addresses in requests, not a `{{baseUrl}}` variable. | Users need to see at a glance which domain each request uses. |
| Never store passwords, PINs, card numbers or security codes. Export them as blank variables. | They outlive the recording. |
| Say what is saved, and get agreement, before the first recording. The service worker refuses to start without it. | People should know that sign-ins are stored, and the Chrome Web Store expects it. |
| Offer two files: private with sign-in, shareable without. | One file can't be both ready to run and safe to share. |
| Everything stays local: no server, analytics or remote code. | Recordings contain live sessions. |
| Use the `debugger` API with a side panel, not a DevTools panel. | DevTools puts off non-technical users. |
| Red in the panel means recording and is never a website colour. | The state must be obvious at a glance. |

## Code map

| Path | Role |
|---|---|
| `extension/background.js` | Service worker. Attaches the debugger, turns network events into saved calls, and handles commands from the panel. The only writer of tasks, calls and session. |
| `extension/lib/rules.js` | Pure rules: what is an API call, what is secret, what is an ID, website list matching, code path scanning. |
| `extension/lib/postman.js` | Pure conversion from recorded calls to a collection. `signature()` decides which calls are the same request. |
| `extension/panel.*` | Side panel. Draws from storage and sends commands. Writes only settings: name, website list, unticked websites, agreement. |
| `sample-site/` | Fake shop with sign-in, cookies, a forgery check, IDs, an embedded page, a popup and a tracking-style call. Also used by the tests. |
| `demo/` | Public practice shop at https://ravigajul.github.io/api-flow-recorder/, published by `.github/workflows/demo.yml`. A static page that calls DummyJSON, a public practice API, so recorded requests also work in Postman. Not used by the tests. |
| `test/e2e.test.mjs` | Records the shop with the real extension, then runs both exports with Newman. |
| `test/only-sites.test.mjs` | The optional website list. |
| `test/secrets.test.mjs` | What is hidden before saving. |
| `test/preview.mjs` | Screenshots with made-up data. |

Stored in `chrome.storage.local`: `session`, `flows`, `call:<flowId>:<callId>`, `codePaths`, `onlySites`, `skipSites`, `name`, `agreed`.

## Rules for changes

- Plain JavaScript modules with no build step, so **Load unpacked** works straight from a clone.
- Chrome can stop the service worker at any time. Anything that must survive goes in storage.
- Hide sensitive fields before saving, not at export.
- Panel wording is plain and short, and errors say how to fix the problem.
- Raise `version` in `extension/manifest.json` with every change users will see. The panel shows it, so people can tell whether they have reloaded.
- Run `npm test` before committing. The end-to-end test also checks that an expired sign-in fails, so a pass means something.
- Use only made-up data and domains such as `example.com`. Never commit recordings, HAR files, exported collections or real company names.

## Known gaps

- WebSocket traffic is not recorded.
- Cookie-only, single sign-on and one-time-code sign-ins need a new recording when they expire.
- Sensitive fields are recognised by name, so unusual names can be missed.
- Automated tests use Newman, not the Postman app, and test Chromium, not branded Chrome.
