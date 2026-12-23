import { normalizePackage, normalizePackageList } from './model.js'

const STORAGE_KEY = 'sparktrips-v1'

function createId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function detectStorageMode(doc = document) {
  const meta = doc.querySelector('meta[name="sparktrips-api"]')
  return meta && meta.getAttribute('content') === 'local' ? 'api' : 'browser'
}

export function createBrowserStore() {
  let packages = loadLocal()
  const listeners = new Set()

  function loadLocal() {
    try {
      const raw = globalThis.localStorage.getItem(STORAGE_KEY)
      if (!raw) return []
      return normalizePackageList(JSON.parse(raw))
    } catch {
      return []
    }
  }

  function saveLocal(nextPackages) {
    try {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextPackages))
      return { ok: true }
    } catch {
      return {
        ok: false,
        error: 'No se pudo guardar en este navegador (espacio lleno o modo restringido).',
      }
    }
  }

  function emit() {
    for (const fn of listeners) fn([...packages])
  }

  return {
    mode: 'browser',
    async init(onChange, onStatus) {
      listeners.add(onChange)
      onStatus({ state: 'browser', label: 'Solo navegador', detail: 'Los datos se guardan solo en este navegador.' })
      onChange([...packages])
      return () => listeners.delete(onChange)
    },
    async add({ name, zone, delivered = false }) {
      const pkg = { id: createId(), name, zone, delivered, createdAt: Date.now() }
      const nextPackages = [...packages, pkg]
      const saved = saveLocal(nextPackages)
      if (!saved.ok) return { ok: false, error: saved.error }
      packages = nextPackages
      emit()
      return { ok: true, data: pkg }
    },
    async update(id, patch) {
      let updated = null
      const nextPackages = packages.map((pkg) => {
        if (pkg.id !== id) return pkg
        updated = { ...pkg, ...patch }
        return updated
      })
      if (!updated) return { ok: false, error: 'Paquete no encontrado.' }
      const saved = saveLocal(nextPackages)
      if (!saved.ok) return { ok: false, error: saved.error }
      packages = nextPackages
      emit()
      return { ok: true, data: updated }
    },
    async remove(id) {
      const removed = packages.find((pkg) => pkg.id === id)
      if (!removed) return { ok: false, error: 'Paquete no encontrado.' }
      const nextPackages = packages.filter((pkg) => pkg.id !== id)
      const saved = saveLocal(nextPackages)
      if (!saved.ok) return { ok: false, error: saved.error }
      packages = nextPackages
      emit()
      return { ok: true, data: removed }
    },
    async clearTrip() {
      const nextPackages = []
      const saved = saveLocal(nextPackages)
      if (!saved.ok) return { ok: false, error: saved.error }
      packages = nextPackages
      emit()
      return { ok: true }
    },
    async reload() {
      packages = loadLocal()
      emit()
      return { ok: true }
    },
  }
}

export function createApiStore() {
  let packages = []
  let eventSource = null
  let currentOnChange = null
  let currentOnStatus = null

  async function request(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    })

    let body = null
    try {
      body = await res.json()
    } catch {
      body = null
    }

    if (!res.ok) {
      throw new Error((body && body.error) || `Error HTTP ${res.status}`)
    }
    return body
  }

  function connectEvents() {
    if (eventSource) {
      eventSource.close()
      eventSource = null
    }
    if (typeof globalThis.EventSource !== 'function') return

    eventSource = new EventSource('/events')
    eventSource.onopen = () => {
      if (currentOnStatus) {
        currentOnStatus({
          state: 'live',
          label: 'API local · En vivo',
          detail: 'Sincronizado en tiempo real con el servidor Express local.',
        })
      }
    }
    eventSource.onmessage = (event) => {
      try {
        packages = normalizePackageList(JSON.parse(event.data))
        if (currentOnChange) currentOnChange([...packages])
      } catch {
        // Ignore malformed SSE payloads
      }
    }
    eventSource.onerror = () => {
      if (currentOnStatus) {
        currentOnStatus({
          state: 'reconnecting',
          label: 'API local · Reconectando',
          detail: 'Se perdió la conexión en vivo con el servidor local; reintentando…',
        })
      }
    }
  }

  async function fetchSnapshot() {
    try {
      const data = await request('/api/packages', { method: 'GET' })
      packages = normalizePackageList(data)
      if (currentOnChange) currentOnChange([...packages])
      if (currentOnStatus) {
        currentOnStatus({
          state: 'live',
          label: 'API local · En vivo',
          detail: 'Sincronizado en tiempo real con el servidor Express local.',
        })
      }
      return { ok: true }
    } catch (err) {
      if (currentOnStatus) {
        currentOnStatus({
          state: 'error',
          label: 'API local · Sin conexión',
          detail: err.message || 'No se pudo conectar con la API local.',
        })
      }
      return { ok: false, error: err.message || 'No se pudo conectar con la API local.' }
    }
  }

  return {
    mode: 'api',
    async init(onChange, onStatus) {
      currentOnChange = onChange
      currentOnStatus = onStatus
      await fetchSnapshot()
      connectEvents()
      return () => {
        if (eventSource) {
          eventSource.close()
          eventSource = null
        }
      }
    },
    async add({ name, zone, delivered = false }) {
      try {
        const raw = await request('/api/packages', {
          method: 'POST',
          body: JSON.stringify({ name, zone, delivered }),
        })
        const created = normalizePackage(raw)
        if (!created) throw new Error('Respuesta inválida del servidor.')
        if (!packages.some((pkg) => pkg.id === created.id)) {
          packages = [...packages, created]
          if (currentOnChange) currentOnChange([...packages])
        }
        return { ok: true, data: created }
      } catch (err) {
        return { ok: false, error: err.message || 'No se pudo crear el paquete.' }
      }
    },
    async update(id, patch) {
      try {
        const raw = await request(`/api/packages/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        })
        const updated = normalizePackage(raw)
        if (!updated) throw new Error('Respuesta inválida del servidor.')
        packages = packages.map((pkg) => (pkg.id === id ? updated : pkg))
        if (currentOnChange) currentOnChange([...packages])
        return { ok: true, data: updated }
      } catch (err) {
        return { ok: false, error: err.message || 'No se pudo actualizar el paquete.' }
      }
    },
    async remove(id) {
      const target = packages.find((pkg) => pkg.id === id) || null
      try {
        const res = await request(`/api/packages/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        })
        packages = packages.filter((pkg) => pkg.id !== id)
        if (currentOnChange) currentOnChange([...packages])
        return { ok: true, data: res.removed || target }
      } catch (err) {
        return { ok: false, error: err.message || 'No se pudo eliminar el paquete.' }
      }
    },
    async clearTrip() {
      try {
        await request('/api/trip', { method: 'DELETE' })
        packages = []
        if (currentOnChange) currentOnChange([])
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err.message || 'No se pudo borrar el viaje.' }
      }
    },
    async reload() {
      const result = await fetchSnapshot()
      if (result.ok) connectEvents()
      return result
    },
  }
}

export function createStore(doc = document) {
  return detectStorageMode(doc) === 'api' ? createApiStore() : createBrowserStore()
}
