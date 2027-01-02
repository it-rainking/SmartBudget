import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { secretsMatch } from '@/lib/security'

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

// POST /api/notifications/send
// Invia una notifica (email via Resend e/o Telegram) in base alle preferenze utente.
// Solo chiamate interne con CRON_SECRET (/process e /test): con la sessione di un
// utente si potrebbe spedire testo libero a un indirizzo qualsiasi.
// 502 se almeno un canale abilitato non ha consegnato.
export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || !authHeader || !secretsMatch(authHeader, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: { user_id?: string; title?: string; message?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { user_id, title, message } = body
  if (!user_id || !title || !message) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
  }
  if (title.length > 255 || message.length > 1000) {
    return NextResponse.json({ error: 'Fields too long' }, { status: 400 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  // Recupera le preferenze di notifica dell'utente
  const { data: settings, error } = await supabase
    .from('settings')
    .select('notify_email, notify_telegram, notification_email, telegram_chat_id')
    .eq('user_id', user_id)
    .single()

  if (error) {
    return NextResponse.json({ error: 'Settings not found' }, { status: 404 })
  }

  const results: Record<string, { ok: boolean; status?: number; error?: string }> = {}

  // Invio email se abilitato e indirizzo configurato
  if (settings?.notify_email && settings?.notification_email) {
    results.email = await sendEmail(settings.notification_email, title, message)
  }
  // Invio Telegram se abilitato e chat_id configurato
  if (settings?.notify_telegram && settings?.telegram_chat_id) {
    results.telegram = await sendTelegram(settings.telegram_chat_id, title, message)
  }

  const failed = Object.keys(results).filter((channel) => !results[channel].ok)
  if (failed.length > 0) {
    return NextResponse.json({ ok: false, error: `Invio non riuscito: ${failed.join(', ')}`, results }, { status: 502 })
  }
  return NextResponse.json({ ok: true, results })
}

// Invio email tramite Resend con contenuto HTML escapato
async function sendEmail(to: string, subject: string, text: string) {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'SmartBudget <onboarding@resend.dev>',
        to,
        subject,
        html: `<p>${escapeHtml(text)}</p>`,
      }),
    })
    return { status: res.status, ok: res.ok }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Email send failed' }
  }
}

// Invio messaggio tramite Telegram Bot API — senza parse_mode per evitare markdown injection
async function sendTelegram(chat_id: string, title: string, text: string) {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN not configured' }
  }
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id,
          text: `${title}\n${text}`,
        }),
      }
    )
    const data = await res.json()
    if (!res.ok) {
      return { status: res.status, ok: false, error: data?.description ?? 'Telegram send failed' }
    }
    return { status: res.status, ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Telegram send failed' }
  }
}
