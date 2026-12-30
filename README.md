# API Flow Recorder

[![Tests](https://github.com/ravigajul/api-flow-recorder/actions/workflows/test.yml/badge.svg)](https://github.com/ravigajul/api-flow-recorder/actions/workflows/test.yml)

A Chrome extension that turns clicking through a website into a ready-to-use Postman collection. It is for people who need to know which APIs a website uses but have no API documentation, and it needs no technical knowledge to use.

Nothing is uploaded. Recordings stay in your Chrome profile until you delete them.

**[Watch the 3-minute how-to video](https://youtu.be/6oeHgcn4oIw)**

| Record a task | See every website it used | Save for Postman |
|---|---|---|
| ![Red panel while recording a task, listing each API call and its website](docs/readme-recording.png) | ![Recorded tasks, each with a strip of coloured marks, one per API call](docs/readme-tasks.png) | ![List of websites with tick boxes, and the two save buttons](docs/readme-save.png) |

The screenshots use made-up data.

## Install the extension

You need Chrome 125 or later.

1. Open [API Flow Recorder on the Chrome Web Store](https://chromewebstore.google.com/detail/api-flow-recorder/hcocopmfcdlilknieeaiemdcgaenoibp) and click **Add to Chrome**.
2. Click the puzzle icon in the toolbar and pin **API Flow Recorder**.

Chrome keeps it up to date for you.

### Install from the source code instead

Use this if you want to change the code. There is nothing to build.

1. Clone or download this repository.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder.
4. Click the puzzle icon in the toolbar and pin **API Flow Recorder**.

After pulling a new version, click the reload arrow on the extension's card, then close and reopen the panel. The version is shown at the bottom of the panel. Don't click **Remove**: that deletes your recordings.

## Try it on the demo shop

Practise on the [demo shop](https://ravigajul.github.io/api-flow-recorder/) before you record your own website. Nothing on it is real, and there is nothing to install apart from the extension.

1. Open the [demo shop](https://ravigajul.github.io/api-flow-recorder/) and click the red recorder icon.
2. Name the task `Login` and click **Start recording**. The first time, read what gets saved and click **Agree and start**. Then click **Refresh the page**.
3. Click **Sign in** on the shop.
4. In the panel, type `Cart` under **Next task** and click **Switch**. On the shop, click **Add to cart**, then **Empty the cart**.
5. Click **Done recording**. You should see two tasks, Login and Cart.
6. Click **Save for Postman**. Two websites are listed, the shop and its practice API. Untick any you don't need, then click **Save for me**.
7. Import the file in Postman and send the requests.

To run **Submit login** in Postman, set the `password` variable to `emilyspass`. Passwords are never saved, by design.

The shop's data comes from [DummyJSON](https://dummyjson.com), a free practice API run by someone else, so it can be slow or unavailable at times.

### Run the test shop on your computer instead

`sample-site` is a second fake shop with harder cases: cookies, two websites, a pop-up and a tracking-style call. The automated tests use it. It needs [Node.js](https://nodejs.org) 20.11 or later.

1. In the repository folder, run:

   ```bash
   node sample-site/start.mjs
   ```

2. Open http://127.0.0.1:4580/ in Chrome and click the red recorder icon.
3. Name the task `Login` and click **Start recording**. The first time, read what gets saved and click **Agree and start**. Then click **Refresh the page**. Click **Sign in** on the shop.
4. In the panel, type `Orders` under **Next task** and click **Switch**. Click **Place an order, pay, then cancel it** on the shop.
5. Click **Done recording**. You should see two tasks, Login and Orders.
6. Click **Save for Postman**, then **Save for me**.
7. Import the file in the Postman desktop app and send the requests. Don't reload the shop first, because that resets part of its sign-in.

What to expect:

- **Submit login** fails until you set the `password` variable to `hunter2-secret`. Passwords are never saved, by design.
- Two websites appear, `127.0.0.1:4580` and `localhost:4580`. The shop does this on purpose, to show how several domains look.
- **You may have missed** lists `/api/v1/orders/…/refund`, which the shop's code mentions but no button uses.

Press Ctrl+C in the terminal to stop the shop.

## Use it on your own website

1. Open the website and click the recorder icon.
2. Optional: under **Websites to record**, click **Change** and list the domains you want, separated by commas. `example.com` also covers `api.example.com`. Leave it empty to record everything.
3. Name one task, such as "Login", and click **Start recording**. Click **Refresh the page** to include what loads when the page opens.
4. Do the task. To carry on with another, type its name under **Next task** and click **Switch** before you click into it. Reusing a name adds to that task.
5. Click **Done recording**.
6. Open a task to see its calls by website, rename it, or tick calls and move them to another task.
7. Click **Save for Postman**, untick any websites you don't need, and save.

Use a test account and a test site. Record signing in as its own first task: when your sign-in expires, running that request can refresh it.

| Button | What the file contains |
|---|---|
| **Save for me** | Your live sign-in, so requests work until it expires. Don't share it. Postman may ask you to move the secrets to your Local Vault. |
| **Save to share** | No recognised sign-in details and no response data. Text you typed into forms, and IDs, stay in, so review it first. |

## Good to know

- **Sending a request in Postman repeats the real action.**
- Each coloured mark in the panel is one API call, and each colour is a website. Grey means it may be tracking, or there are more than seven websites.
- Tracking and advertising calls are labelled, never dropped.
- If you list websites, calls to others are not saved and can't be recovered. The panel names them while you record.
- Passwords, PINs, card numbers and security codes are recognised by field name and hidden before saving, in what you send and in JSON replies. An unusually named field could be missed.
- The first time you record, the panel explains what is saved and asks you to agree. See the [privacy policy](PRIVACY.md).
- Sign-in tokens are stored unencrypted in the Chrome profile. Use **Delete everything recorded** when you finish.

## Limits

- It sees only calls made by the browser, not server-to-server calls or background jobs.
- "You may have missed" is a set of clues from the site's code, not proof of full coverage.
- Not recorded: images, fonts, styles, scripts, video, ordinary page loads, WebSockets, and the browser's own `OPTIONS` checks.
- Uploaded files must be attached again in Postman.
- Sites that sign in only with cookies, one-time codes or single sign-on usually need a new recording once the sign-in expires.
- Responses over 500 KB are recorded without their example body.

## How it compares with Fiddler

[Fiddler](https://www.telerik.com/fiddler) is a network debugging tool for technical users. It shows the traffic so you can inspect and change it. API Flow Recorder records only the tabs you choose and turns them into a Postman collection.

| | Fiddler | API Flow Recorder |
|---|---|---|
| How it works | A proxy between your computer and the internet | A Chrome extension |
| Setup | Install an app. Reading HTTPS traffic across the computer means trusting its certificate; Fiddler Everywhere can capture a single Chrome or Edge window without that. | Load the extension. No certificate. |
| What it sees | Browsers, desktop apps, and phones set up to use it | The Chrome tabs you record |
| What you get | A list of requests to filter, exported in formats such as HAR and cURL | A Postman folder for each named task, with repeats merged |
| Running requests later | You replace expired tokens and old IDs yourself | Tokens and new IDs pass from one request to later ones |
| Changing traffic | Can edit, block or fake responses | Only records |
| WebSockets | Captured | Not recorded |

Use Fiddler to look at desktop or mobile apps, fake a response, or debug a connection. Use API Flow Recorder to click through a website and get an organised Postman collection. Neither can see calls between servers.

Based on the [Fiddler Everywhere documentation](https://www.telerik.com/fiddler/fiddler-everywhere/documentation/introduction) in December 2026, not on a side-by-side test. Features differ between Fiddler versions.

## Permissions

| Permission | Why |
|---|---|
| `debugger` | Reads network traffic of the tabs you record, and tabs opened from them. Chrome shows a bar while it is in use. |
| `sidePanel` | Shows the panel. |
| `storage`, `unlimitedStorage` | Keep recordings on this computer. |

## Develop

```bash
npm install
npx playwright install chromium
npm test                       # records the sample site and runs the saved files with Newman
npm run screenshots -- <dir>   # renders every panel screen with made-up data
```

To use a Chromium you already have, set `CHROMIUM` to its path. Branded Chrome won't work, because it no longer loads extensions from the command line.

Read [requirement.md](requirement.md) before changing behaviour. It records what the product must do, why, and how the code is organised.

## Get updates

This extension is free, and nothing in it is locked behind a sign-up. To hear about new versions and other tools:

- **New versions:** on this page, click **Watch**, then **Custom**, then **Releases**.
- **New tools:** follow me on [LinkedIn](https://www.linkedin.com/in/ravigajul/) or [GitHub](https://github.com/ravigajul).
- **Ideas and problems:** [open an issue](https://github.com/ravigajul/api-flow-recorder/issues). Issues are public, so leave out recordings, tokens and personal data.

## Credits

The panel uses the Atkinson Hyperlegible Next typeface, under the SIL Open Font License in `extension/fonts/LICENSE.txt`.

## License

[MIT](LICENSE). The bundled typeface has its own license, noted above.
