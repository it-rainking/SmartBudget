# Widget iOS con Scriptable

- **Un widget non ha sessione.** I cookie Supabase vivono nel browser, quindi l'API usa una chiave propria (`WIDGET_TOKEN`) e la service role key. Quest'ultima scavalca la RLS: il filtro `user_id` in ogni query è l'unica protezione.
- **Stesso numero in due posti = stessa funzione.** Stima delle entrate e uscite fisse attese stavano tra hook e pagina. Ora la stima è in `src/lib/finance/monthly.ts` e le uscite fisse in `src/lib/monthlyPlan.ts`, usati da dashboard e widget. Verifica: testo della dashboard identico prima e dopo, su due build affiancate.
- **Un dato preciso su basi vecchie inganna.** Se le spese non sono aggiornate, gli euro al giorno sono troppo ottimistici: dopo 3 giorni il widget passa al residuo. Le spese fisse non contano, perché si registrano da sole.
- **`null` e zero sono diversi.** Gli spiccioli arrivano solo con l'import: "-" dice "non ancora caricati", "0 €" sembrerebbe un dato reale.
- **La regola sta nell'import, il widget legge la categoria.** Arrotondamenti e versamenti hanno la stessa descrizione e li separa solo la soglia di 50 €. Usando la categoria, una correzione fatta a mano vale anche nel widget.
- **Fuso orario.** Il server è in UTC: "oggi" va calcolato su Europe/Rome, altrimenti dopo mezzanotte risulta ancora ieri.
- **Limite.** Per più utenti servirà una tabella di chiavi per utente (solo hash, revocabili) al posto delle variabili d'ambiente.
- **Un conflitto di merge può nascondere due regole per lo stesso numero.** `main` aveva sostituito la media delle entrate con la mediana dei mesi chiusi. Tenere entrambe le versioni avrebbe compilato, ma widget e dashboard avrebbero dato importi diversi: una delle due va tolta.
