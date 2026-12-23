# Sparktrips

Sparktrips is a Spanish-language delivery-sorting web app that organizes packages by vehicle zone (**Maletero**, **Sillón Trasero**, and **Sillón Delantero**) and tracks delivery progress in real time.

**[Open the public demo →](https://sparktrips.org/)** · Use fictional package labels on the hosted static demo. Each browser keeps its own trip in `localStorage` with zero backend calls.

## Quick start

Requires Node.js **22.12+** (tested on Node 24) and npm.

```sh
npm ci
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). When served through Express, Sparktrips automatically enables **API local · En vivo** mode backed by JSON persistence and Server-Sent Events (SSE).

> **Trusted network only:** The local Express API has no authentication or user accounts. It binds to `127.0.0.1` by default. To test from a phone on a trusted home LAN, start it explicitly with `HOST=0.0.0.0 npm start` and stop it when finished.

## Features

- **Vehicle-zone workspace:** Color-coded zones with accessible SVG icons, pending counts per zone, and a responsive layout (single-column mobile, two-column desktop cockpit).
- **Fast package workflow:** Add with inline validation, edit customer name or move between zones, mark delivered/pending, delete with **5.5-second Undo**, and reset via an accessible confirmation dialog.
- **Search, filters & summary:** Accent-insensitive search, `Todos` / `Pendientes` / `Entregados` filters, progress metrics, and one-click plain-text checklist copy.
- **Lazy-loaded label OCR:** Tesseract.js (`5.1.1`) loads only after you choose an image to scan, reducing initial page weight and releasing image object URLs immediately after capture.
- **Accessibility & PWA:** Full zoom enabled, keyboard navigation with focus traps and `Escape` dismissal, `aria-live` announcements, high-contrast dark surfaces, `prefers-reduced-motion` support, and web app manifest.

## Architecture

The codebase runs with **zero build step** using native ES modules shared directly between the browser and Node.js:

| File | Responsibility |
| --- | --- |
| [`index.html`](index.html) | Semantic markup, CSP meta policy, accessible modals, and module entrypoint. |
| [`css/styles.css`](css/styles.css) | Design tokens, responsive grid, WCAG-friendly contrast, and reduced-motion rules. |
| [`js/model.js`](js/model.js) | Shared validation, normalization, filtering, OCR text parsing, stats, and checklist formatter (imported by both browser and Express). |
| [`js/store.js`](js/store.js) | Storage adapter switching cleanly between `localStorage` (GitHub Pages) and Express + SSE (local server). |
| [`js/ocr.js`](js/ocr.js) | On-demand Tesseract.js loader and canvas contrast preprocessor. |
| [`js/app.js`](js/app.js) | DOM rendering with safe `textContent` APIs, event handlers, modal focus management, and toast/undo flow. |
| [`server.js`](server.js) | Hardened Express server with static allowlist, atomic writes, security headers, health endpoint, and SSE heartbeat. |
| [`manifest.webmanifest`](manifest.webmanifest) | Installable web app metadata pointing to [`favicon.svg`](favicon.svg). |

### How frontend + API mode detection works

- **GitHub Pages (`https://sparktrips.org/`):** Serves static files from `main` via [`CNAME`](CNAME). No `<meta name="sparktrips-api">` tag exists, so the UI runs 100% in `localStorage` mode without firing failing `/api/*` requests.
- **Local Express (`npm start`):** Injects `<meta name="sparktrips-api" content="local">` into the served HTML response. The UI switches to **API local · En vivo**, loads from `/api/packages`, and stays synchronized across tabs/devices via `/events`.

## API reference

All endpoints return JSON and reject malformed payloads (`400`) or payloads over `16kb` (`413`).

| Method and path | Description |
| --- | --- |
| `GET /api/health` | Returns `{ ok, mode, packages }`. |
| `GET /api/packages` | Lists all stored packages. |
| `POST /api/packages` | Creates a package with `{ name, zone, delivered? }`. Valid zones: `MALETERO`, `TRASERO`, `DELANTERO`. |
| `PATCH /api/packages/:id` | Partially updates `{ name?, zone?, delivered? }`. Returns `404` for unknown IDs. |
| `DELETE /api/packages/:id` | Deletes one package and returns `{ success, removed }`. Returns `404` for unknown IDs. |
| `DELETE /api/trip` | Clears all packages on the local server. |
| `GET /events` | SSE stream sending the current snapshot and live updates with keep-alive pings. |

Example smoke test against a running local server:

```sh
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/packages \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ana Prueba","zone":"MALETERO"}'
curl -fsS http://127.0.0.1:3000/api/packages
```

## Security notes

- Static file serving uses an explicit allowlist (`index.html`, `favicon.svg`, `manifest.webmanifest`, `css/`, `js/`); files like `server.js`, `package.json`, `data.json`, and `README.md` return `404`.
- HTTP responses disable `X-Powered-By` and set `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cross-Origin-Resource-Policy`, and `Content-Security-Policy`.
- Persistence writes atomically via a temporary file rename, and corrupted entries in `data.json` or `localStorage` are ignored during normalization.
- `data.json` and `node_modules/` are ignored via [`.gitignore`](.gitignore).

## Verify

Run the automated test suite (Node's built-in test runner, zero extra dependencies):

```sh
npm test
```

The suite covers:
- Shared model validation, normalization, filtering, OCR extraction, stats, and checklist formatting (`tests/model.test.js`).
- Browser store behavior, storage quota error handling, and HTML security/accessibility invariants (`tests/frontend.test.js`).
- Express API security headers, static allowlist, API metadata injection, full CRUD lifecycle, atomic persistence, SSE broadcasting, and corrupted data recovery (`tests/server.test.js`).
