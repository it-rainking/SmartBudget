// Finto backend Supabase (Auth + PostgREST) per il controllo di layout mobile.
// Risponde con dati fittizi ma realistici; nessuna scrittura reale.
import http from 'node:http'

const PORT = Number(process.env.FAKE_SUPABASE_PORT || 54321)
const USER_ID = '00000000-0000-4000-8000-000000000001'
export const fakeUser = {
  id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'test@example.com',
  user_metadata: { full_name: 'Utente Test con un nome piuttosto lungo' }, app_metadata: {},
  created_at: '2025-01-01T00:00:00Z',
}

const now = new Date()
const y = now.getFullYear(), m = now.getMonth() + 1
const d = (day, mm = m, yy = y) => `${yy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`
const ts = '2025-01-01T00:00:00Z'
const base = { user_id: USER_ID, created_at: ts, updated_at: ts }

const cat = (id, name, icon, color, extra = {}) => ({ ...base, id, name, icon, color, sort_order: 0, is_active: true, ...extra })
const expense_categories = [
  cat('ec1', 'Alimentari', '🛒', '#f59e0b', { spending_group: 'essential' }),
  cat('ec2', 'Shopping e abbigliamento per tutta la famiglia', '🛍️', '#ec4899', { spending_group: 'optional' }),
  cat('ec3', 'Casa', '🏠', '#3b82f6', { spending_group: 'fixed' }),
  cat('ec4', 'Non categorizzato', '❓', '#71717a', { spending_group: null }),
]
const income_categories = [cat('ic1', 'Stipendio', '💼', '#10b981')]
const saving_categories = [cat('sc1', 'Fondo emergenza', '🏦', '#6366f1')]

let n = 0
const tx = (day, type, category_id, amount, description, extra = {}) => ({
  ...base, id: `t${++n}`, type, category_id, subcategory_id: null, amount, date: d(day), description,
  payment_method: 'Carta', tags: null, notes: null, is_recurring: false, recurring_id: null,
  recurring_expense_id: null, installment_plan_id: null, installment_number: null, installment_count: null,
  is_exceptional: false, import_source: null, external_id: null, ...extra,
})
const transactions = [
  tx(1, 'income', 'ic1', 2450, 'Stipendio mensile azienda S.r.l.'),
  tx(2, 'expense', 'ec3', 850, 'Affitto appartamento via Garibaldi', { is_recurring: true, payment_method: 'Bonifico' }),
  tx(3, 'expense', 'ec1', 9.9, 'Pane', { payment_method: 'Contanti' }),
  tx(5, 'expense', 'ec1', 20.9, 'Unes'),
  tx(5, 'expense', 'ec2', 90.1, 'Acquisto PayPal in 3 rate', { installment_plan_id: 'p1', installment_number: 1, installment_count: 3 }),
  tx(6, 'expense', 'ec1', 18.5, 'Famila'),
  tx(6, 'expense', 'ec1', 40.22, 'Unes'),
  tx(9, 'expense', 'ec2', 56, 'Pigiami Tezenis', { is_exceptional: true }),
  tx(10, 'expense', 'ec1', 11.7, 'Abbonamento cappuccino Pellegrini bar centrale stazione'),
  tx(10, 'expense', 'ec1', 1234.56, 'Spesa grande', { is_exceptional: true, is_recurring: true }),
  tx(11, 'saving', 'sc1', 200, 'Accantonamento'),
  tx(11, 'expense', null, 3.5, 'Caffè'),
]

const tables = {
  settings: [{ ...base, id: 's1', currency: 'EUR', locale: 'it-IT', initial_balance: 12500, onboarding_completed: true,
    notify_email: false, notify_telegram: false, telegram_chat_id: null, notification_email: null,
    payment_methods: ['Carta', 'Contanti', 'Bonifico', 'PayPal'] }],
  profiles: [{ id: USER_ID, email: 'test@example.com', full_name: 'Utente Test', avatar_url: null, created_at: ts, updated_at: ts }],
  expense_categories, income_categories, saving_categories, transactions,
  expense_subcategories: [],
  recurring_expenses: [{ ...base, id: 'r1', name: 'Affitto appartamento via Garibaldi', amount: 850, category_id: 'ec3',
    day_of_month: 2, frequency: 'monthly', start_date: d(1, 1), end_date: null, is_active: true, payment_method: 'Bonifico', notes: null }],
  goals: [{ ...base, id: 'g1', name: 'Vacanza estiva in Sardegna con tutta la famiglia', target_amount: 3000, current_amount: 1250,
    deadline: d(30, 6, y + 1), icon: '🏖️', color: '#10b981', is_completed: false, priority: 1, notes: null }],
  invoices: [], debt_items: [], monthly_budgets: [], monthly_budget_items: [], notifications: [],
  pension_comparisons: [], dismissed_duplicates: [], assets: [], holdings: [], manual_prices: [], fx_rates: [],
  price_snapshots: [], isin_ticker_lookup: [],
}

// Filtri PostgREST minimi (eq, gte, lte): bastano a far uscire il mese giusto.
function applyFilters(rows, params) {
  let out = rows
  for (const [key, raw] of params) {
    if (['select', 'order', 'limit', 'offset', 'or', 'and', 'columns', 'on_conflict'].includes(key)) continue
    const i = raw.indexOf('.')
    if (i < 0) continue
    const op = raw.slice(0, i), val = raw.slice(i + 1)
    out = out.filter(r => {
      if (!(key in r)) return true
      const v = r[key]
      if (op === 'eq') return String(v) === val
      if (op === 'gte') return String(v) >= val
      if (op === 'lte') return String(v) <= val
      if (op === 'gt') return String(v) > val
      if (op === 'lt') return String(v) < val
      if (op === 'is') return val === 'null' ? v == null : String(v) === val
      return true
    })
  }
  return out
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*',
    'access-control-allow-headers': '*', 'access-control-allow-methods': '*',
    'access-control-expose-headers': 'content-range', ...headers })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

export function start() { return http.createServer((req, res) => {
  if (process.env.DEBUG) console.log(req.method, req.url)
  if (req.method === 'OPTIONS') return send(res, 204)
  const url = new URL(req.url, `http://${req.headers.host}`)
  const p = url.pathname
  if (p.startsWith('/auth/v1/user')) return send(res, 200, fakeUser)
  if (p.startsWith('/auth/v1/.well-known/jwks.json')) return send(res, 200, { keys: [] })
  if (p.startsWith('/auth/v1/')) return send(res, 200, {})
  if (p.startsWith('/rest/v1/rpc/')) {
    const fn = p.split('/').pop()
    if (fn === 'get_balance_flow_before') return send(res, 200, 0)
    if (fn === 'get_investment_summary') return send(res, 200, [])
    return send(res, 200, null)
  }
  if (p.startsWith('/rest/v1/')) {
    const table = p.split('/')[3]
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 201, [])
    const rows = applyFilters(tables[table] ?? [], url.searchParams)
    const single = (req.headers.accept || '').includes('vnd.pgrst.object')
    if (single) return rows[0] ? send(res, 200, rows[0]) : send(res, 406, { code: 'PGRST116', message: 'no rows' })
    return send(res, 200, rows, { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` })
  }
  send(res, 404, { message: 'not found' })
}).listen(PORT, () => console.log(`fake supabase on :${PORT}`)) }
if (import.meta.url === `file://${process.argv[1]}`) start()
