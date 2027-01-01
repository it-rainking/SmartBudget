import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'

// Redirect relativo: dietro il proxy di Railway l'origine di request.url è
// l'indirizzo interno del server (https://localhost:PORTA), non il dominio pubblico.
const redirectTo = (path: string) =>
  new NextResponse(null, { status: 307, headers: { Location: path } })

// Solo percorsi interni: i browser leggono sia "//host" sia "/\host" come un
// altro sito e ignorano tab e a capo. Solo ASCII stampabile, perché il valore
// finisce in un header.
const isInternalPath = (path: string) => /^\/(?![/\\])[\x20-\x7e]*$/.test(path)

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const nextParam = searchParams.get('next') ?? '/dashboard/mensile'
  const next = isInternalPath(nextParam) ? nextParam : '/dashboard/mensile'

  if (code) {
    const supabase = await createServerSupabaseClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return redirectTo(next)
    }
  }

  // Return the user to an error page with instructions
  return redirectTo('/login?error=auth_callback_error')
}
