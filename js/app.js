import {
  MAX_NAME_LENGTH,
  ZONES,
  computeStats,
  filterPackages,
  formatTripSummary,
  getZoneMeta,
  validatePackageName,
  validateZone,
} from './model.js'
import { createStore } from './store.js'
import { scanLabelImage } from './ocr.js'

const SVG_NS = 'http://www.w3.org/2000/svg'

const state = {
  packages: [],
  selectedZone: 'MALETERO',
  query: '',
  filter: 'all',
  editingId: null,
  lastUndo: null,
  toastTimer: null,
  activeModal: null,
  lastFocused: null,
  scanGeneration: 0,
}

const el = {
  modeBadge: document.getElementById('mode-badge'),
  modeLabel: document.getElementById('mode-label'),
  syncBanner: document.getElementById('sync-banner'),
  syncBannerText: document.getElementById('sync-banner-text'),
  syncRetryBtn: document.getElementById('sync-retry-btn'),
  footerNote: document.getElementById('footer-note'),
  newTripBtn: document.getElementById('new-trip-btn'),
  addForm: document.getElementById('add-form'),
  nameInput: document.getElementById('name-input'),
  charCount: document.getElementById('char-count'),
  formError: document.getElementById('form-error'),
  submitBtn: document.getElementById('submit-btn'),
  zonePicker: document.getElementById('zone-picker'),
  scanBtn: document.getElementById('scan-btn'),
  camInput: document.getElementById('cam-input'),
  summaryCard: document.getElementById('summary-card'),
  copySummaryBtn: document.getElementById('copy-summary-btn'),
  statDelivered: document.getElementById('stat-delivered'),
  statPending: document.getElementById('stat-pending'),
  statPercent: document.getElementById('stat-percent'),
  progressBar: document.getElementById('progress-bar'),
  progressFill: document.getElementById('progress-fill'),
  allDone: document.getElementById('all-done'),
  toolbar: document.getElementById('toolbar'),
  searchInput: document.getElementById('search-input'),
  filterButtons: Array.from(document.querySelectorAll('.filter-chip')),
  filterCountAll: document.getElementById('filter-count-all'),
  filterCountPending: document.getElementById('filter-count-pending'),
  filterCountDelivered: document.getElementById('filter-count-delivered'),
  zones: document.getElementById('zones'),
  toast: document.getElementById('toast'),
  toastMessage: document.getElementById('toast-message'),
  toastAction: document.getElementById('toast-action'),
  srAnnouncer: document.getElementById('sr-announcer'),
  scanModal: document.getElementById('scan-modal'),
  phaseProc: document.getElementById('phase-proc'),
  phaseRes: document.getElementById('phase-res'),
  phaseErr: document.getElementById('phase-err'),
  scanStatusText: document.getElementById('scan-status-text'),
  scanErrorText: document.getElementById('scan-error-text'),
  ocrLines: document.getElementById('ocr-lines'),
  scanRetryRes: document.getElementById('scan-retry-res'),
  scanCancelProc: document.getElementById('scan-cancel-proc'),
  scanCancelRes: document.getElementById('scan-cancel-res'),
  scanRetryErr: document.getElementById('scan-retry-err'),
  scanCancelErr: document.getElementById('scan-cancel-err'),
  editModal: document.getElementById('edit-modal'),
  editForm: document.getElementById('edit-form'),
  editNameInput: document.getElementById('edit-name-input'),
  editZoneSelect: document.getElementById('edit-zone-select'),
  editError: document.getElementById('edit-error'),
  editCancelBtn: document.getElementById('edit-cancel-btn'),
  confirmModal: document.getElementById('confirm-modal'),
  confirmModalText: document.getElementById('confirm-modal-text'),
  confirmCancelBtn: document.getElementById('confirm-cancel-btn'),
  confirmAcceptBtn: document.getElementById('confirm-accept-btn'),
}

const store = createStore(document)

function createSvg(paths, viewBox = '0 0 24 24', className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  if (className) svg.setAttribute('class', className)

  for (const def of paths) {
    const node = document.createElementNS(SVG_NS, def.tag)
    for (const [key, val] of Object.entries(def.attrs)) {
      node.setAttribute(key, val)
    }
    svg.appendChild(node)
  }
  return svg
}

function createZoneIcon(zoneKey, className = '') {
  if (zoneKey === 'MALETERO') {
    return createSvg([
      { tag: 'path', attrs: { d: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z' } },
      { tag: 'path', attrs: { d: 'm3.3 7 8.7 5 8.7-5' } },
      { tag: 'path', attrs: { d: 'M12 22V12' } },
    ], '0 0 24 24', className)
  }
  if (zoneKey === 'TRASERO') {
    return createSvg([
      { tag: 'path', attrs: { d: 'M4 18v-5a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v5' } },
      { tag: 'path', attrs: { d: 'M4 14h16' } },
      { tag: 'path', attrs: { d: 'M6 10V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3' } },
      { tag: 'path', attrs: { d: 'M6 18v2M18 18v2' } },
    ], '0 0 24 24', className)
  }
  return createSvg([
    { tag: 'circle', attrs: { cx: '12', cy: '7', r: '3' } },
    { tag: 'path', attrs: { d: 'M7 20v-4a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v4' } },
    { tag: 'path', attrs: { d: 'M4 17h16' } },
  ], '0 0 24 24', className)
}

function announce(message) {
  el.srAnnouncer.textContent = ''
  requestAnimationFrame(() => {
    el.srAnnouncer.textContent = message
  })
}

function showToast(message, options = {}) {
  if (state.toastTimer) {
    clearTimeout(state.toastTimer)
    state.toastTimer = null
  }
  el.toastMessage.textContent = message
  if (options.actionLabel && typeof options.onAction === 'function') {
    el.toastAction.textContent = options.actionLabel
    el.toastAction.hidden = false
    el.toastAction.onclick = () => {
      hideToast()
      options.onAction()
    }
  } else {
    el.toastAction.hidden = true
    el.toastAction.onclick = null
  }
  el.toast.hidden = false
  state.toastTimer = setTimeout(hideToast, options.duration || 3600)
}

function hideToast() {
  if (state.toastTimer) {
    clearTimeout(state.toastTimer)
    state.toastTimer = null
  }
  el.toast.hidden = true
  el.toastAction.hidden = true
  el.toastAction.onclick = null
}

function setFormError(message) {
  if (!message) {
    el.formError.textContent = ''
    el.formError.hidden = true
    el.nameInput.removeAttribute('aria-invalid')
    return
  }
  el.formError.textContent = message
  el.formError.hidden = false
  el.nameInput.setAttribute('aria-invalid', 'true')
}

function setEditError(message) {
  if (!message) {
    el.editError.textContent = ''
    el.editError.hidden = true
    el.editNameInput.removeAttribute('aria-invalid')
    return
  }
  el.editError.textContent = message
  el.editError.hidden = false
  el.editNameInput.setAttribute('aria-invalid', 'true')
}

function updateCharCount() {
  el.charCount.textContent = `${el.nameInput.value.length}/${MAX_NAME_LENGTH}`
}

function updateStatus({ state: statusState, label, detail }) {
  el.modeBadge.dataset.state = statusState
  el.modeLabel.textContent = label
  el.modeBadge.title = detail || label

  if (statusState === 'error') {
    el.syncBannerText.textContent = detail || 'No se pudo conectar con la API local.'
    el.syncBanner.hidden = false
  } else {
    el.syncBanner.hidden = true
  }

  if (store.mode === 'api') {
    el.footerNote.textContent = 'Conectado a la API local (Express + SSE). Úsala solo en una red de confianza.'
  } else {
    el.footerNote.textContent = 'Modo navegador: cada dispositivo guarda su lista en localStorage. Usa nombres de prueba.'
  }
}

function buildZonePicker() {
  el.zonePicker.replaceChildren()
  for (const zone of ZONES) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'zone-btn'
    btn.dataset.zone = zone.key
    btn.setAttribute('aria-pressed', String(zone.key === state.selectedZone))
    if (zone.key === state.selectedZone) btn.classList.add('is-active')

    btn.appendChild(createZoneIcon(zone.key, 'zone-btn-icon'))

    const label = document.createElement('span')
    label.textContent = zone.shortLabel
    btn.appendChild(label)

    const count = document.createElement('span')
    count.className = 'zone-btn-count'
    count.dataset.zoneCount = zone.key
    count.textContent = '0 pend.'
    btn.appendChild(count)

    btn.addEventListener('click', () => {
      state.selectedZone = zone.key
      renderZonePickerState()
    })

    el.zonePicker.appendChild(btn)
  }

  el.editZoneSelect.replaceChildren()
  for (const zone of ZONES) {
    const option = document.createElement('option')
    option.value = zone.key
    option.textContent = zone.label
    el.editZoneSelect.appendChild(option)
  }
}

function renderZonePickerState(stats = computeStats(state.packages)) {
  for (const btn of el.zonePicker.querySelectorAll('.zone-btn')) {
    const isActive = btn.dataset.zone === state.selectedZone
    btn.classList.toggle('is-active', isActive)
    btn.setAttribute('aria-pressed', String(isActive))
    const counter = btn.querySelector('.zone-btn-count')
    if (counter) {
      const pending = stats.byZone[btn.dataset.zone]?.pending || 0
      counter.textContent = pending === 1 ? '1 pend.' : `${pending} pend.`
    }
  }
}

function createEmptyState({ title, text, showReset = false }) {
  const wrapper = document.createElement('div')
  wrapper.className = 'empty-state'

  const iconWrap = document.createElement('div')
  iconWrap.className = 'empty-icon-wrap'
  iconWrap.appendChild(createZoneIcon('MALETERO'))
  wrapper.appendChild(iconWrap)

  const heading = document.createElement('p')
  heading.className = 'empty-title'
  heading.textContent = title
  wrapper.appendChild(heading)

  const desc = document.createElement('p')
  desc.className = 'empty-text'
  desc.textContent = text
  wrapper.appendChild(desc)

  if (showReset) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'btn btn-secondary btn-sm'
    btn.textContent = 'Limpiar filtros'
    btn.addEventListener('click', () => {
      state.query = ''
      state.filter = 'all'
      el.searchInput.value = ''
      render()
      el.searchInput.focus()
    })
    wrapper.appendChild(btn)
  }

  return wrapper
}

function createPackageRow(pkg) {
  const li = document.createElement('li')
  li.className = pkg.delivered ? 'pkg-row is-delivered' : 'pkg-row'

  const toggleBtn = document.createElement('button')
  toggleBtn.type = 'button'
  toggleBtn.className = 'pkg-toggle'
  toggleBtn.setAttribute('aria-pressed', String(pkg.delivered))
  toggleBtn.setAttribute(
    'aria-label',
    pkg.delivered
      ? `Marcar paquete de ${pkg.name} como pendiente`
      : `Marcar paquete de ${pkg.name} como entregado`,
  )

  const check = document.createElement('span')
  check.className = 'pkg-check'
  check.setAttribute('aria-hidden', 'true')
  if (pkg.delivered) {
    check.appendChild(createSvg([{ tag: 'path', attrs: { d: 'M20 6L9 17l-5-5' } }], '0 0 24 24'))
  }
  toggleBtn.appendChild(check)

  const name = document.createElement('span')
  name.className = 'pkg-name'
  name.textContent = pkg.name
  toggleBtn.appendChild(name)

  toggleBtn.addEventListener('click', () => handleToggle(pkg))
  li.appendChild(toggleBtn)

  const actions = document.createElement('div')
  actions.className = 'pkg-actions'

  const editBtn = document.createElement('button')
  editBtn.type = 'button'
  editBtn.className = 'pkg-action-btn'
  editBtn.setAttribute('aria-label', `Editar paquete de ${pkg.name}`)
  editBtn.title = 'Editar o mover de zona'
  editBtn.appendChild(createSvg([
    { tag: 'path', attrs: { d: 'M12 20h9' } },
    { tag: 'path', attrs: { d: 'M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z' } },
  ]))
  editBtn.addEventListener('click', () => openEditModal(pkg, editBtn))
  actions.appendChild(editBtn)

  const delBtn = document.createElement('button')
  delBtn.type = 'button'
  delBtn.className = 'pkg-action-btn is-delete'
  delBtn.setAttribute('aria-label', `Eliminar paquete de ${pkg.name}`)
  delBtn.title = 'Eliminar paquete'
  delBtn.appendChild(createSvg([
    { tag: 'path', attrs: { d: 'M3 6h18' } },
    { tag: 'path', attrs: { d: 'M8 6V4h8v2' } },
    { tag: 'path', attrs: { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' } },
  ]))
  delBtn.addEventListener('click', () => handleDelete(pkg))
  actions.appendChild(delBtn)

  li.appendChild(actions)
  return li
}

function render() {
  const stats = computeStats(state.packages)
  renderZonePickerState(stats)

  el.newTripBtn.disabled = stats.total === 0
  el.summaryCard.hidden = stats.total === 0
  el.toolbar.hidden = stats.total === 0

  el.statDelivered.textContent = String(stats.delivered)
  el.statPending.textContent = String(stats.pending)
  el.statPercent.textContent = `${stats.percent}%`
  el.progressBar.setAttribute('aria-valuenow', String(stats.percent))
  el.progressFill.style.width = `${stats.percent}%`
  el.allDone.hidden = !(stats.total > 0 && stats.delivered === stats.total)

  el.filterCountAll.textContent = String(stats.total)
  el.filterCountPending.textContent = String(stats.pending)
  el.filterCountDelivered.textContent = String(stats.delivered)

  for (const btn of el.filterButtons) {
    const active = btn.dataset.filter === state.filter
    btn.classList.toggle('is-active', active)
    btn.setAttribute('aria-pressed', String(active))
  }

  el.zones.replaceChildren()

  if (stats.total === 0) {
    el.zones.appendChild(
      createEmptyState({
        title: 'Tu viaje está listo para cargar',
        text: 'Añade el primer paquete arriba o escanea la etiqueta para ubicarlo en el vehículo.',
      }),
    )
    return
  }

  const visible = filterPackages(state.packages, {
    query: state.query,
    status: state.filter,
  })

  if (visible.length === 0) {
    el.zones.appendChild(
      createEmptyState({
        title: 'Sin coincidencias',
        text: 'No hay paquetes que coincidan con tu búsqueda o el filtro activo.',
        showReset: true,
      }),
    )
    return
  }

  for (const zone of ZONES) {
    const zoneItems = visible.filter((pkg) => pkg.zone === zone.key)
    if (zoneItems.length === 0) continue

    const section = document.createElement('section')
    section.className = 'zone-section'
    section.dataset.zone = zone.key
    section.setAttribute('aria-label', zone.label)

    const header = document.createElement('div')
    header.className = 'zone-header'

    const titleWrap = document.createElement('div')
    titleWrap.className = 'zone-title-wrap'

    const iconBadge = document.createElement('span')
    iconBadge.className = 'zone-icon-badge'
    iconBadge.appendChild(createZoneIcon(zone.key))
    titleWrap.appendChild(iconBadge)

    const textWrap = document.createElement('div')
    const heading = document.createElement('h3')
    heading.className = 'zone-heading'
    heading.textContent = zone.label
    textWrap.appendChild(heading)

    const sub = document.createElement('p')
    sub.className = 'zone-sub'
    sub.textContent = zone.description
    textWrap.appendChild(sub)

    titleWrap.appendChild(textWrap)
    header.appendChild(titleWrap)

    const doneInZone = zoneItems.filter((pkg) => pkg.delivered).length
    const badge = document.createElement('span')
    badge.className = 'zone-badge'
    badge.textContent = `${doneInZone}/${zoneItems.length}`
    badge.setAttribute('aria-label', `${doneInZone} entregados de ${zoneItems.length}`)
    header.appendChild(badge)

    section.appendChild(header)

    const list = document.createElement('ul')
    list.className = 'pkg-list'
    for (const pkg of zoneItems) {
      list.appendChild(createPackageRow(pkg))
    }
    section.appendChild(list)

    el.zones.appendChild(section)
  }
}

/* ── Actions ───────────────────────────────────── */
async function handleAddSubmit(event) {
  event.preventDefault()
  const nameCheck = validatePackageName(el.nameInput.value)
  if (!nameCheck.ok) {
    setFormError(nameCheck.error)
    el.nameInput.focus()
    return
  }
  const zoneCheck = validateZone(state.selectedZone)
  if (!zoneCheck.ok) {
    setFormError(zoneCheck.error)
    return
  }

  setFormError('')
  el.submitBtn.disabled = true
  const result = await store.add({ name: nameCheck.value, zone: zoneCheck.value })
  el.submitBtn.disabled = false

  if (!result.ok) {
    setFormError(result.error || 'No se pudo añadir el paquete.')
    return
  }

  el.nameInput.value = ''
  updateCharCount()
  el.nameInput.focus()
  announce(`Paquete de ${nameCheck.value} añadido a ${getZoneMeta(zoneCheck.value).label}.`)
  showToast(`Añadido: ${nameCheck.value}`)
}

async function handleToggle(pkg) {
  const nextDelivered = !pkg.delivered
  const result = await store.update(pkg.id, { delivered: nextDelivered })
  if (!result.ok) {
    showToast(result.error || 'No se pudo actualizar el paquete.')
    return
  }
  announce(
    nextDelivered
      ? `${pkg.name} marcado como entregado.`
      : `${pkg.name} marcado como pendiente.`,
  )
}

async function handleDelete(pkg) {
  const result = await store.remove(pkg.id)
  if (!result.ok) {
    showToast(result.error || 'No se pudo eliminar el paquete.')
    return
  }
  const deleted = result.data || pkg
  state.lastUndo = deleted
  announce(`Paquete de ${deleted.name} eliminado.`)
  showToast(`Eliminado: ${deleted.name}`, {
    duration: 5500,
    actionLabel: 'Deshacer',
    onAction: async () => {
      if (!state.lastUndo) return
      const restore = state.lastUndo
      const res = await store.add({
        name: restore.name,
        zone: restore.zone,
        delivered: restore.delivered,
      })
      if (!res.ok) {
        showToast(res.error || 'No se pudo restaurar el paquete.', {
          duration: 5500,
          actionLabel: 'Reintentar',
          onAction: () => {
            if (!state.lastUndo) return
            store.add({
              name: state.lastUndo.name,
              zone: state.lastUndo.zone,
              delivered: state.lastUndo.delivered,
            }).then((retry) => {
              if (retry.ok) {
                const name = state.lastUndo.name
                state.lastUndo = null
                announce(`Paquete de ${name} restaurado.`)
                showToast(`Restaurado: ${name}`)
              } else {
                showToast(retry.error || 'No se pudo restaurar el paquete.')
              }
            })
          },
        })
      } else {
        state.lastUndo = null
        announce(`Paquete de ${restore.name} restaurado.`)
        showToast(`Restaurado: ${restore.name}`)
      }
    },
  })
}

async function handleCopySummary() {
  const summary = formatTripSummary(state.packages)
  try {
    await navigator.clipboard.writeText(summary)
    showToast('Resumen copiado al portapapeles.')
  } catch {
    showToast('No se pudo copiar automáticamente desde este navegador.')
  }
}

/* ── Modals & Focus Management ─────────────────── */
function openModal(modal, triggerEl, focusTarget) {
  closeAllModals(false)
  state.activeModal = modal
  state.lastFocused = triggerEl || document.activeElement
  modal.hidden = false
  if (focusTarget) focusTarget.focus()
}

function closeAllModals(restoreFocus = true) {
  state.scanGeneration += 1
  el.scanModal.hidden = true
  el.editModal.hidden = true
  el.confirmModal.hidden = true
  state.activeModal = null
  state.editingId = null
  if (restoreFocus && state.lastFocused && typeof state.lastFocused.focus === 'function') {
    state.lastFocused.focus()
    state.lastFocused = null
  }
}

function openEditModal(pkg, triggerEl) {
  state.editingId = pkg.id
  el.editNameInput.value = pkg.name
  el.editZoneSelect.value = pkg.zone
  setEditError('')
  openModal(el.editModal, triggerEl, el.editNameInput)
  el.editNameInput.select()
}

async function handleEditSubmit(event) {
  event.preventDefault()
  if (!state.editingId) return
  const nameCheck = validatePackageName(el.editNameInput.value)
  if (!nameCheck.ok) {
    setEditError(nameCheck.error)
    el.editNameInput.focus()
    return
  }
  const zoneCheck = validateZone(el.editZoneSelect.value)
  if (!zoneCheck.ok) {
    setEditError(zoneCheck.error)
    return
  }

  setEditError('')
  const result = await store.update(state.editingId, {
    name: nameCheck.value,
    zone: zoneCheck.value,
  })
  if (!result.ok) {
    setEditError(result.error || 'No se pudieron guardar los cambios.')
    return
  }

  closeAllModals(true)
  showToast(`Actualizado: ${nameCheck.value}`)
}

function openConfirmNewTrip() {
  if (state.packages.length === 0) return
  const count = state.packages.length
  el.confirmModalText.textContent =
    count === 1
      ? 'Se eliminará 1 paquete registrado en este viaje.'
      : `Se eliminarán los ${count} paquetes registrados en este viaje.`
  openModal(el.confirmModal, el.newTripBtn, el.confirmCancelBtn)
}

async function handleConfirmNewTrip() {
  const result = await store.clearTrip()
  closeAllModals(false)
  if (!result.ok) {
    showToast(result.error || 'No se pudo borrar el viaje.')
    return
  }
  state.lastUndo = null
  hideToast()
  state.query = ''
  state.filter = 'all'
  el.searchInput.value = ''
  el.nameInput.focus()
  announce('Nuevo viaje iniciado.')
  showToast('Nuevo viaje listo.')
}

/* ── OCR Flow ──────────────────────────────────── */
function showScanPhase(phase) {
  el.phaseProc.hidden = phase !== 'proc'
  el.phaseRes.hidden = phase !== 'res'
  el.phaseErr.hidden = phase !== 'err'
  const labelMap = {
    proc: 'scan-title-proc',
    res: 'scan-title-res',
    err: 'scan-title-err',
  }
  el.scanModal.setAttribute('aria-labelledby', labelMap[phase] || 'scan-title-proc')
}

async function handleCapture(event) {
  const file = event.target.files && event.target.files[0]
  event.target.value = ''
  if (!file) return

  showScanPhase('proc')
  el.scanStatusText.textContent = 'Preparando lectura de la etiqueta…'
  openModal(el.scanModal, el.scanBtn, el.scanCancelProc)
  const generation = state.scanGeneration

  try {
    const lines = await scanLabelImage(file, (statusText) => {
      if (generation !== state.scanGeneration || state.activeModal !== el.scanModal) return
      el.scanStatusText.textContent = statusText
    })
    if (generation !== state.scanGeneration || state.activeModal !== el.scanModal) return

    if (lines.length === 0) {
      el.scanErrorText.textContent = 'Acércate al sticker con buena luz o escribe el nombre manualmente.'
      showScanPhase('err')
      el.scanRetryErr.focus()
      return
    }
    el.ocrLines.replaceChildren()
    for (const line of lines) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'ocr-line'
      btn.textContent = line
      btn.addEventListener('click', () => {
        el.nameInput.value = line
        updateCharCount()
        setFormError('')
        closeAllModals(false)
        el.nameInput.focus()
      })
      el.ocrLines.appendChild(btn)
    }
    showScanPhase('res')
    const firstOption = el.ocrLines.querySelector('button')
    if (firstOption) firstOption.focus()
  } catch (err) {
    if (generation !== state.scanGeneration || state.activeModal !== el.scanModal) return
    el.scanErrorText.textContent = err?.message || 'No se pudo procesar la imagen.'
    showScanPhase('err')
    el.scanRetryErr.focus()
  }
}

/* ── Event Bindings ────────────────────────────── */
buildZonePicker()
updateCharCount()

el.addForm.addEventListener('submit', handleAddSubmit)
el.nameInput.addEventListener('input', () => {
  updateCharCount()
  if (!el.formError.hidden) setFormError('')
})
el.newTripBtn.addEventListener('click', openConfirmNewTrip)
el.copySummaryBtn.addEventListener('click', handleCopySummary)
el.syncRetryBtn.addEventListener('click', () => store.reload())

el.searchInput.addEventListener('input', () => {
  state.query = el.searchInput.value
  render()
})

for (const btn of el.filterButtons) {
  btn.addEventListener('click', () => {
    state.filter = btn.dataset.filter
    render()
  })
}

el.scanBtn.addEventListener('click', () => el.camInput.click())
el.camInput.addEventListener('change', handleCapture)
el.scanRetryRes.addEventListener('click', () => el.camInput.click())
el.scanRetryErr.addEventListener('click', () => el.camInput.click())
el.scanCancelProc.addEventListener('click', () => closeAllModals(true))
el.scanCancelRes.addEventListener('click', () => closeAllModals(true))
el.scanCancelErr.addEventListener('click', () => closeAllModals(true))

el.editForm.addEventListener('submit', handleEditSubmit)
el.editCancelBtn.addEventListener('click', () => closeAllModals(true))

el.confirmCancelBtn.addEventListener('click', () => closeAllModals(true))
el.confirmAcceptBtn.addEventListener('click', handleConfirmNewTrip)

for (const backdrop of [el.scanModal, el.editModal, el.confirmModal]) {
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeAllModals(true)
  })
}

function getFocusableElements(container) {
  return Array.from(
    container.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((node) => !node.hidden && node.offsetParent !== null)
}

document.addEventListener('keydown', (event) => {
  if (!state.activeModal) return
  if (event.key === 'Escape') {
    closeAllModals(true)
    return
  }
  if (event.key === 'Tab') {
    const focusables = getFocusableElements(state.activeModal)
    if (focusables.length === 0) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
})

store.init(
  (nextPackages) => {
    state.packages = nextPackages
    render()
  },
  updateStatus,
)
