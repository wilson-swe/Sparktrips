const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { createApp } = require('../server.js')

async function startTestServer(t, seedData = null) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparktrips-api-test-'))
  const dataFile = path.join(tmpDir, 'data.json')
  if (seedData !== null) {
    fs.writeFileSync(dataFile, typeof seedData === 'string' ? seedData : JSON.stringify(seedData))
  }

  const instance = createApp({ dataFile, heartbeatMs: 60_000 })
  const server = http.createServer(instance.app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`

  t.after(async () => {
    instance.close()
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  return { baseUrl, dataFile }
}

test('health endpoint reports local API mode and security headers', async (t) => {
  const { baseUrl } = await startTestServer(t)
  const res = await fetch(`${baseUrl}/api/health`)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('x-powered-by'), null)
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  const body = await res.json()
  assert.equal(body.ok, true)
  assert.equal(body.mode, 'local-api')
  assert.equal(body.packages, 0)
})

test('static allowlist blocks server source, package files, and data.json', async (t) => {
  const { baseUrl } = await startTestServer(t, [
    { id: 'seed-1', name: 'Privado', zone: 'MALETERO', delivered: false, createdAt: 1 },
  ])
  for (const blocked of ['/server.js', '/package.json', '/package-lock.json', '/data.json', '/README.md', '/CNAME']) {
    const res = await fetch(`${baseUrl}${blocked}`)
    assert.equal(res.status, 404, `expected ${blocked} to return 404`)
  }
})

test('index.html served by Express injects local API metadata flag', async (t) => {
  const { baseUrl } = await startTestServer(t)
  const res = await fetch(`${baseUrl}/`)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type') || '', /text\/html/)
  const html = await res.text()
  assert.match(html, /<meta name="sparktrips-api" content="local">/)
})

test('CRUD lifecycle validates inputs, persists atomically, and returns 404 for unknown IDs', async (t) => {
  const { baseUrl, dataFile } = await startTestServer(t)

  // Malformed JSON -> 400 JSON error
  const badJson = await fetch(`${baseUrl}/api/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{invalid',
  })
  assert.equal(badJson.status, 400)
  assert.equal((await badJson.json()).error, 'JSON inválido')

  // Non-string name -> 400 instead of 500
  const nonString = await fetch(`${baseUrl}/api/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 42, zone: 'MALETERO' }),
  })
  assert.equal(nonString.status, 400)

  // Invalid zone -> 400
  const badZone = await fetch(`${baseUrl}/api/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ana', zone: 'OTRO' }),
  })
  assert.equal(badZone.status, 400)

  // Create valid package
  const createRes = await fetch(`${baseUrl}/api/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '  María García  ', zone: 'MALETERO' }),
  })
  assert.equal(createRes.status, 201)
  const created = await createRes.json()
  assert.equal(created.name, 'María García')
  assert.equal(created.zone, 'MALETERO')
  assert.equal(created.delivered, false)
  assert.ok(created.id)

  // Persisted to temp dataFile
  const stored = JSON.parse(fs.readFileSync(dataFile, 'utf8'))
  assert.equal(stored.length, 1)
  assert.equal(stored[0].id, created.id)

  // Patch delivered + rename + move zone
  const patchBad = await fetch(`${baseUrl}/api/packages/${created.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ delivered: 'yes' }),
  })
  assert.equal(patchBad.status, 400)

  const patchRes = await fetch(`${baseUrl}/api/packages/${created.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ delivered: true, name: 'María G.', zone: 'DELANTERO' }),
  })
  assert.equal(patchRes.status, 200)
  const patched = await patchRes.json()
  assert.equal(patched.delivered, true)
  assert.equal(patched.name, 'María G.')
  assert.equal(patched.zone, 'DELANTERO')

  // DELETE missing ID -> 404
  const delMissing = await fetch(`${baseUrl}/api/packages/does-not-exist`, { method: 'DELETE' })
  assert.equal(delMissing.status, 404)

  // DELETE existing ID -> 200
  const delOk = await fetch(`${baseUrl}/api/packages/${created.id}`, { method: 'DELETE' })
  assert.equal(delOk.status, 200)
  assert.deepEqual(await (await fetch(`${baseUrl}/api/packages`)).json(), [])

  // Clear trip -> 200
  const second = await fetch(`${baseUrl}/api/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Luis', zone: 'TRASERO', delivered: true }),
  })
  assert.equal(second.status, 201)
  assert.equal((await second.json()).delivered, true)
  const clearRes = await fetch(`${baseUrl}/api/trip`, { method: 'DELETE' })
  assert.equal(clearRes.status, 200)
  assert.deepEqual(await (await fetch(`${baseUrl}/api/packages`)).json(), [])
})

test('SSE stream sends initial snapshot and broadcasts subsequent updates', async (t) => {
  const { baseUrl } = await startTestServer(t)
  const controller = new AbortController()
  t.after(() => controller.abort())

  const streamRes = await fetch(`${baseUrl}/events`, { signal: controller.signal })
  assert.equal(streamRes.status, 200)
  assert.match(streamRes.headers.get('content-type') || '', /text\/event-stream/)

  const reader = streamRes.body.getReader()
  const decoder = new TextDecoder()

  const readChunk = async () => {
    const { value } = await reader.read()
    return decoder.decode(value)
  }

  const initial = await readChunk()
  assert.match(initial, /data: \[\]/)

  await fetch(`${baseUrl}/api/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Sofía', zone: 'TRASERO' }),
  })

  const update = await readChunk()
  assert.match(update, /Sofía/)
  controller.abort()
})

test('corrupted or malformed data.json entries are safely ignored on load', async (t) => {
  const { baseUrl } = await startTestServer(t, JSON.stringify([
    null,
    { id: 'bad', name: '', zone: 'MALETERO' },
    { id: 'ok-1', name: 'Carlos', zone: 'MALETERO', delivered: false, createdAt: 10 },
  ]))
  const list = await (await fetch(`${baseUrl}/api/packages`)).json()
  assert.equal(list.length, 1)
  assert.equal(list[0].id, 'ok-1')
})

test('failed atomic write keeps in-memory state consistent and leaves no temp files', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparktrips-persist-fail-'))
  // Point dataFile at an existing directory so renameSync fails atomically
  const dataFile = path.join(tmpDir, 'data-dir')
  fs.mkdirSync(dataFile)

  const instance = createApp({ dataFile, heartbeatMs: 60_000 })
  const server = http.createServer(instance.app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`

  t.after(async () => {
    instance.close()
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  const res = await fetch(`${baseUrl}/api/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Debe Fallar', zone: 'MALETERO' }),
  })
  assert.equal(res.status, 500)

  const list = await (await fetch(`${baseUrl}/api/packages`)).json()
  assert.deepEqual(list, [])

  const leftover = fs.readdirSync(tmpDir).filter((name) => name.includes('.tmp.'))
  assert.deepEqual(leftover, [])
})
