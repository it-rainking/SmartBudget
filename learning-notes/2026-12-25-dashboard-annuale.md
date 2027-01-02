# Confrontare solo periodi uguali

## Stesso periodo
Ad aprile la pagina confrontava 4 mesi del 2026 con i 12 del 2025: tutto
sembrava in calo. Un anno in corso va confrontato con lo stesso tratto
dell'anno prima. All'ultimo giorno del mese vale il mese intero, altrimenti il
29 febbraio sparirebbe. Se l'anno prima parte da settembre il confronto resta
parziale: meglio dirlo che nasconderlo.

## Minimo e massimo: prima i candidati
"Mese peggiore" ordinava tutti e 12 i mesi, compresi quelli vuoti (saldo 0) e
quello in corso, dove lo stipendio può mancare. Prima si decide chi può
partecipare (mesi conclusi con movimenti), poi si cerca l'estremo. Con zero
candidati la risposta è "—" con il motivo, non un mese a caso. Un picco invece
può stare nel mese in corso: una volta raggiunto, resta.

## Stessa parola, stessa formula
"Saldo netto" toglieva i debiti nella mensile ma non nell'annuale. Ora la
formula è una e il test controlla che la somma dei mesi sia il totale.

## Assente non è zero, anche nei grafici
I mesi futuri senza movimenti valgono `null`: la linea si ferma invece di
crollare a zero.

## Provare con un'altra data
`page.clock.setFixedTime` blocca anche le animazioni: i grafici restano a zero
negli screenshot. Con `page.clock.install` il tempo scorre.
