# Agent instructions

API Flow Recorder is a Chrome extension (Manifest V3, plain JavaScript, no build step). Non-technical people name a task, click through a website, and get a working Postman collection.

`requirement.md` is the full reference: the problem, decisions with reasons, code map and known gaps. Read it before changing behaviour. `README.md` covers setup and the sample website.

## Commands

```bash
npm install
npx playwright install chromium
npm test                        # real extension, sample site, exports run with Newman
node sample-site/start.mjs      # sample site at http://127.0.0.1:4580/
npm run screenshots -- <dir>    # every panel screen with made-up data
```

## Where things are

- `extension/background.js`: captures network calls and handles panel commands
- `extension/lib/rules.js`: what counts as an API call, a secret or an ID
- `extension/lib/postman.js`: recorded calls to a Postman collection
- `extension/panel.*`: the side panel
- `sample-site/`, `test/`: fake shop and tests
- `demo/`: public practice shop, published to GitHub Pages when it changes on `main`

## Do not break these

1. Never drop a website automatically. Label likely tracking and let the user decide.
2. An empty website list records everything. When a list is set, name what is being ignored.
3. Show real addresses in requests, not a `{{baseUrl}}` variable.
4. Never store passwords, PINs, card numbers or security codes. Hide them before saving.
5. Keep everything on the user's computer: no server, analytics or remote code.
6. Never record before the person has agreed to what is saved.
7. Keep recording state in storage, because Chrome can stop the service worker at any time.

## Before you commit

- Run `npm test`. Add a test for new behaviour.
- GitHub runs the same tests on every pull request and every push to `main` (`.github/workflows/test.yml`). Do not merge while they fail.
- Raise `version` in `extension/manifest.json` if users will see the change.
- Keep panel wording short and plain. Errors say how to fix the problem.
- Use made-up data and domains such as `example.com`. Never commit recordings, HAR files, exported collections, keys or real company names.
- If a decision changes, update `requirement.md`, this file and `.github/copilot-instructions.md`.
