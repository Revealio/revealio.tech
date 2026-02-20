# Revealio / Ephemere

One-time secret link: share a secret via an encrypted link that works once. E2E encrypted in the browser, server never sees the plaintext.

## License & usage

**Proprietary — All rights reserved.** See [LICENSE](LICENSE) and [NOTICE](NOTICE).

- Personal evaluation and local development only, unless otherwise agreed.
- Commercial use and redistribution require prior written permission.
- Attribution required when reusing with authorization.

## What is not in this repository

- **`public/js/crypto.js`** — Client-side encryption module. A stub is at `public/js/crypto.js.example`. Copy to `public/js/crypto.js` and implement the exports, or contact for the reference implementation.
- **`.env` and `.env.example`** — Environment and secrets. Create your own `.env` from your local template (PORT, RPC URLs, optional payment/donation config).
- **`script/`** — Deploy and verify scripts (e.g. Base/Forge) are not distributed. You need your own tooling to deploy contracts.
- **`public/img/`** — Images and assets (logo, favicon, OG, etc.) are not in the public repo. Add your own.

## Setup

1. Create a `.env` with your config (see your local template; not in this repo).
2. `cp public/js/crypto.js.example public/js/crypto.js` and implement the crypto interface (or use the reference implementation if you have it).
3. `npm install && npm start`

## Tech

Node, Express, client-side AES (Web Crypto), optional EVM payment (Base, etc.).
# revealio.tech
