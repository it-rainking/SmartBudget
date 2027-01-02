// SmartBudget: widget medio per iPhone, da usare con l'app Scriptable.
// Installazione: docs/widget-ios.md
// Indirizzo e chiave stanno nel Portachiavi di iOS, mai in questo file.

const KEY_URL = 'smartbudget.url'
const KEY_TOKEN = 'smartbudget.token'
const REFRESH_MINUTES = 30
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']

const C = {
  background: Color.dynamic(new Color('#ffffff'), new Color('#18181b')),
  text: Color.dynamic(new Color('#18181b'), new Color('#fafafa')),
  muted: Color.dynamic(new Color('#62626b'), new Color('#a1a1aa')),
  track: Color.dynamic(new Color('#e4e4e7'), new Color('#3f3f46')),
  green: Color.dynamic(new Color('#047857'), new Color('#34d399')),
  amber: Color.dynamic(new Color('#b45309'), new Color('#fbbf24')),
  red: Color.dynamic(new Color('#dc2626'), new Color('#f87171')),
  onButton: Color.dynamic(new Color('#ffffff'), new Color('#18181b')),
}

// ── Dati ────────────────────────────────────────────────────────────────────

const files = FileManager.local()
const cachePath = files.joinPath(files.libraryDirectory(), 'smartbudget-widget.json')

function readCache() {
  try {
    return files.fileExists(cachePath) ? JSON.parse(files.readString(cachePath)) : null
  } catch {
    return null
  }
}

const readKey = (key) => (Keychain.contains(key) ? Keychain.get(key) : null)

// Restituisce { data, savedAt, offline } oppure { error }
async function load() {
  const url = readKey(KEY_URL)
  const token = readKey(KEY_TOKEN)
  if (!url || !token) return { error: 'Apri lo script in Scriptable per configurarlo' }

  let status = 0
  try {
    const req = new Request(`${url}/api/widget/summary`)
    req.headers = { Authorization: `Bearer ${token}` }
    req.timeoutInterval = 15
    const data = await req.loadJSON()
    status = req.response.statusCode
    if (status === 200 && data.headline) {
      const fresh = { data, savedAt: Date.now() }
      files.writeString(cachePath, JSON.stringify(fresh))
      return fresh
    }
  } catch {
    // Rete assente o risposta non leggibile: si passa ai dati salvati
  }
  // Con la chiave revocata non si mostrano né si conservano i vecchi importi
  if (status === 401) {
    if (files.fileExists(cachePath)) files.remove(cachePath)
    return { error: 'Chiave non valida: apri lo script e reinseriscila' }
  }
  const cached = readCache()
  return cached ? { ...cached, offline: true } : { error: 'SmartBudget non risponde, riprovo più tardi' }
}

// ── Formati ─────────────────────────────────────────────────────────────────

const money = (n, currency) =>
  new Intl.NumberFormat('it-IT', { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(n)

const shortDate = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`

function savedLabel(ms) {
  const d = new Date(ms)
  const pad = (n) => String(n).padStart(2, '0')
  return `Dati del ${d.getDate()} ${MONTHS[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ── Disegno ─────────────────────────────────────────────────────────────────

function addText(parent, value, font, color) {
  const t = parent.addText(value)
  t.font = font
  t.textColor = color
  t.lineLimit = 1
  t.minimumScaleFactor = 0.6
  return t
}

function column(parent, width) {
  const s = parent.addStack()
  s.layoutVertically()
  if (width) s.size = new Size(width, 0)
  return s
}

// Una riga allineata a sinistra: senza lo spazio finale Scriptable la centra
function line(parent, value, font, color) {
  const row = parent.addStack()
  addText(row, value, font, color)
  row.addSpacer()
}

function addBar(parent, ratio, color, width) {
  const height = 6
  const track = parent.addStack()
  track.size = new Size(width, height)
  track.cornerRadius = height / 2
  track.backgroundColor = C.track
  const filled = Math.round(width * Math.max(0, Math.min(1, ratio)))
  if (filled > 0) {
    const fill = track.addStack()
    fill.size = new Size(Math.max(height, filled), height)
    fill.cornerRadius = height / 2
    fill.backgroundColor = color
  }
  track.addSpacer()
}

function headlineOf(d) {
  switch (d.headline.kind) {
    case 'over': return { label: 'Sforato nel mese', color: C.red }
    case 'remaining': return { label: 'Residuo del mese', color: C.amber }
    default: return { label: 'Al giorno', color: C.green }
  }
}

function buildWidget(result) {
  const w = new ListWidget()
  w.backgroundColor = C.background
  w.setPadding(14, 16, 12, 16)
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60000)
  const base = readKey(KEY_URL)

  if (result.error) {
    addText(w, 'SmartBudget', Font.semiboldSystemFont(15), C.text)
    w.addSpacer(4)
    const t = addText(w, result.error, Font.systemFont(13), C.muted)
    t.lineLimit = 3
    // Al tocco si apre lo script, dove si reinserisce la chiave
    w.url = `scriptable:///run/${encodeURIComponent(Script.name())}`
    return w
  }

  const d = result.data
  const fmt = (n) => money(n, d.currency)
  w.url = `${base}/dashboard/mensile`

  // Numero principale e settimana
  const top = w.addStack()
  top.topAlignContent()
  const head = headlineOf(d)
  const left = column(top)
  line(left, d.incomeEstimated ? `${head.label} · entrate stimate` : head.label, Font.systemFont(11), C.muted)
  line(left, fmt(d.headline.amount), Font.boldRoundedSystemFont(32), head.color)
  top.addSpacer(12)

  const weekWidth = 120
  const right = column(top, weekWidth)
  const { startDay, endDay, spent, target } = d.week
  line(right, startDay === endDay ? `Settimana ${startDay}` : `Settimana ${startDay}-${endDay}`, Font.systemFont(11), C.muted)
  right.addSpacer(3)
  line(right, `${fmt(spent)} su ${fmt(target)}`, Font.semiboldSystemFont(14), C.text)
  right.addSpacer(6)
  const ratio = target > 0 ? spent / target : spent > 0 ? 1 : 0
  addBar(right, ratio, ratio > 1 || (target <= 0 && spent > 0) ? C.red : ratio >= 0.85 ? C.amber : C.green, weekWidth)

  w.addSpacer()

  // Totali del mese
  const totals = w.addStack()
  const cells = [
    ['Speso', fmt(d.spent)],
    ['Spiccioli', d.spiccioli === null ? '-' : fmt(d.spiccioli)],
    ['Altri saving', fmt(d.otherSavings)],
  ]
  cells.forEach(([label, value]) => {
    const cell = column(totals)
    line(cell, label, Font.systemFont(11), C.muted)
    line(cell, value, Font.semiboldSystemFont(15), C.text)
  })

  w.addSpacer()

  // Freschezza dei dati e inserimento rapido
  const foot = w.addStack()
  foot.centerAlignContent()
  const note = result.offline
    ? savedLabel(result.savedAt)
    : d.lastExpenseDate ? `Spese fino al ${shortDate(d.lastExpenseDate)}` : 'Nessuna spesa recente'
  addText(foot, note, Font.systemFont(11), d.stale || result.offline ? C.amber : C.muted)
  foot.addSpacer()
  const button = foot.addStack()
  button.url = `${base}/dashboard/mensile?rapido=1`
  button.setPadding(5, 12, 5, 12)
  button.cornerRadius = 12
  button.backgroundColor = C.green
  addText(button, '+ Spesa', Font.semiboldSystemFont(12), C.onButton)

  return w
}

// ── Configurazione (solo aprendo lo script nell'app) ────────────────────────

async function message(title, text) {
  const a = new Alert()
  a.title = title
  a.message = text
  a.addAction('OK')
  await a.present()
}

async function setup() {
  const a = new Alert()
  a.title = 'Collega SmartBudget'
  a.message = 'Indirizzo dell\'app e chiave WIDGET_TOKEN impostata su Railway. Restano nel Portachiavi di questo iPhone.'
  a.addTextField('https://...', readKey(KEY_URL) ?? '')
  a.addSecureTextField('Chiave')
  a.addAction('Salva')
  a.addCancelAction('Annulla')
  if ((await a.present()) === -1) return false

  // Solo l'origine: chi incolla l'indirizzo di una pagina funziona lo stesso
  const origin = /^(https:\/\/[^/\s?#]+)/i.exec(a.textFieldValue(0).trim())
  const token = a.textFieldValue(1).trim()
  if (!origin || !token) {
    await message('Dati non validi', 'L\'indirizzo deve iniziare con https:// e la chiave non può essere vuota.')
    return false
  }
  Keychain.set(KEY_URL, origin[1])
  Keychain.set(KEY_TOKEN, token)
  return true
}

async function runInApp() {
  if (!readKey(KEY_URL) || !readKey(KEY_TOKEN)) {
    if (!(await setup())) return
  } else {
    const a = new Alert()
    a.title = 'SmartBudget'
    a.addAction('Anteprima')
    a.addAction('Cambia indirizzo o chiave')
    a.addDestructiveAction('Scollega e cancella i dati')
    a.addCancelAction('Annulla')
    const choice = await a.present()
    if (choice === -1) return
    if (choice === 1 && !(await setup())) return
    if (choice === 2) {
      for (const key of [KEY_URL, KEY_TOKEN]) if (Keychain.contains(key)) Keychain.remove(key)
      if (files.fileExists(cachePath)) files.remove(cachePath)
      await message('Scollegato', 'Chiave e dati salvati sono stati cancellati da questo iPhone.')
      return
    }
  }
  await buildWidget(await load()).presentMedium()
}

if (config.runsInWidget) Script.setWidget(buildWidget(await load()))
else await runInApp()
Script.complete()
