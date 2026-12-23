import { extractOcrLines } from './model.js'

const TESSERACT_CDN_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'
let tesseractLoader = null

function ensureTesseractLoaded() {
  if (globalThis.Tesseract) {
    return Promise.resolve(globalThis.Tesseract)
  }
  if (tesseractLoader) return tesseractLoader

  tesseractLoader = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = TESSERACT_CDN_URL
    script.async = true
    script.crossOrigin = 'anonymous'
    script.onload = () => {
      if (globalThis.Tesseract) resolve(globalThis.Tesseract)
      else {
        tesseractLoader = null
        reject(new Error('No se pudo inicializar el motor OCR.'))
      }
    }
    script.onerror = () => {
      tesseractLoader = null
      reject(new Error('Sin conexión para cargar el lector OCR.'))
    }
    document.head.appendChild(script)
  })

  return tesseractLoader
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo abrir la imagen seleccionada.'))
    }
    img.src = url
  })
}

function preprocessImage(img) {
  const MAX_EDGE = 1400
  const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height))
  const width = Math.max(1, Math.round(img.width * scale))
  const height = Math.max(1, Math.round(img.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, width, height)

  const imageData = ctx.getImageData(0, 0, width, height)
  const data = imageData.data
  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
    const boosted = Math.min(255, Math.max(0, (gray - 128) * 1.6 + 128))
    data[i] = boosted
    data[i + 1] = boosted
    data[i + 2] = boosted
  }
  ctx.putImageData(imageData, 0, 0)
  return canvas
}

export async function scanLabelImage(file, onStatus) {
  if (onStatus) onStatus('Cargando lector OCR en el navegador…')
  const Tesseract = await ensureTesseractLoaded()

  if (onStatus) onStatus('Optimizando la fotografía…')
  const img = await loadImageFile(file)
  const canvas = preprocessImage(img)

  if (onStatus) onStatus('Reconociendo texto de la etiqueta…')
  const { data } = await Tesseract.recognize(canvas, 'spa+eng')
  return extractOcrLines(data?.text || '')
}
