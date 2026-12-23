export const MAX_NAME_LENGTH = 120

export const ZONES = [
  {
    key: 'MALETERO',
    label: 'Maletero',
    shortLabel: 'Maletero',
    description: 'Carga principal',
    cssKey: 'trunk',
  },
  {
    key: 'TRASERO',
    label: 'Sillón Trasero',
    shortLabel: 'Trasero',
    description: 'Acceso lateral',
    cssKey: 'rear',
  },
  {
    key: 'DELANTERO',
    label: 'Sillón Delantero',
    shortLabel: 'Delantero',
    description: 'Entrega inmediata',
    cssKey: 'front',
  },
]

export const VALID_ZONE_KEYS = new Set(ZONES.map((z) => z.key))

const ZONE_BY_KEY = new Map(ZONES.map((z) => [z.key, z]))

export function getZoneMeta(key) {
  return ZONE_BY_KEY.get(key) || ZONES[0]
}

export function validatePackageName(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'El nombre del cliente debe ser texto.' }
  }
  const value = raw.replace(/\s+/g, ' ').trim()
  if (!value) {
    return { ok: false, error: 'Escribe el nombre del cliente.' }
  }
  if (value.length > MAX_NAME_LENGTH) {
    return { ok: false, error: `El nombre no puede superar ${MAX_NAME_LENGTH} caracteres.` }
  }
  return { ok: true, value }
}

export function validateZone(raw) {
  if (typeof raw !== 'string' || !VALID_ZONE_KEYS.has(raw)) {
    return { ok: false, error: 'Selecciona una ubicación válida del vehículo.' }
  }
  return { ok: true, value: raw }
}

export function validatePackageInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Datos inválidos.' }
  }
  const nameResult = validatePackageName(input.name)
  if (!nameResult.ok) return nameResult

  const zoneResult = validateZone(input.zone)
  if (!zoneResult.ok) return zoneResult

  let delivered = false
  if (input.delivered !== undefined) {
    if (typeof input.delivered !== 'boolean') {
      return { ok: false, error: 'El estado de entrega debe ser booleano.' }
    }
    delivered = input.delivered
  }

  return {
    ok: true,
    value: {
      name: nameResult.value,
      zone: zoneResult.value,
      delivered,
    },
  }
}

export function validatePackagePatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Datos inválidos.' }
  }

  const patch = {}

  if (Object.prototype.hasOwnProperty.call(input, 'name')) {
    const nameResult = validatePackageName(input.name)
    if (!nameResult.ok) return nameResult
    patch.name = nameResult.value
  }

  if (Object.prototype.hasOwnProperty.call(input, 'zone')) {
    const zoneResult = validateZone(input.zone)
    if (!zoneResult.ok) return zoneResult
    patch.zone = zoneResult.value
  }

  if (Object.prototype.hasOwnProperty.call(input, 'delivered')) {
    if (typeof input.delivered !== 'boolean') {
      return { ok: false, error: 'El estado de entrega debe ser booleano.' }
    }
    patch.delivered = input.delivered
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: 'No se enviaron cambios válidos.' }
  }

  return { ok: true, value: patch }
}

export function normalizePackage(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  if (typeof item.id !== 'string' || !item.id.trim()) return null

  const nameResult = validatePackageName(item.name)
  const zoneResult = validateZone(item.zone)
  if (!nameResult.ok || !zoneResult.ok) return null

  return {
    id: item.id.trim(),
    name: nameResult.value,
    zone: zoneResult.value,
    delivered: item.delivered === true,
    createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
  }
}

export function normalizePackageList(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  for (const item of list) {
    const normalized = normalizePackage(item)
    if (!normalized || seen.has(normalized.id)) continue
    seen.add(normalized.id)
    out.push(normalized)
  }
  return out
}

export function computeStats(packages) {
  const byZone = {}
  for (const zone of ZONES) {
    byZone[zone.key] = { total: 0, delivered: 0, pending: 0 }
  }

  let delivered = 0
  for (const pkg of packages) {
    const bucket = byZone[pkg.zone]
    if (!bucket) continue
    bucket.total += 1
    if (pkg.delivered) {
      bucket.delivered += 1
      delivered += 1
    } else {
      bucket.pending += 1
    }
  }

  const total = packages.length
  const pending = total - delivered
  const percent = total > 0 ? Math.round((delivered / total) * 100) : 0

  return { total, delivered, pending, percent, byZone }
}

function foldText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function filterPackages(packages, { query = '', status = 'all' } = {}) {
  const needle = foldText(query)
  return packages.filter((pkg) => {
    if (status === 'pending' && pkg.delivered) return false
    if (status === 'delivered' && !pkg.delivered) return false
    if (needle && !foldText(pkg.name).includes(needle)) return false
    return true
  })
}

export function extractOcrLines(raw) {
  if (typeof raw !== 'string') return []
  const seen = new Set()
  const results = []

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (trimmed.length < 3) continue
    const letters = (trimmed.match(/[a-zA-ZÀ-ÿ]/g) || []).length
    if (letters < 3 || letters / trimmed.length <= 0.55) continue

    const cleaned = trimmed
      .replace(/[^a-zA-ZÀ-ÿ\s'\-.]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

    if (cleaned.length < 3 || cleaned.length > MAX_NAME_LENGTH) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    results.push(cleaned)
    if (results.length >= 8) break
  }

  return results
}

export function formatTripSummary(packages) {
  const stats = computeStats(packages)
  if (stats.total === 0) {
    return 'Sparktrips — Sin paquetes registrados.'
  }

  const lines = [`Sparktrips — ${stats.delivered}/${stats.total} entregados (${stats.percent}%)`]
  for (const zone of ZONES) {
    const items = packages.filter((pkg) => pkg.zone === zone.key)
    if (items.length === 0) continue
    const done = items.filter((pkg) => pkg.delivered).length
    lines.push('')
    lines.push(`${zone.label} (${done}/${items.length})`)
    for (const pkg of items) {
      lines.push(`- [${pkg.delivered ? 'x' : ' '}] ${pkg.name}`)
    }
  }
  return lines.join('\n')
}
