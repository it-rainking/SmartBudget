# Widget iOS (Scriptable)

Widget medio per la schermata Home dell'iPhone: euro al giorno, settimana in corso, speso, spiccioli e altri saving del mese, tasto "+ Spesa". È pensato per un solo utente.

## 1. Variabili su Railway

Servizio SmartBudget, scheda Variables:

| Variabile | Valore |
|---|---|
| `WIDGET_TOKEN` | Chiave casuale di almeno 32 caratteri, per esempio da `openssl rand -hex 32` |
| `WIDGET_USER_ID` | Il tuo User UID: Supabase, Authentication, Users |
| `SUPABASE_SERVICE_ROLE_KEY` | Già presente se il cron dei prezzi funziona |

Con una chiave assente o più corta di 32 caratteri l'API risponde sempre 401. Tieni la chiave in un gestore di password: serve al passo 3.

## 2. Spiccioli già importati (facoltativo)

Dalla v0.5.0 l'import Revolut mette i versamenti "To Robo portfolio" sotto 50 € nella categoria di risparmio "Spiccioli". Per spostare quelli già presenti segui le istruzioni in testa a `supabase/fix_spiccioli_robo.sql`: prima mostra l'elenco, poi modifica.

## 3. iPhone

1. Installa Scriptable dall'App Store.
2. Crea uno script, incolla il contenuto di `scriptable/smartbudget-widget.js` e chiamalo "SmartBudget".
3. Avvialo: chiede l'indirizzo dell'app (`https://...`) e la chiave, poi mostra l'anteprima.
4. Sulla schermata Home aggiungi il widget Scriptable di formato **medio**.
5. Tieni premuto il widget, scegli Modifica widget e in "Script" seleziona "SmartBudget".

Riaprendo lo script si può vedere l'anteprima, cambiare la chiave o cancellare chiave e dati dal telefono.

## Come leggerlo

- **Al giorno**: residuo del portamonete diviso per i giorni che mancano a fine mese.
- **Residuo del mese**: sostituisce gli euro al giorno se l'ultima spesa variabile ha più di 3 giorni. Affitto, abbonamenti e rate non contano.
- **Sforato nel mese**: spese variabili oltre il budget.
- **Speso**: tutte le spese del mese, come nella dashboard.
- **Spiccioli**: risparmi nella categoria "Spiccioli"; "-" se nel mese non ce ne sono ancora.
- **Altri saving**: il resto dei risparmi.
- **Dati del ...**: manca la rete, i valori sono quelli dell'ultima lettura.

Il widget chiede un aggiornamento ogni 30 minuti, ma decide iOS quando eseguirlo.

## Telefono perso

Cambia `WIDGET_TOKEN` su Railway. Alla prima richiesta rifiutata il widget cancella gli importi salvati; se il telefono resta senza rete, l'ultimo dato rimane sul dispositivo.
