# Un errore di caricamento non è uno zero

## Il problema
`kpis?.closingBalance ?? 0` è comodo, ma se la lettura fallisce mostra 0,00 €
come se fosse vero. Il caso peggiore erano i form: Impostazioni partiva da
"saldo iniziale 0" e "Salva" avrebbe sovrascritto quello reale. Lo stesso
all'accesso: lettura fallita, onboarding riproposto, saldo riscritto.

## Regole
- Tre stati distinti: in caricamento, dati presenti, dati mancanti.
- Offline React Query mette la query in pausa: `isLoading` e `isError` sono
  entrambi falsi. Controllare solo `isError` lascia passare gli zeri. Il test
  giusto è "non sta caricando e non ha dati".
- `undefined` = non letto, `null` = letto e assente. Solo il secondo autorizza i
  valori predefiniti in un form.
- Dato principale mancante: avviso al posto della pagina. Dato secondario
  mancante: pagina visibile con avviso.

## Tentativi doppi
Supabase riprova 3 volte (1+2+4 secondi) e React Query ripartiva da capo:
l'avviso arrivava dopo 15 secondi. `queryClient` ora non ripete gli errori di
rete già ritentati (`code` vuoto); gli altri errori hanno ancora un tentativo.

## Limite di 1000 righe
PostgREST tronca a 1000 senza errore, quindi un totale parziale sembra vero.
`fetchAllRows` legge tutte le pagine e serve un ordinamento stabile (`id`).

## Cache da invalidare
Il saldo disponibile dipende da `settings.initial_balance`: chi modifica le
impostazioni deve invalidare anche `monthly_kpis`.
