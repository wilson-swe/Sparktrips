# Distribution System

Distribution System (Spark Drive) is a delivery-sorting prototype. It groups packages by vehicle zone and lets an operator mark them as delivered.

**[Open the browser prototype](https://sparktrips.org/)** — the hosted page stores its list in that browser. It is not a demo of the Express backend or cross-device synchronization. The interface is in Spanish and credits Wilson as its developer.

## Architecture

The repository contains two paths that can be tried independently:

| Component | What it does |
| --- | --- |
| Browser interface ([`index.html`](index.html)) | Organizes packages into three vehicle zones and keeps the list in the browser’s `localStorage`. Opening the same interface through Express does not switch it to API-backed storage. |
| Express backend ([`server.js`](server.js)) | Serves static files, exposes JSON endpoints for package records, and stores its own list in a local `data.json` file. It sends the current list to connected API clients over Server-Sent Events after a change. |

The backend has no authentication or per-user isolation. Run it on a trusted development network and use fictional package labels; do not expose it to the public internet or use it with customer information.

## Run locally

Install Node.js and npm, then run these commands from the repository root:

```sh
npm install
npm start
```

Open `http://localhost:3000`. Add a fictional package, select a vehicle zone, and mark it delivered. Reload to see the browser’s saved state. The Express server uses port `3000` by default; set the `PORT` environment variable before starting it to use another port.

## Try the backend

The API stores its records separately from the browser list. With the local server running, create a sample package and list the server’s records:

```sh
curl -fsS http://localhost:3000/api/packages \
  -H 'Content-Type: application/json' \
  --data '{"name":"Sample package","zone":"TRASERO"}'

curl -fsS http://localhost:3000/api/packages
```

Use the returned `id` to address a package. The zone values are `MALETERO` (trunk), `TRASERO` (rear), and `DELANTERO` (front).

| Method and path | Purpose |
| --- | --- |
| `GET /api/packages` | List the server’s packages. |
| `POST /api/packages` | Create a package with `name` and `zone`. |
| `PATCH /api/packages/:id` | Update the package’s `delivered` flag. |
| `DELETE /api/packages/:id` | Remove one package. |
| `GET /events` | Receive the current list and subsequent updates as an event stream. |

To observe the stream, run `curl -N http://localhost:3000/events` in a second terminal before creating a package. Press `Ctrl+C` to close the stream.
