const express = require('express')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const {
  normalizePackageList,
  validatePackageInput,
  validatePackagePatch,
} = require('./js/model.js')

const ROOT_DIR = __dirname
const DEFAULT_DATA_FILE = path.join(ROOT_DIR, 'data.json')
const MAX_SSE_CLIENTS = 50
const DEFAULT_HEARTBEAT_MS = 25_000
const LOCAL_API_META = '<meta name="sparktrips-api" content="local">'

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com",
  "worker-src 'self' blob:",
  "font-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

function loadData(dataFile) {
  try {
    const raw = fs.readFileSync(dataFile, 'utf8')
    return normalizePackageList(JSON.parse(raw))
  } catch {
    return []
  }
}

function saveDataAtomic(dataFile, packages) {
  const dir = path.dirname(dataFile)
  fs.mkdirSync(dir, { recursive: true })
  const tmpFile = path.join(dir, `${path.basename(dataFile)}.tmp.${process.pid}.${Date.now()}`)
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(packages, null, 2), 'utf8')
    fs.renameSync(tmpFile, dataFile)
  } catch (err) {
    try {
      fs.unlinkSync(tmpFile)
    } catch {
      // Ignore cleanup failure if temp file was never created
    }
    throw err
  }
}

function injectApiMeta(html) {
  if (html.includes('name="sparktrips-api"')) return html
  return html.replace('</head>', `  ${LOCAL_API_META}\n</head>`)
}

function createApp(options = {}) {
  const dataFile = options.dataFile || process.env.DATA_FILE || DEFAULT_DATA_FILE
  const heartbeatMs = options.heartbeatMs || DEFAULT_HEARTBEAT_MS
  const rootDir = options.rootDir || ROOT_DIR
  const indexHtmlPath = path.join(rootDir, 'index.html')

  let packages = loadData(dataFile)
  const clients = new Set()

  const app = express()
  app.disable('x-powered-by')

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', CSP_HEADER)
    next()
  })

  app.use(express.json({ limit: '16kb' }))

  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'JSON inválido' })
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Carga útil demasiado grande' })
    }
    return next(err)
  })

  function commitPackages(nextPackages) {
    saveDataAtomic(dataFile, nextPackages)
    packages = nextPackages
    broadcast()
  }

  function broadcast() {
    const payload = `data: ${JSON.stringify(packages)}\n\n`
    for (const res of clients) {
      try {
        res.write(payload)
      } catch {
        clients.delete(res)
      }
    }
  }

  const heartbeat = setInterval(() => {
    for (const res of clients) {
      try {
        res.write(': ping\n\n')
      } catch {
        clients.delete(res)
      }
    }
  }, heartbeatMs)
  if (typeof heartbeat.unref === 'function') heartbeat.unref()

  // Public web assets only — never expose server code, lockfiles, git, or data.json
  function sendIndex(req, res) {
    try {
      const html = fs.readFileSync(indexHtmlPath, 'utf8')
      res.setHeader('Cache-Control', 'no-store')
      res.type('html').send(injectApiMeta(html))
    } catch {
      res.status(500).type('text').send('No se pudo cargar la aplicación.')
    }
  }

  app.get(['/', '/index.html'], sendIndex)
  app.get('/favicon.svg', (req, res) => res.sendFile(path.join(rootDir, 'favicon.svg')))
  app.get('/manifest.webmanifest', (req, res) => {
    res.type('application/manifest+json').sendFile(path.join(rootDir, 'manifest.webmanifest'))
  })
  app.use('/css', express.static(path.join(rootDir, 'css'), { dotfiles: 'ignore', fallthrough: false }))
  app.use('/js', express.static(path.join(rootDir, 'js'), { dotfiles: 'ignore', fallthrough: false }))

  // API health & SSE stream
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, mode: 'local-api', packages: packages.length })
  })

  app.get('/events', (req, res) => {
    if (clients.size >= MAX_SSE_CLIENTS) {
      return res.status(503).json({ error: 'Límite de conexiones alcanzado' })
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write(`data: ${JSON.stringify(packages)}\n\n`)
    clients.add(res)
    req.on('close', () => clients.delete(res))
    res.on('close', () => clients.delete(res))
    res.on('error', () => clients.delete(res))
  })

  app.get('/api/packages', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(packages)
  })

  app.post('/api/packages', (req, res) => {
    const result = validatePackageInput(req.body)
    if (!result.ok) {
      return res.status(400).json({ error: result.error })
    }
    const pkg = {
      id: randomUUID(),
      name: result.value.name,
      zone: result.value.zone,
      delivered: result.value.delivered,
      createdAt: Date.now(),
    }
    commitPackages([...packages, pkg])
    res.status(201).json(pkg)
  })

  app.patch('/api/packages/:id', (req, res) => {
    const idx = packages.findIndex((p) => p.id === req.params.id)
    if (idx === -1) return res.status(404).json({ error: 'Paquete no encontrado.' })

    const result = validatePackagePatch(req.body)
    if (!result.ok) {
      return res.status(400).json({ error: result.error })
    }
    const updated = { ...packages[idx], ...result.value }
    const nextPackages = packages.map((p, i) => (i === idx ? updated : p))
    commitPackages(nextPackages)
    res.json(updated)
  })

  app.delete('/api/packages/:id', (req, res) => {
    const idx = packages.findIndex((p) => p.id === req.params.id)
    if (idx === -1) return res.status(404).json({ error: 'Paquete no encontrado.' })
    const removed = packages[idx]
    const nextPackages = packages.filter((_, i) => i !== idx)
    commitPackages(nextPackages)
    res.json({ success: true, removed })
  })

  app.delete('/api/trip', (req, res) => {
    commitPackages([])
    res.json({ success: true })
  })

  // Generic 404 & error handler (no stack traces leaked)
  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Ruta no encontrada.' })
    }
    return res.status(404).type('text').send('Not Found')
  })

  app.use((err, req, res, _next) => {
    if (err && err.status === 404) {
      return res.status(404).type('text').send('Not Found')
    }
    console.error('[sparktrips-api]', err?.message || err)
    return res.status(500).json({ error: 'Error interno del servidor.' })
  })

  function close() {
    clearInterval(heartbeat)
    for (const res of clients) {
      try {
        res.end()
      } catch {
        // Ignore already-closed sockets
      }
    }
    clients.clear()
  }

  return { app, close }
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000
  const HOST = process.env.HOST || '127.0.0.1'
  const { app, close } = createApp()

  const server = app.listen(PORT, HOST, () => {
    console.log(`\n✦ Sparktrips corriendo en http://${HOST}:${PORT}`)
    if (HOST === '127.0.0.1' || HOST === 'localhost') {
      console.log('  Acceso local únicamente. Para probar en tu red de confianza: HOST=0.0.0.0 npm start\n')
    } else {
      console.log('  Aviso: la API local no tiene autenticación. Úsala solo en una red de confianza.\n')
    }
  })

  const shutdown = () => {
    close()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

module.exports = { createApp }
