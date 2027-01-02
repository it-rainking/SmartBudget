// Arrotondamenti ("spiccioli") di Revolut. Hanno la stessa descrizione dei
// versamenti periodici ("To Robo portfolio"): li distingue solo l'importo.
// Da questa soglia in su è un versamento vero (categoria Investimenti).
export const ROBO_DEPOSIT_MIN = 50

/** Categoria di risparmio degli arrotondamenti: la legge anche il widget. */
export const SPICCIOLI_CATEGORY_NAME = 'Spiccioli'

export function isSpiccioliCategory(name: string): boolean {
  return name.trim().toLowerCase() === SPICCIOLI_CATEGORY_NAME.toLowerCase()
}
