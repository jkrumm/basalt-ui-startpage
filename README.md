# Basalt Startpage

A start page for your machines, limits and apps, in the [Basalt UI](https://basalt-ui.com) look.

The design is in [docs/concept.md](docs/concept.md), the open work in [docs/plan](docs/plan).

## New tab extension

Basalt Startpage has a browser extension that opens your page in every new tab, also when the server is away.

### Chrome

1. Run `make install extension`. It writes `apps/extension/dist/unpacked` and `apps/extension/dist/startpage-extension.zip`.
2. Open `chrome://extensions`, switch on Developer mode, click "Load unpacked" and choose the `unpacked` folder.
3. If your server has a token, open `<address>/?token=<token>` in a tab once.
4. Open a new tab. On the setup page, enter the server address and connect. Allow Chrome's permission request for that address, then choose which page a new tab opens.
5. If the server refuses the extension, add its origin (`chrome-extension://<id>`, named in the refusal message) to `STARTPAGE_ALLOWED_ORIGINS`, and check that the server's host name is in `STARTPAGE_ALLOWED_HOSTS`, as for any browser. Restart the server and connect again.

To return to the setup page, open the extension's "Options".

### Safari

Safari needs no extension. In Settings, General, set "New tabs open with" to "Homepage" and enter the server's address as Homepage.
