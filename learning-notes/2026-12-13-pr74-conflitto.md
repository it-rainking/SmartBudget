# PR #74: conflitto con main

- Causa: #73 (import Fineco/Revolut) e #74 hanno aggiunto import diversi nelle stesse righe di ImportCSVModal.tsx.
- Soluzione: tenere entrambi i blocchi; i due flussi (estratto conto e CSV/OFX generico) convivono nella stessa funzione di lettura file.
- Il branch di un PR altrui non si riscrive: si fa merge di main su un branch nuovo e si apre un PR che lo sostituisce.
- `npm run build` in locale senza .env.local fallisce al prerender: servono NEXT_PUBLIC_SUPABASE_URL e _ANON_KEY (anche fittizie).
