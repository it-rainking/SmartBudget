// Controllo di layout mobile: apre ogni pagina protetta su più telefoni
// simulati e segnala gli elementi che escono dallo schermo in orizzontale.
// Uso: vedi scripts/mobile-check/README.md
import { createRequire } from 'node:module'
// Playwright non è tra le dipendenze del progetto: usa quello installato
// globalmente (npm i -g playwright) o nel progetto, se presente.
const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright')
import { fakeUser } from './fake-supabase.mjs'

const APP = process.env.APP_URL || 'http://localhost:3000'
const SUPA_HOST = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost:54321').hostname.split('.')[0]
const PAGES = ['/dashboard/mensile', '/dashboard/annuale', '/transazioni', '/spese-ricorrenti', '/obiettivi',
  '/investimenti', '/fondo-pensione', '/istruzioni', '/settings']
// Stati che compaiono solo dopo un tocco
const ACTIONS = {
  '/transazioni': [['filtri aperti', (page) => page.getByRole('button', { name: 'Filtri' }).click()]],
}
const DEVICES = [
  ['iPhone SE (320)', { ...devices['iPhone SE'], viewport: { width: 320, height: 568 } }],
  ['iPhone 15 (393)', devices['iPhone 15']],
  ['iPhone 15 Pro Max (430)', devices['iPhone 15 Pro Max']],
  ['Pixel 7 (412)', devices['Pixel 7']],
]

const b64url = (s) => Buffer.from(s).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const jwt = [b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
  b64url(JSON.stringify({ sub: fakeUser.id, role: 'authenticated', aud: 'authenticated', exp, email: fakeUser.email })),
  b64url('firma-finta')].join('.')
const session = { access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: fakeUser }
const cookie = { name: `sb-${SUPA_HOST}-auth-token`, value: 'base64-' + b64url(JSON.stringify(session)),
  url: APP, sameSite: 'Lax' }

const measure = (page) => page.evaluate(() => {
  const vw = document.documentElement.clientWidth
  // Elementi più a destra del viewport, esclusi quelli dentro un contenitore che li ritaglia
  // e quelli fissi (header, barra in basso): seguono la pagina allargata, non la causano
  const clipped = (el) => {
    if (getComputedStyle(el).position === 'fixed') return true
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflowX !== 'visible' || s.position === 'fixed') return true
    }
    return false
  }
  const offenders = []
  for (const el of document.querySelectorAll('body *')) {
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.right <= vw + 1 || clipped(el)) continue
    const s = getComputedStyle(el)
    if (s.visibility === 'hidden' || s.display === 'none') continue
    offenders.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 110),
      text: (el.textContent || '').trim().slice(0, 40), right: Math.round(rect.right) })
  }
  return { vw, offenders: offenders.slice(0, 6) }
})
const browser = await chromium.launch()
let problems = 0
for (const [label, device] of DEVICES) {
  const ctx = await browser.newContext({ ...device, colorScheme: 'dark', bypassCSP: true }) // la CSP ammette solo *.supabase.co
  await ctx.addCookies([cookie])
  const page = await ctx.newPage()
  for (const path of PAGES) {
    await page.goto(APP + path, { waitUntil: 'networkidle' })
    await page.waitForTimeout(400)
    if (!page.url().includes(path)) { console.log(`?? ${label} ${path}: redirect a ${page.url()}`); problems++; continue }
    const states = [['', async () => {}], ...(ACTIONS[path] ?? [])]
    for (const [state, act] of states) {
      await act(page)
      await page.waitForTimeout(200)
      const r = await measure(page)
      const where = `${label} ${path}${state ? ` (${state})` : ''}`
      // html e body ritagliano (overflow-x: clip): conta chi sfora, non la larghezza della pagina
      if (r.offenders.length) {
        problems++
        console.log(`XX ${where}: elementi oltre i ${r.vw}px dello schermo`)
        for (const o of r.offenders) console.log(`     <${o.tag} class="${o.cls}"> right=${o.right} "${o.text}"`)
      } else console.log(`ok ${where}`)
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${label.split(' ')[0]}${label.match(/\d+/)}${path.replace(/\//g, '_')}.png` })
  }
  await ctx.close()
}
await browser.close()
console.log(problems ? `\n${problems} problemi` : '\nNessuna pagina esce dallo schermo')
process.exit(problems ? 1 : 0)
