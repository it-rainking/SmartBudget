# Percentuali, scadenze e valute

## 100% vuol dire finito
`Math.round(99,6)` fa 100, e l'obiettivo sembra raggiunto quando mancano 4 euro.
Per un avanzamento si arrotonda per difetto. Il calcolo va fatto in centesimi:
0,29 × 100 in virgola mobile è 28,999..., e per difetto diventerebbe 28.

## L'eccedenza non si sposta
1.500 su 1.000 più 0 su 1.000 dava 75%. Il secondo obiettivo però è a zero:
ognuno conta al massimo per il proprio target, quindi 50%.

## Una scadenza vale fino a fine giornata
Il confronto era fra mesi: a dicembre, "31 dicembre" risultava già superata. Le
differenze in giorni si calcolano in UTC, perché con le date locali il cambio
dell'ora aggiunge un giorno.

## Una percentuale ha sempre una base
Un titolo che sale del 10% e oggi vale 110 ha guadagnato 10, non 11: la base è
la chiusura precedente. Da un valore finale si torna indietro dividendo.

## Il prezzo ha la sua valuta
Lo stesso ISIN può essere comprato in euro e quotato in dollari o in pence. Il
P&L confrontava numeri di valute diverse. Prima si converte, poi si confronta;
se il cambio manca, meglio il costo di carico dichiarato che un prezzo sbagliato.
"GBp" sono pence e "GBP" sterline: la maiuscola vale un fattore 100.

## Un form deve salvare ciò che mostra
La modifica di un obiettivo mostrava importo, tipo e note ma salvava solo nome e
target, e la scadenza non si poteva togliere.
