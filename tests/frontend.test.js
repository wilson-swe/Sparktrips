const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const store = require('../js/store.js')

const ROOT = path.join(__dirname, '..')

function makeMemoryStorage(initial = {}, throwOnSet = false) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      if (throwOnSet) throw new Error('QuotaExceededError')
      map.set(key, String(value))
    },
  }
}

test('detectStorageMode returns api only when local meta flag is present', () => {
  assert.equal(store.detectStorageMode({ querySelector: () => null }), 'browser')
  assert.equal(
    store.detectStorageMode({
      querySelector: () => ({ getAttribute: () => 'local' }),
    }),
    'api',
  )
  assert.equal(
    store.detectStorageMode({
      querySelector: () => ({ getAttribute: () => 'other' }),
    }),
    'browser',
  )
})

test('createBrowserStore sanitizes corrupted storage and handles CRUD lifecycle', async () => {
  const prevStorage = globalThis.localStorage
  globalThis.localStorage = makeMemoryStorage({
    'sparktrips-v1': JSON.stringify([
      null,
      { id: 'bad', name: 'Bad', zone: 'NOPE' },
      { id: 'seed-1', name: 'Ana', zone: 'MALETERO', delivered: false, createdAt: 10 },
    ]),
  })

  try {
    const browserStore = store.createBrowserStore()
    let latest = []
    let lastStatus = null
    await browserStore.init(
      (list) => { latest = list },
      (status) => { lastStatus = status },
    )

    assert.equal(lastStatus.state, 'browser')
    assert.equal(latest.length, 1)
    assert.equal(latest[0].name, 'Ana')

    const added = await browserStore.add({ name: 'Luis', zone: 'TRASERO' })
    assert.equal(added.ok, true)
    assert.equal(latest.length, 2)

    const updated = await browserStore.update(added.data.id, { delivered: true, zone: 'DELANTERO' })
    assert.equal(updated.ok, true)
    assert.equal(latest.find((p) => p.id === added.data.id).delivered, true)
    assert.equal(latest.find((p) => p.id === added.data.id).zone, 'DELANTERO')

    const removed = await browserStore.remove(added.data.id)
    assert.equal(removed.ok, true)
    assert.equal(latest.length, 1)

    const cleared = await browserStore.clearTrip()
    assert.equal(cleared.ok, true)
    assert.equal(latest.length, 0)
  } finally {
    globalThis.localStorage = prevStorage
  }
})

test('createBrowserStore surfaces storage write failures without mutating state', async () => {
  const prevStorage = globalThis.localStorage
  globalThis.localStorage = makeMemoryStorage({}, true)

  try {
    const browserStore = store.createBrowserStore()
    let latest = []
    await browserStore.init((list) => { latest = list }, () => {})
    const res = await browserStore.add({ name: 'Carlos', zone: 'MALETERO' })
    assert.equal(res.ok, false)
    assert.match(res.error, /guardar/i)
    assert.equal(latest.length, 0)
  } finally {
    globalThis.localStorage = prevStorage
  }
})

test('index.html enforces accessibility, security, and zero inline script invariants', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')

  // Pinch-to-zoom must remain enabled (WCAG 1.4.4)
  assert.doesNotMatch(html, /maximum-scale\s*=\s*1/i)
  assert.doesNotMatch(html, /user-scalable\s*=\s*no/i)

  // No inline event handlers or inline style blocks
  assert.doesNotMatch(html, /\son(click|submit|change|input|keydown)\s*=/i)
  assert.doesNotMatch(html, /<style[\s>]/i)

  // Meta CSP must omit frame-ancestors (which only works as an HTTP header)
  const cspMatch = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)
  assert.ok(cspMatch, 'expected Content-Security-Policy meta tag')
  assert.doesNotMatch(cspMatch[1], /frame-ancestors/i)
  assert.doesNotMatch(cspMatch[1], /unsafe-inline/i)

  // Essential landmarks, skip link, manifest, and external assets exist
  assert.match(html, /class="skip-link"/)
  assert.match(html, /href="manifest\.webmanifest"/)
  assert.match(html, /href="css\/styles\.css"/)
  assert.match(html, /src="js\/app\.js"/)

  for (const asset of ['css/styles.css', 'js/app.js', 'js/model.js', 'js/store.js', 'js/ocr.js', 'manifest.webmanifest', 'favicon.svg']) {
    assert.ok(fs.existsSync(path.join(ROOT, asset)), `missing asset ${asset}`)
  }
})
