# Privacy policy: API Flow Recorder

Last updated: December 21, 2026

API Flow Recorder is a Chrome extension that records the API calls a website makes while you use it, and saves them as a Postman collection file.

**The extension does not send your recordings, or anything else about you, to its developer or anyone else.** It has no server, no account, no analytics and no advertising.

## What it records

The first time you record, it explains what is saved and asks you to agree. It records only after you click **Start recording**, only in the tabs you choose and tabs opened from them, and only until you stop. For each API call it saves:

- the web address, method, time and result
- the request headers, which can include cookies and sign-in tokens
- the data sent, which can include text you typed into forms
- the response, up to 500 KB, which can include any personal information the website returns

It also saves API paths found in the website's own code, your task names, and your settings, such as your list of websites.

Passwords, PINs, card numbers and security codes are recognised by their field name and hidden before saving. This covers web addresses, headers, form data and JSON. **A field with an unusual name, or in another format, could be missed.** A few websites send the password inside the sign-in header itself (called Basic sign-in), and that is saved with your sign-in details. Use a test account where you can.

## How it is used

Only to show you your recordings and create the Postman file you ask for. The developer cannot see it.

## Where it is kept, and for how long

Recordings are kept in your Chrome profile on your computer. They are not encrypted by the extension, so anyone who can use your Chrome profile may be able to read them. They stay until you delete them:

- **Delete** on a task removes that task and its calls.
- **Delete everything recorded** removes all recordings. Your list of websites, and the fact that you agreed, are kept as settings.
- Removing the extension from Chrome removes everything it stored.

Files you have already saved are yours to keep or delete. The extension cannot remove them.

## Sharing

The extension shares nothing. Links in the panel open ordinary GitHub pages, and nothing you recorded is sent with them. You decide what to do with the files you save:

- **Save for me** includes your live sign-in. Do not share this file.
- **Save to share** leaves out sign-in details it recognises, and response data. Text you typed into forms, and IDs, stay in. Check the file before you share it.

Postman is a separate product with its own privacy policy, which applies once you import a file there.

## Limited Use

API Flow Recorder's use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements. Data is used only for the purpose described above. It is never sold, never used for advertising or credit decisions, and never read by the developer.

## Changes and questions

Changes to this policy will be published on this page with a new date. For questions, [open an issue on GitHub](https://github.com/ravigajul/api-flow-recorder/issues). Issues are public, so do not include recordings, tokens or personal information.
