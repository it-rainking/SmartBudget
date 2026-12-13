# Doppioni a step e padding delle modali

## Doppioni (src/lib/duplicates.ts)
- Prima: ogni coppia valutata da sola, la stessa transazione poteva stare in più coppie
  (14/11 da 4,50 abbinata sia al 14/11 da 5,00 sia al 15/11 da 5,00).
- Ora: abbinamento a 4 step, ogni transazione usata una sola volta:
  1. importo uguale al centesimo, stesso giorno (gruppi 2+);
  2. importo simile + descrizione simile, stesso giorno (coppie);
  3. importo uguale, entro ±3 giorni (gruppi 2+; venerdì sera contabilizzato il lunedì);
  4. importo simile + descrizione simile, entro ±2 giorni (coppie).
- Gruppi solo con importi uguali: l'uguaglianza è transitiva, la somiglianza no
  (4,25 ~ 4,50 ~ 4,70 diventerebbe un gruppo unico). Negli step "simili" vince la coppia
  con scarto d'importo minore, poi con meno giorni.
- Esclusa la coppia con stessa import_source ed external_id diversi: per la banca sono
  due movimenti. Toglie i falsi positivi tipo Robo portfolio / EasyPark.
- Le coppie già confermate entrano nella funzione (prima la pagina le filtrava dopo):
  altrimenti una coppia scartata "occupa" le sue righe e nasconde abbinamenti validi.
- Risultato: DuplicateGroup { key, items, reason, dayGap, pairKeys }. "Non è un doppione"
  su un gruppo di 3 salva le 3 coppie interne in dismissed_duplicates (nessuna migrazione).
- Le costanti AMOUNT_TOLERANCE/AMOUNT_MAX_DAY_GAP/DESCRIPTION_MAX_DAY_GAP restano per
  src/lib/import/dedupe.ts, che confronta righe importate con quelle salvate (non toccato).

## Modale (src/components/ui/Modal.tsx)
- Il pannello aveva `pb-[env(safe-area-inset-bottom)] sm:pb-0`: sovrascriveva il `p-6`
  passato in className, su desktop il padding inferiore era 0 e i bottoni toccavano il bordo.
- Ora la safe area è un distanziatore in fondo, solo sotto `sm`. Regola generale: un
  componente contenitore non deve impostare padding che il chiamante passa in className.
- Verifica: build con Supabase finto (scripts/mobile-check), Playwright a 1280px misura
  24px tra i bottoni e il bordo del pannello.
