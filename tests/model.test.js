const test = require('node:test')
const assert = require('node:assert/strict')
const model = require('../js/model.js')

test('ZONES defines MALETERO, TRASERO, and DELANTERO in display order', () => {
  assert.deepEqual(
    model.ZONES.map((z) => z.key),
    ['MALETERO', 'TRASERO', 'DELANTERO'],
  )
})

test('validatePackageInput trims names, accepts valid zones, and defaults delivered to false', () => {
  const result = model.validatePackageInput({
    name: '  María García  ',
    zone: 'MALETERO',
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.value, {
    name: 'María García',
    zone: 'MALETERO',
    delivered: false,
  })
})

test('validatePackageInput rejects non-string, empty, overly long names, and invalid zones', () => {
  assert.equal(model.validatePackageInput(null).ok, false)
  assert.equal(model.validatePackageInput({ name: 123, zone: 'MALETERO' }).ok, false)
  assert.equal(model.validatePackageInput({ name: '   ', zone: 'MALETERO' }).ok, false)
  assert.equal(
    model.validatePackageInput({ name: 'a'.repeat(model.MAX_NAME_LENGTH + 1), zone: 'MALETERO' }).ok,
    false,
  )
  assert.equal(model.validatePackageInput({ name: 'Ana', zone: 'TECHO' }).ok, false)
  assert.equal(
    model.validatePackageInput({ name: 'Ana', zone: 'DELANTERO', delivered: 'yes' }).ok,
    false,
  )
})

test('validatePackagePatch accepts partial valid updates and rejects invalid or empty patches', () => {
  assert.deepEqual(model.validatePackagePatch({ delivered: true }), {
    ok: true,
    value: { delivered: true },
  })
  assert.deepEqual(model.validatePackagePatch({ name: '  Luis  ', zone: 'TRASERO' }), {
    ok: true,
    value: { name: 'Luis', zone: 'TRASERO' },
  })
  assert.equal(model.validatePackagePatch({}).ok, false)
  assert.equal(model.validatePackagePatch({ delivered: 'true' }).ok, false)
  assert.equal(model.validatePackagePatch({ zone: 'INVALID' }).ok, false)
  assert.equal(model.validatePackagePatch({ name: '' }).ok, false)
})

test('normalizePackageList filters out corrupted entries and sanitizes valid ones', () => {
  const input = [
    null,
    { id: '', name: 'Bad', zone: 'MALETERO' },
    { id: '1', name: 'Bad zone', zone: 'NONE' },
    { id: '2', name: '  Carlos López  ', zone: 'TRASERO', delivered: 1, createdAt: 1000 },
    { id: '3', name: 'Sofía', zone: 'DELANTERO', delivered: true, createdAt: 'oops' },
  ]
  const normalized = model.normalizePackageList(input)
  assert.equal(normalized.length, 2)
  assert.equal(normalized[0].id, '2')
  assert.equal(normalized[0].name, 'Carlos López')
  assert.equal(normalized[0].delivered, false)
  assert.equal(normalized[0].createdAt, 1000)
  assert.equal(normalized[1].delivered, true)
  assert.equal(typeof normalized[1].createdAt, 'number')
})

test('computeStats calculates totals, pending, delivered, percent, and per-zone counts', () => {
  const stats = model.computeStats([
    { id: '1', name: 'A', zone: 'MALETERO', delivered: true, createdAt: 1 },
    { id: '2', name: 'B', zone: 'MALETERO', delivered: false, createdAt: 2 },
    { id: '3', name: 'C', zone: 'TRASERO', delivered: true, createdAt: 3 },
  ])
  assert.equal(stats.total, 3)
  assert.equal(stats.delivered, 2)
  assert.equal(stats.pending, 1)
  assert.equal(stats.percent, 67)
  assert.deepEqual(stats.byZone.MALETERO, { total: 2, delivered: 1, pending: 1 })
  assert.deepEqual(stats.byZone.TRASERO, { total: 1, delivered: 1, pending: 0 })
  assert.deepEqual(stats.byZone.DELANTERO, { total: 0, delivered: 0, pending: 0 })
})

test('filterPackages supports accent-insensitive search and status filters', () => {
  const list = [
    { id: '1', name: 'María García', zone: 'MALETERO', delivered: false, createdAt: 1 },
    { id: '2', name: 'José Pérez', zone: 'TRASERO', delivered: true, createdAt: 2 },
  ]
  assert.equal(model.filterPackages(list, { query: 'maria', status: 'all' }).length, 1)
  assert.equal(model.filterPackages(list, { query: 'perez', status: 'delivered' }).length, 1)
  assert.equal(model.filterPackages(list, { query: '', status: 'pending' }).length, 1)
  assert.equal(model.filterPackages(list, { query: 'maria', status: 'delivered' }).length, 0)
})

test('extractOcrLines keeps probable names, removes barcodes/duplicates, and caps results', () => {
  const raw = [
    '94001118992238471234',
    'María García',
    'María García',
    '12',
    'ORDER #448291',
    'Carlos Mendoza',
    'Ana Lucia Ruiz',
  ].join('\n')
  const lines = model.extractOcrLines(raw)
  assert.deepEqual(lines, ['María García', 'Carlos Mendoza', 'Ana Lucia Ruiz'])
})

test('formatTripSummary formats a readable checklist grouped by zone', () => {
  const summary = model.formatTripSummary([
    { id: '1', name: 'María', zone: 'MALETERO', delivered: true, createdAt: 1 },
    { id: '2', name: 'Luis', zone: 'DELANTERO', delivered: false, createdAt: 2 },
  ])
  assert.match(summary, /Sparktrips — 1\/2 entregados/)
  assert.match(summary, /Maletero/)
  assert.match(summary, /\[x\] María/)
  assert.match(summary, /Sillón Delantero/)
  assert.match(summary, /\[ \] Luis/)
})
