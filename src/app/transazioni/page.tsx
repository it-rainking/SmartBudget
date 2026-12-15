'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { Upload, Pencil, Trash2, ChevronLeft, ChevronRight, Plus, Copy, X, Search, SlidersHorizontal, Receipt, Tag, Repeat, Zap, ArrowUp, ArrowDown } from 'lucide-react'
import { DashboardLayout } from '@/components/DashboardLayout'
import {
  useTransactions,
  useCreateTransaction,
  useCreateInstallmentPlan,
  useUpdateTransaction,
  useDeleteTransaction,
  useDeleteInstallmentPlan,
  useConvertToInstallmentPlan,
} from '@/hooks/useTransactions'
import { useIncomeCategories, useExpenseCategories, useSavingCategories, useInitializeCategories } from '@/hooks/useCategories'
import { useRecurringExpenses, useCreateRecurringExpense } from '@/hooks/useRecurringExpenses'
import { useDismissedDuplicates, useDismissDuplicates, useRestoreDuplicates } from '@/hooks/useDismissedDuplicates'
import { useCancelRemainingInstallments } from '@/hooks/useInstallments'
import { PAYPAL_INSTALLMENT_MIN, PAYPAL_INSTALLMENT_MAX } from '@/lib/installments'
import { comparePair, findPossibleDuplicates, type DuplicateReason } from '@/lib/duplicates'
import { useToast } from '@/components/Toast'
import { useSettings } from '@/hooks/useSettings'
import { useSelectedMonth } from '@/hooks/useSelectedMonth'
import { MonthSwitcher } from '@/components/MonthSwitcher'
import { OPEN_FULL_FORM_EVENT } from '@/components/QuickAddSheet'
import { CategoryHint } from '@/components/CategoryHint'
import {
  formatCurrency,
  formatDate,
  getLocalDateString,
  getPaymentMethods,
  installmentDates,
  isPaypalMethod,
  splitInstallments,
  findSimilarRecurringExpense,
  PAYPAL_INSTALLMENT_COUNT,
} from '@/lib/utils'
import type { TransactionType, Transaction } from '@/types'
import { Button, Card, EmptyState, Modal, Skeleton } from '@/components/ui'
import { SwipeRow } from '@/components/ui/SwipeRow'
import dynamic from 'next/dynamic'

// Parser CSV/OFX e anteprima servono solo quando si apre l'import
const ImportCSVModal = dynamic(() => import('@/components/ImportCSVModal').then((m) => m.ImportCSVModal), { ssr: false })

const PAGE_SIZE = 20
const UNCATEGORIZED = '__uncategorized__'
const DUPLICATE_REASON_LABEL: Record<DuplicateReason, string> = {
  same_day_equal: 'Stesso importo, stesso giorno',
  same_day_similar: 'Importo simile, stesso giorno',
  near_equal: 'Stesso importo, giorni vicini',
  near_similar: 'Importo simile, giorni vicini',
}

// "Sab 10 ottobre" per le intestazioni dei giorni nella lista
function formatDayHeading(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'long' })
}

// Estrae il messaggio reale da un errore Supabase/JS: senza, ogni problema
// diventa un generico "errore" impossibile da diagnosticare.
function errorMessage(err: unknown): string {
  // Colonne delle rate assenti: il DB non ha ancora la migrazione delle spese
  // a rate. Senza questa traduzione l'utente vedrebbe solo un errore tecnico.
  if (err && typeof err === 'object') {
    const { code, message } = err as { code?: unknown; message?: unknown }
    if (
      (code === '42703' || code === 'PGRST204') &&
      typeof message === 'string' &&
      message.includes('installment')
    ) {
      return 'il database non ha ancora i campi delle rate: esegui supabase/migrate_paypal_installments.sql nel SQL Editor di Supabase'
    }
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return 'errore sconosciuto'
}

export default function TransazioniPage() {
  // Mese condiviso con la dashboard tramite l'URL (?m=YYYY-MM)
  const { month: selectedMonth, year: selectedYear } = useSelectedMonth()
  const [showForm, setShowForm] = useState(false)
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null)
  const [showImport, setShowImport] = useState(false)
  const [filterType, setFilterType] = useState<TransactionType | ''>('')
  const [filterCategoryId, setFilterCategoryId] = useState('')
  const [filterPaymentMethod, setFilterPaymentMethod] = useState('')
  const [filterExceptional, setFilterExceptional] = useState<'' | 'only' | 'exclude'>('')
  const [filterMinAmount, setFilterMinAmount] = useState('')
  const [filterMaxAmount, setFilterMaxAmount] = useState('')
  const [filterDayFrom, setFilterDayFrom] = useState('')
  const [filterDayTo, setFilterDayTo] = useState('')
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [confirmDelete, setConfirmDelete] = useState<Transaction | null>(null)

  const { showToast } = useToast()
  const { data: settings } = useSettings()
  const currency = settings?.currency || 'EUR'
  const paymentMethods = getPaymentMethods(settings?.payment_methods)

  // Form state
  const [formType, setFormType] = useState<TransactionType>('expense')
  const [formCategoryId, setFormCategoryId] = useState('')
  const [formAmount, setFormAmount] = useState('')
  const [formDate, setFormDate] = useState(getLocalDateString())
  const [formDescription, setFormDescription] = useState('')
  const [formPaymentMethod, setFormPaymentMethod] = useState('')
  const [formIsRecurring, setFormIsRecurring] = useState(false)
  const [formIsInstallment, setFormIsInstallment] = useState(false)
  const [formIsExceptional, setFormIsExceptional] = useState(false)
  // Cosa fare col modello ricorrente quando si aggiunge una spesa: collegare
  // a un modello simile già presente nel pannello, crearne uno nuovo, oppure
  // registrare solo questa transazione senza toccare il pannello.
  const [recurringChoice, setRecurringChoice] = useState<'link' | 'new' | 'skip'>('link')
  // Quando non c'è nessun modello simile, propone (senza forzare) di salvarla
  // anche nel pannello Spese ricorrenti
  const [saveAsRecurringTemplate, setSaveAsRecurringTemplate] = useState(false)

  // Il pagamento a rate è offerto solo dove esiste davvero: spese pagate con
  // PayPal. In modifica di una spesa singola diventa "converti in rate"; su una
  // rata non si propone, perché il piano esiste già.
  const isEditingInstallment = !!editingTransaction?.installment_plan_id
  // Il toggle è sempre visibile sulle spese, così lo si trova anche prima di
  // aver scelto il metodo: attivarlo imposta PayPal come metodo di pagamento.
  const showInstallmentToggle = formType === 'expense' && !isEditingInstallment
  const canUseInstallments = showInstallmentToggle && isPaypalMethod(formPaymentMethod)

  // Queries
  const { data: transactions, isLoading } = useTransactions({
    month: selectedMonth,
    year: selectedYear,
    type: filterType || undefined,
    payment_method: filterPaymentMethod || undefined,
    exceptional: filterExceptional || undefined,
  })
  const { data: incomeCategories, isLoading: incomeCategoriesLoading } = useIncomeCategories()
  const { data: expenseCategories, isLoading: expenseCategoriesLoading } = useExpenseCategories()
  const { data: savingCategories, isLoading: savingCategoriesLoading } = useSavingCategories()
  const categoriesLoading = incomeCategoriesLoading || expenseCategoriesLoading || savingCategoriesLoading
  const { data: recurringExpenses } = useRecurringExpenses()

  // Mutations
  const createTransaction = useCreateTransaction()
  const createInstallmentPlan = useCreateInstallmentPlan()
  const updateTransaction = useUpdateTransaction()
  const deleteTransaction = useDeleteTransaction()
  const deleteInstallmentPlan = useDeleteInstallmentPlan()
  const convertToInstallmentPlan = useConvertToInstallmentPlan()
  const cancelRemainingInstallments = useCancelRemainingInstallments()
  const initializeCategories = useInitializeCategories()
  const createRecurringExpense = useCreateRecurringExpense()

  // Il pulsante Salva deve mostrarsi "in corso" per ogni mutation coinvolta nel
  // salvataggio: senza createRecurringExpense sembrava non rispondere durante
  // la creazione del modello di spesa ricorrente.
  const isSaving =
    createTransaction.isPending ||
    createInstallmentPlan.isPending ||
    convertToInstallmentPlan.isPending ||
    updateTransaction.isPending ||
    createRecurringExpense.isPending

  // Solo in creazione (non in modifica): se marco la spesa come ricorrente,
  // verifico se nel pannello Spese ricorrenti esiste già un modello simile
  // (stessa categoria, importo entro il 10%) per evitare doppioni.
  const amountForMatch = parseFloat(formAmount)
  const similarRecurringExpense =
    !editingTransaction && formType === 'expense' && formIsRecurring && !formIsInstallment && !isNaN(amountForMatch)
      ? findSimilarRecurringExpense(recurringExpenses ?? [], formCategoryId, amountForMatch)
      : null

  // Il suggerimento cambia man mano che l'utente modifica categoria/importo:
  // di default si propone di collegarsi al modello trovato.
  useEffect(() => {
    setRecurringChoice('link')
  }, [similarRecurringExpense?.id])

  // Se il contesto cambia (tipo o metodo di pagamento diverso, apertura in
  // modifica) il flag rate non è più applicabile: si spegne.
  useEffect(() => {
    if (!canUseInstallments) setFormIsInstallment(false)
  }, [canUseInstallments])

  // Metodo PayPal da usare quando si attiva il toggle da un altro metodo:
  // quello dell'elenco dell'utente (può averlo rinominato), altrimenti "PayPal"
  const paypalMethod = paymentMethods.find((m) => isPaypalMethod(m)) ?? 'PayPal'

  // Cambiando mese (anche dall'header mobile) si riparte dalla prima pagina
  useEffect(() => { setCurrentPage(1) }, [selectedMonth, selectedYear])

  // Tasto "/" porta il cursore nella ricerca (desktop). Il tasto N per un
  // nuovo movimento è globale, in DashboardLayout.
  const searchInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      if (document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // "Più opzioni" dall'inserimento rapido: apre il form completo precompilato.
  // Arriva con ?nuova=1 nell'URL (da un'altra pagina, poi i parametri vengono
  // tolti e resta solo l'eventuale mese ?m=) o con un evento se questa pagina
  // è già aperta.
  useEffect(() => {
    const openPrefilled = (params: URLSearchParams) => {
      const tipo = params.get('tipo')
      if (tipo === 'income' || tipo === 'expense' || tipo === 'saving') setFormType(tipo)
      const importo = params.get('importo')
      if (importo && !isNaN(parseFloat(importo))) setFormAmount(importo)
      const categoria = params.get('categoria')
      if (categoria) setFormCategoryId(categoria)
      const descrizione = params.get('descrizione')
      if (descrizione) setFormDescription(descrizione)
      const data = params.get('data')
      if (data && /^\d{4}-\d{2}-\d{2}$/.test(data)) setFormDate(data)
      const metodo = params.get('metodo')
      if (metodo) setFormPaymentMethod(metodo)
      setEditingTransaction(null)
      setShowForm(true)
    }

    const params = new URLSearchParams(window.location.search)
    if (params.get('nuova') === '1') {
      openPrefilled(params)
      for (const key of ['nuova', 'tipo', 'importo', 'categoria', 'descrizione', 'data', 'metodo']) params.delete(key)
      const query = params.toString()
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
    }

    const onEvent = (e: Event) => openPrefilled(new URLSearchParams((e as CustomEvent<string>).detail))
    window.addEventListener(OPEN_FULL_FORM_EVENT, onEvent)
    return () => window.removeEventListener(OPEN_FULL_FORM_EVENT, onEvent)
  }, [])

  // Check if categories exist (while categories are still loading, assume
  // they exist to avoid flashing the "missing categories" banner/re-init
  // button for a returning user who already has them)
  const hasCategories = categoriesLoading || (incomeCategories?.length || 0) > 0 ||
                        (expenseCategories?.length || 0) > 0 ||
                        (savingCategories?.length || 0) > 0

  // "Non categorizzato" comprende sia le transazioni senza categoria sia quelle
  // assegnate alla categoria omonima (usata dall'import per le spese)
  const uncategorizedIds = new Set(
    (expenseCategories ?? []).filter(c => c.name.trim().toLowerCase() === 'non categorizzato').map(c => c.id)
  )

  // Filtra client-side per descrizione, range importo e categoria
  const filteredTransactions = transactions?.filter(t => {
    if (searchTerm && !t.description?.toLowerCase().includes(searchTerm.toLowerCase())) return false
    if (filterMinAmount && t.amount < parseFloat(filterMinAmount)) return false
    if (filterMaxAmount && t.amount > parseFloat(filterMaxAmount)) return false
    if (filterCategoryId === UNCATEGORIZED && t.category_id && !uncategorizedIds.has(t.category_id)) return false
    if (filterCategoryId && filterCategoryId !== UNCATEGORIZED && t.category_id !== filterCategoryId) return false
    // Filtro per giorno / range di giorni del mese (t.date è 'YYYY-MM-DD')
    if (filterDayFrom || filterDayTo) {
      const day = Number(t.date.split('-')[2])
      if (filterDayFrom && day < parseInt(filterDayFrom, 10)) return false
      if (filterDayTo && day > parseInt(filterDayTo, 10)) return false
    }
    return true
  })

  const allCategories = [
    ...(incomeCategories ?? []),
    ...(expenseCategories ?? []),
    ...(savingCategories ?? []),
  ]

  const totalPages = Math.ceil((filteredTransactions?.length ?? 0) / PAGE_SIZE)
  // Eliminando l'ultima voce dell'ultima pagina, quella pagina sparisce: si
  // mostra l'ultima esistente invece di una lista vuota
  const page = Math.min(currentPage, Math.max(totalPages, 1))
  const paginatedTransactions = filteredTransactions?.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE
  )
  // Lista raggruppata per giorno. Il totale del giorno è calcolato sull'intero
  // elenco filtrato: un giorno spezzato tra due pagine mostra lo stesso totale
  // su entrambe. Entrate in positivo, spese/risparmi/debiti in negativo.
  const dayTotals = new Map<string, number>()
  for (const t of filteredTransactions ?? []) {
    const signed = t.type === 'income' ? t.amount : -t.amount
    dayTotals.set(t.date, Math.round(((dayTotals.get(t.date) ?? 0) + signed) * 100) / 100)
  }
  const pageDayGroups: { date: string; items: Transaction[] }[] = []
  for (const t of paginatedTransactions ?? []) {
    const last = pageDayGroups[pageDayGroups.length - 1]
    if (last && last.date === t.date) last.items.push(t)
    else pageDayGroups.push({ date: t.date, items: [t] })
  }
  // Una sola riga aperta con lo swipe alla volta
  const [swipedRowId, setSwipedRowId] = useState<string | null>(null)

  // Filtri attivi, mostrati come chip rimovibili e contati sul pulsante Filtri
  const typeLabels: Record<string, string> = { income: 'Entrate', expense: 'Spese', saving: 'Risparmi' }
  const activeFilters: { key: string; label: string; clear: () => void }[] = [
    filterType && { key: 'type', label: typeLabels[filterType] ?? filterType, clear: () => setFilterType('') },
    filterCategoryId && {
      key: 'category',
      label: filterCategoryId === UNCATEGORIZED ? 'Non categorizzato' : (allCategories.find(c => c.id === filterCategoryId)?.name ?? 'Categoria'),
      clear: () => setFilterCategoryId(''),
    },
    filterPaymentMethod && { key: 'method', label: filterPaymentMethod, clear: () => setFilterPaymentMethod('') },
    filterExceptional && { key: 'exceptional', label: filterExceptional === 'only' ? 'Solo eccezionali' : 'Solo ordinari', clear: () => setFilterExceptional('') },
    filterMinAmount && { key: 'min', label: `Da ${filterMinAmount} €`, clear: () => setFilterMinAmount('') },
    filterMaxAmount && { key: 'max', label: `Fino a ${filterMaxAmount} €`, clear: () => setFilterMaxAmount('') },
    (filterDayFrom || filterDayTo) && {
      key: 'days',
      label: `Giorni ${filterDayFrom || '1'}–${filterDayTo || '31'}`,
      clear: () => { setFilterDayFrom(''); setFilterDayTo('') },
    },
  ].filter((f): f is { key: string; label: string; clear: () => void } => !!f)
  const clearAllFilters = () => {
    setFilterType('')
    setFilterCategoryId('')
    setFilterPaymentMethod('')
    setFilterExceptional('')
    setFilterMinAmount('')
    setFilterMaxAmount('')
    setFilterDayFrom('')
    setFilterDayTo('')
    setCurrentPage(1)
  }

  // Possibili doppioni sulle transazioni del mese caricate (prima dei filtri
  // client-side: una ricerca testuale non deve nascondere un doppione)
  const { data: dismissed } = useDismissedDuplicates()
  const dismissDuplicates = useDismissDuplicates()
  const restoreDuplicates = useRestoreDuplicates()
  const [showDuplicates, setShowDuplicates] = useState(false)
  // Coppie spuntate come "non doppioni", in attesa del tasto Conferma
  const [checkedDuplicates, setCheckedDuplicates] = useState<Set<string>>(new Set())
  // Le coppie confermate entrano nell'abbinamento: una transazione scartata
  // con una riga può ancora abbinarsi a un'altra negli step successivi
  const duplicatePairs = useMemo(
    () => findPossibleDuplicates(transactions ?? [], dismissed?.keys),
    [transactions, dismissed?.keys]
  )
  // Coppie del mese già confermate: ripristinabili in caso di errore
  const dismissedInMonth = useMemo(() => {
    if (!dismissed) return []
    const ids = new Set((transactions ?? []).map(t => t.id))
    return [...dismissed.keys].filter(k => k.split('|').every(id => ids.has(id)))
  }, [dismissed, transactions])
  const checkedGroups = duplicatePairs.filter(p => checkedDuplicates.has(p.key))
  const checkedVisible = checkedGroups.flatMap(p => p.pairKeys)

  const toggleDuplicateCheck = (key: string) => {
    setCheckedDuplicates(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const handleConfirmNotDuplicates = async () => {
    try {
      await dismissDuplicates.mutateAsync({ keys: checkedVisible, synced: dismissed?.synced ?? false })
      setCheckedDuplicates(new Set())
      showToast(checkedGroups.length === 1 ? 'Segnato come non doppione' : `${checkedGroups.length} gruppi segnati come non doppioni`, 'success')
    } catch (err) {
      showToast(`Conferma non salvata: ${errorMessage(err)}`, 'error')
    }
  }

  const handleRestoreDuplicates = async () => {
    try {
      await restoreDuplicates.mutateAsync({ keys: dismissedInMonth, synced: dismissed?.synced ?? false })
      setShowDuplicates(true)
    } catch (err) {
      showToast(`Ripristino non riuscito: ${errorMessage(err)}`, 'error')
    }
  }

  const getCategories = () => {
    switch (formType) {
      case 'income':
        return incomeCategories || []
      case 'expense':
        return expenseCategories || []
      case 'saving':
        return savingCategories || []
      default:
        return []
    }
  }

  const getCategoryName = (categoryId: string, type: TransactionType) => {
    let categories: { id: string; name: string; icon?: string | null }[] = []
    switch (type) {
      case 'income':
        categories = incomeCategories || []
        break
      case 'expense':
        categories = expenseCategories || []
        break
      case 'saving':
        categories = savingCategories || []
        break
    }
    const cat = categories.find(c => c.id === categoryId)
    return cat ? `${cat.icon || ''} ${cat.name}` : 'Categoria'
  }

  // Apre il form in modalità modifica pre-popolando i campi
  const openEditForm = (transaction: Transaction) => {
    setEditingTransaction(transaction)
    setFormType(transaction.type)
    setFormCategoryId(transaction.category_id || '')
    setFormAmount(String(transaction.amount))
    setFormDate(transaction.date)
    setFormDescription(transaction.description || '')
    setFormPaymentMethod(transaction.payment_method || '')
    setFormIsRecurring(transaction.is_recurring || false)
    setFormIsExceptional(transaction.is_exceptional || false)
    setShowForm(true)
  }

  // Resetta il form e chiude il modal
  const closeForm = () => {
    setFormAmount('')
    setFormDescription('')
    setFormCategoryId('')
    setFormPaymentMethod('')
    setFormDate(getLocalDateString())
    setFormIsRecurring(false)
    setFormIsInstallment(false)
    setFormIsExceptional(false)
    setRecurringChoice('link')
    setSaveAsRecurringTemplate(false)
    setEditingTransaction(null)
    setShowForm(false)
  }

  // Guardia sincrona contro il doppio invio: il pulsante si disabilita solo
  // al render successivo (isPending), che su tap doppi ravvicinati (mobile)
  // può arrivare dopo che il secondo submit è già partito, creando due piani
  // di rate identici per lo stesso acquisto. Il ref blocca il rientro subito,
  // senza aspettare il re-render.
  const isSubmittingRef = useRef(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (isSubmittingRef.current) return
    isSubmittingRef.current = true

    // L'aggiunta al pannello Spese ricorrenti è un'operazione accessoria:
    // viene eseguita DOPO che la transazione è stata salvata, così un errore
    // sul modello (o una chiamata lenta) non fa più perdere la spesa appena
    // inserita né blocca il pulsante Salva.
    let addRecurringTemplate: (() => Promise<void>) | null = null

    try {
      const amount = Math.round(parseFloat(formAmount) * 100) / 100
      if (isNaN(amount) || amount <= 0) {
        showToast('Inserisci un importo valido maggiore di zero', 'error')
        return
      }
      // Validazione esplicita al posto di quella nativa del browser (form
      // noValidate): il fumetto nativo compare sul campo, che in un modal
      // scrollato su mobile resta fuori schermo, e il salvataggio sembrava
      // semplicemente non partire.
      if (!formCategoryId) {
        showToast('Seleziona una categoria', 'error')
        return
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate)) {
        showToast('Inserisci una data valida', 'error')
        return
      }

      // Collegamento al pannello Spese ricorrenti, solo in creazione:
      // - modello simile + "collega": la transazione nasce già collegata
      // - "crea comunque un nuovo modello" o checkbox: il modello viene creato
      //   dopo il salvataggio e collegato con un update
      const isNewRecurringExpense =
        !editingTransaction && formType === 'expense' && formIsRecurring && !formIsInstallment
      const linkedRecurringId =
        isNewRecurringExpense && similarRecurringExpense && recurringChoice === 'link'
          ? similarRecurringExpense.id
          : undefined
      const wantsRecurringTemplate =
        isNewRecurringExpense &&
        ((!!similarRecurringExpense && recurringChoice === 'new') ||
          (!similarRecurringExpense && saveAsRecurringTemplate))

      const payload = {
        type: formType,
        category_id: formCategoryId || undefined,
        amount,
        date: formDate,
        description: formDescription || null,
        payment_method: formPaymentMethod || null,
        is_recurring: formIsRecurring,
        is_exceptional: formIsExceptional,
        recurring_expense_id: linkedRecurringId,
      }

      if (canUseInstallments && formIsInstallment && Math.round(amount * 100) < PAYPAL_INSTALLMENT_COUNT) {
        showToast(`L'importo è troppo basso per ${PAYPAL_INSTALLMENT_COUNT} rate`, 'error')
        return
      }

      if (editingTransaction && canUseInstallments && formIsInstallment) {
        await convertToInstallmentPlan.mutateAsync({
          id: editingTransaction.id,
          data: { ...payload, is_recurring: false },
          count: PAYPAL_INSTALLMENT_COUNT,
        })
        closeForm()
        showToast(`Spesa convertita in ${PAYPAL_INSTALLMENT_COUNT} rate mensili`)
      } else if (editingTransaction) {
        await updateTransaction.mutateAsync({ id: editingTransaction.id, data: payload })
        closeForm()
        showToast('Transazione modificata', 'success')
      } else if (canUseInstallments && formIsInstallment) {
        await createInstallmentPlan.mutateAsync({ data: { ...payload, is_recurring: false }, count: PAYPAL_INSTALLMENT_COUNT })
        closeForm()
        showToast(`Spesa divisa in ${PAYPAL_INSTALLMENT_COUNT} rate mensili`)
      } else {
        const created = await createTransaction.mutateAsync(payload)

        if (wantsRecurringTemplate) {
          // I valori del form vanno catturati prima di closeForm(), che li azzera
          const templateData = {
            name: formDescription.trim() || getCategoryName(formCategoryId, 'expense').trim(),
            category_id: formCategoryId || undefined,
            amount,
            day_of_month: Number(formDate.split('-')[2]),
            payment_method: formPaymentMethod || undefined,
            start_date: formDate,
          }
          addRecurringTemplate = async () => {
            try {
              const template = await createRecurringExpense.mutateAsync(templateData)
              await updateTransaction.mutateAsync({
                id: created.id,
                data: { recurring_expense_id: template.id },
              })
              showToast('Transazione aggiunta e salvata tra le spese ricorrenti')
            } catch (err) {
              console.error('Creazione del modello di spesa ricorrente fallita', err)
              showToast(`Transazione salvata, modello ricorrente no: ${errorMessage(err)}`, 'error')
            }
          }
        }

        closeForm()
        if (!addRecurringTemplate) showToast('Transazione aggiunta')
      }
    } catch (err) {
      console.error('Salvataggio transazione fallito', err)
      showToast(`Errore durante il salvataggio: ${errorMessage(err)}`, 'error')
    } finally {
      // Rilasciato prima del passo accessorio: il form è già chiuso e un nuovo
      // inserimento non deve attendere la creazione del modello ricorrente.
      isSubmittingRef.current = false
    }

    if (addRecurringTemplate) await addRecurringTemplate()
  }

  const handleInitCategories = async () => {
    try {
      await initializeCategories.mutateAsync()
      showToast('Categorie inizializzate')
    } catch {
      showToast('Errore inizializzazione categorie', 'error')
    }
  }

  const fmt = (amount: number) => formatCurrency(amount, currency)

  const getTypeLabel = (type: TransactionType) => {
    switch (type) {
      case 'income': return 'Entrata'
      case 'expense': return 'Spesa'
      case 'saving': return 'Risparmio'
      case 'debt': return 'Debito'
    }
  }


  // Elimina una transazione (o l'intero piano rate, se richiesto)
  const handleDelete = async (scope: 'single' | 'plan' | 'remaining') => {
    if (!confirmDelete) return
    try {
      if (scope === 'plan' && confirmDelete.installment_plan_id) {
        await deleteInstallmentPlan.mutateAsync(confirmDelete.installment_plan_id)
        showToast('Piano a rate eliminato', 'info')
      } else if (scope === 'remaining' && confirmDelete.installment_plan_id) {
        const removed = await cancelRemainingInstallments.mutateAsync(confirmDelete.installment_plan_id)
        showToast(
          removed > 0 ? `${removed} rate non ancora addebitate annullate` : 'Nessuna rata da annullare: sono già tutte addebitate',
          'info'
        )
      } else {
        await deleteTransaction.mutateAsync(confirmDelete.id)
        showToast('Transazione eliminata', 'info')
      }
    } catch {
      showToast('Errore durante l\'eliminazione', 'error')
    } finally {
      setConfirmDelete(null)
    }
  }

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        {/* Header */}
        {/* Su mobile mese e "+" stanno nelle barre dell'app: l'intestazione
            si riduce a un titolo accessibile e l'import passa nella riga di ricerca */}
        <h1 className="sr-only sm:hidden">Transazioni</h1>
        <div className="hidden sm:flex items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">Transazioni</h1>
            {/* Su mobile il mese è nell'header dell'app */}
            <MonthSwitcher allowFuture className="hidden lg:flex" />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setShowImport(true)}>
              <Upload size={15} />
              Importa CSV/OFX
            </Button>
            <Button onClick={() => setShowForm(true)}>
              <Plus size={15} />
              Nuova transazione
            </Button>
          </div>
        </div>

        {/* Initialize Categories Banner */}
        {!hasCategories && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-medium text-amber-800 dark:text-amber-200">Categorie non configurate</h3>
                <p className="text-sm text-amber-600 dark:text-amber-400">Inizializza le categorie predefinite per iniziare</p>
              </div>
              <button
                onClick={handleInitCategories}
                disabled={initializeCategories.isPending}
                className="bg-amber-600 hover:bg-amber-700 disabled:bg-amber-400 text-white font-medium py-2 px-4 rounded-lg transition-colors"
              >
                {initializeCategories.isPending ? 'Inizializzazione...' : 'Inizializza Categorie'}
              </button>
            </div>
          </div>
        )}

        {/* Ricerca + filtri */}
        <div className="space-y-2">
          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                placeholder="Cerca per descrizione"
                aria-label="Cerca per descrizione"
                value={searchTerm}
                onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1) }}
                className="w-full pl-9 pr-10 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <kbd className="hidden lg:block absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400 border border-zinc-200 dark:border-zinc-600 rounded px-1.5 pointer-events-none">/</kbd>
            </div>
            <button
              onClick={() => setShowAdvancedFilters(v => !v)}
              aria-expanded={showAdvancedFilters}
              aria-controls="transaction-filters"
              className={`relative inline-flex items-center gap-2 px-3 sm:px-4 rounded-lg border text-sm font-medium transition-colors ${
                showAdvancedFilters
                  ? 'border-emerald-500 text-emerald-700 bg-emerald-50 dark:bg-emerald-900/20 dark:text-emerald-400'
                  : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700'
              }`}
            >
              <SlidersHorizontal size={16} />
              <span>Filtri</span>
              {activeFilters.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 h-5 min-w-5 px-1 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">
                  {activeFilters.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setShowImport(true)}
              aria-label="Importa CSV o OFX"
              className="sm:hidden inline-flex items-center justify-center w-11 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
            >
              <Upload size={16} />
            </button>
          </div>

          {/* Filtri attivi come chip rimovibili */}
          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeFilters.map(f => (
                <button
                  key={f.key}
                  onClick={() => { f.clear(); setCurrentPage(1) }}
                  aria-label={`Rimuovi filtro ${f.label}`}
                  className="inline-flex items-center gap-1 pl-2.5 pr-2 py-1 rounded-full bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                >
                  {f.label}
                  <X size={12} />
                </button>
              ))}
              {activeFilters.length > 1 && (
                <button onClick={clearAllFilters} className="px-2 py-1 text-xs text-zinc-500 hover:text-red-500">
                  Azzera tutti
                </button>
              )}
            </div>
          )}

          {showAdvancedFilters && (
            <Card id="transaction-filters" className="p-4 grid grid-cols-2 sm:flex sm:flex-wrap gap-3 sm:items-end">
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-type" className="text-xs text-zinc-500 dark:text-zinc-400">Tipo</label>
                <select
                  id="filter-type"
                  value={filterType}
                  onChange={(e) => { setFilterType(e.target.value as TransactionType | ''); setCurrentPage(1) }}
                  className="px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                >
                  <option value="">Tutti</option>
                  <option value="income">Entrate</option>
                  <option value="expense">Spese</option>
                  <option value="saving">Risparmi</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-category" className="text-xs text-zinc-500 dark:text-zinc-400">Categoria</label>
                <select
                  id="filter-category"
                  value={filterCategoryId}
                  onChange={e => { setFilterCategoryId(e.target.value); setCurrentPage(1) }}
                  className="px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                >
                  <option value="">Tutte</option>
                  <option value={UNCATEGORIZED}>Non categorizzato</option>
                  {allCategories.filter(c => !uncategorizedIds.has(c.id)).map(c => (
                    <option key={c.id} value={c.id}>{c.icon ? `${c.icon} ` : ''}{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-method" className="text-xs text-zinc-500 dark:text-zinc-400">Metodo pagamento</label>
                <select
                  id="filter-method"
                  value={filterPaymentMethod}
                  onChange={e => { setFilterPaymentMethod(e.target.value); setCurrentPage(1) }}
                  className="px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                >
                  <option value="">Tutti</option>
                  {paymentMethods.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-exceptional" className="text-xs text-zinc-500 dark:text-zinc-400">Movimenti</label>
                <select
                  id="filter-exceptional"
                  value={filterExceptional}
                  onChange={e => { setFilterExceptional(e.target.value as '' | 'only' | 'exclude'); setCurrentPage(1) }}
                  className="px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                >
                  <option value="">Tutti</option>
                  <option value="exclude">Solo ordinari</option>
                  <option value="only">Solo eccezionali</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-min" className="text-xs text-zinc-500 dark:text-zinc-400">Importo min (€)</label>
                <input
                  id="filter-min"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={filterMinAmount}
                  onChange={e => { setFilterMinAmount(e.target.value); setCurrentPage(1) }}
                  placeholder="0"
                  className="sm:w-28 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-max" className="text-xs text-zinc-500 dark:text-zinc-400">Importo max (€)</label>
                <input
                  id="filter-max"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={filterMaxAmount}
                  onChange={e => { setFilterMaxAmount(e.target.value); setCurrentPage(1) }}
                  placeholder="∞"
                  className="sm:w-28 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-day-from" className="text-xs text-zinc-500 dark:text-zinc-400">Giorno da</label>
                <input
                  id="filter-day-from"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="31"
                  step="1"
                  value={filterDayFrom}
                  onChange={e => { setFilterDayFrom(e.target.value); setCurrentPage(1) }}
                  placeholder="1"
                  className="sm:w-24 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-day-to" className="text-xs text-zinc-500 dark:text-zinc-400">Giorno a</label>
                <input
                  id="filter-day-to"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="31"
                  step="1"
                  value={filterDayTo}
                  onChange={e => { setFilterDayTo(e.target.value); setCurrentPage(1) }}
                  placeholder="31"
                  className="sm:w-24 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white text-sm"
                />
              </div>
            </Card>
          )}
        </div>

        {/* Possibili doppioni */}
        {!isLoading && duplicatePairs.length > 0 && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl">
            <button
              onClick={() => setShowDuplicates(v => !v)}
              aria-expanded={showDuplicates}
              className="w-full p-4 flex items-center justify-between gap-2 text-left"
            >
              <span className="flex items-center gap-2 text-sm font-medium text-amber-800 dark:text-amber-200">
                <Copy size={15} />
                {duplicatePairs.length === 1 ? '1 possibile doppione' : `${duplicatePairs.length} possibili doppioni`} questo mese
              </span>
              <span className="text-xs text-amber-700 dark:text-amber-300">{showDuplicates ? 'Nascondi' : 'Controlla'}</span>
            </button>
            {showDuplicates && (
              <div className="px-4 pb-4 space-y-3">
                {duplicatePairs.map(pair => {
                  // "Più alto/più basso" ha senso solo in coppia; i gruppi di 3+
                  // nascono solo da importi uguali
                  const cmp = pair.items.length === 2
                    ? comparePair(pair.items[0], pair.items[1])
                    : { higher: null, descriptionsDiffer: pair.items.some(t => comparePair(t, pair.items[0]).descriptionsDiffer) }
                  return (
                  <div key={pair.key} className="bg-white dark:bg-zinc-800 rounded-lg border border-amber-100 dark:border-amber-900/40">
                    <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-700">
                      <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-300">{DUPLICATE_REASON_LABEL[pair.reason]}</span>
                        {cmp.descriptionsDiffer && (
                          <span className="px-1.5 rounded text-[11px] font-medium bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">Descrizioni diverse</span>
                        )}
                      </span>
                      <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={checkedDuplicates.has(pair.key)}
                          onChange={() => toggleDuplicateCheck(pair.key)}
                          className="w-4 h-4 rounded accent-emerald-600"
                        />
                        {pair.items.length === 2 ? 'Non è un doppione' : 'Non sono doppioni'}
                      </label>
                    </div>
                    {pair.items.map((t, index) => {
                      const side = index === 0 ? 'a' : 'b'
                      return (
                      <div key={t.id} className="px-3 py-2 flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className={`text-zinc-900 dark:text-white truncate ${cmp.descriptionsDiffer ? 'bg-violet-50 dark:bg-violet-900/20 rounded px-1 -mx-1' : ''}`}>{t.description || (t.category_id ? getCategoryName(t.category_id, t.type) : 'Senza descrizione')}</p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">{formatDate(t.date)}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="flex flex-col items-end leading-tight">
                            <span className={`font-semibold ${t.type === 'income' ? 'text-emerald-600' : 'text-red-600'}`}>
                              {t.type === 'income' ? '+' : '-'}{fmt(t.amount)}
                            </span>
                            {cmp.higher !== null && (
                              <span className={`flex items-center gap-0.5 text-[11px] font-medium ${cmp.higher === side ? 'text-orange-600 dark:text-orange-400' : 'text-sky-600 dark:text-sky-400'}`}>
                                {cmp.higher === side ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
                                {cmp.higher === side ? 'più alto' : 'più basso'}
                              </span>
                            )}
                          </span>
                          <button
                            onClick={() => openEditForm(t)}
                            aria-label="Modifica transazione"
                            className="p-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            onClick={() => setConfirmDelete(t)}
                            aria-label="Elimina transazione"
                            className="p-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                      )
                    })}
                  </div>
                  )
                })}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    {dismissed && !dismissed.synced
                      ? 'Conferme salvate solo in questo browser: esegui supabase/migrate_dismissed_duplicates.sql per sincronizzarle.'
                      : 'Spunta i casi che non sono doppioni e conferma: non compariranno più.'}
                  </p>
                  <button
                    onClick={handleConfirmNotDuplicates}
                    disabled={!dismissed || checkedVisible.length === 0 || dismissDuplicates.isPending}
                    className="px-3 py-1.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white transition-colors"
                  >
                    {dismissDuplicates.isPending ? 'Salvataggio...' : `Conferma${checkedGroups.length ? ` (${checkedGroups.length})` : ''}`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {!isLoading && dismissedInMonth.length > 0 && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {dismissedInMonth.length === 1 ? '1 coppia confermata' : `${dismissedInMonth.length} coppie confermate`} come non doppioni questo mese ·{' '}
            <button
              onClick={handleRestoreDuplicates}
              disabled={restoreDuplicates.isPending}
              className="underline hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-40"
            >
              Ripristina
            </button>
          </p>
        )}

        {/* Lista raggruppata per giorno */}
        {isLoading ? (
          <Card className="divide-y divide-zinc-100 dark:divide-zinc-700" aria-busy="true" aria-label="Caricamento transazioni">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="p-3 flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-lg" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </Card>
        ) : transactions?.length === 0 ? (
          <Card>
            <EmptyState
              Icon={Receipt}
              title="Nessuna transazione in questo mese"
              description="Registra un movimento con il pulsante + oppure importa l'estratto conto in CSV o OFX."
            />
          </Card>
        ) : filteredTransactions?.length === 0 ? (
          <Card>
            <EmptyState
              Icon={Search}
              title="Nessun risultato"
              description={searchTerm ? <>Nessuna transazione corrisponde a &ldquo;{searchTerm}&rdquo; con i filtri attivi.</> : 'Nessuna transazione corrisponde ai filtri attivi.'}
              action={<Button variant="secondary" size="sm" onClick={() => { setSearchTerm(''); clearAllFilters() }}>Azzera ricerca e filtri</Button>}
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {pageDayGroups.map(group => (
              <section key={group.date} aria-label={formatDayHeading(group.date)}>
                {/* Intestazione del giorno: resta in alto durante lo scroll */}
                <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] lg:top-0 z-10 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 py-2 bg-zinc-50/95 dark:bg-zinc-900/95 backdrop-blur flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  <span>{formatDayHeading(group.date)}</span>
                  <span className={dayTotals.get(group.date)! >= 0 ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                    {dayTotals.get(group.date)! >= 0 ? '+' : '−'}{fmt(Math.abs(dayTotals.get(group.date)!))}
                  </span>
                </div>
                <Card className="overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-700">
                  {group.items.map(transaction => {
                    const category = transaction.category_id ? allCategories.find(c => c.id === transaction.category_id) : undefined
                    const title = transaction.description || category?.name || 'Senza descrizione'
                    const amountClass = transaction.type === 'income'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : transaction.type === 'saving'
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-red-600 dark:text-red-400'
                    return (
                      <SwipeRow
                        key={transaction.id}
                        open={swipedRowId === transaction.id}
                        onOpenChange={open => setSwipedRowId(open ? transaction.id : null)}
                        actions={[
                          { label: 'Modifica', icon: <Pencil size={16} />, className: 'bg-blue-600', onClick: () => openEditForm(transaction) },
                          { label: 'Elimina', icon: <Trash2 size={16} />, className: 'bg-red-600', onClick: () => setConfirmDelete(transaction) },
                        ]}
                      >
                        <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4 hover:bg-zinc-50 dark:hover:bg-zinc-700/40">
                          <button
                            type="button"
                            onClick={() => openEditForm(transaction)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left"
                            aria-label={`Modifica ${getTypeLabel(transaction.type)}: ${title}, ${fmt(transaction.amount)}`}
                          >
                            <span
                              aria-hidden="true"
                              className="h-9 w-9 rounded-lg flex items-center justify-center text-base shrink-0 bg-zinc-100 dark:bg-zinc-700"
                              style={category?.color ? { backgroundColor: category.color + '22' } : undefined}
                            >
                              {category?.icon || <Tag size={15} className="text-zinc-400" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium text-sm text-zinc-900 dark:text-white truncate">{title}</span>
                              <span className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
                                <span className="truncate">
                                  {[transaction.description ? (category?.name ?? 'Non categorizzato') : (category ? null : 'Non categorizzato'), transaction.payment_method]
                                    .filter(Boolean)
                                    .join(' · ') || getTypeLabel(transaction.type)}
                                </span>
                                {transaction.is_recurring && (
                                  <Repeat
                                    size={12}
                                    className="shrink-0 text-blue-500"
                                    aria-label={transaction.recurring_expense_id ? 'Ricorrente, collegata al pannello Spese ricorrenti' : 'Ricorrente'}
                                  />
                                )}
                                {transaction.installment_plan_id && (
                                  <span
                                    title={`Rata ${transaction.installment_number} di ${transaction.installment_count}`}
                                    className="shrink-0 px-1.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 font-medium"
                                  >
                                    Rata {transaction.installment_number}/{transaction.installment_count}
                                  </span>
                                )}
                                {transaction.is_exceptional && (
                                  <span
                                    title="Movimento eccezionale: escluso da medie, confronti e trend"
                                    className="shrink-0 inline-flex items-center gap-0.5 px-1.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 font-medium"
                                  >
                                    <Zap size={11} /> Eccezionale
                                  </span>
                                )}
                              </span>
                            </span>
                          </button>
                          <span className={`font-semibold text-sm shrink-0 ${amountClass}`}>
                            {transaction.type === 'income' ? '+' : '−'}{fmt(transaction.amount)}
                          </span>
                          {/* Su desktop azioni visibili; su touch c'è lo swipe */}
                          <div className="hidden sm:flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => openEditForm(transaction)}
                              aria-label="Modifica transazione"
                              className="p-1.5 rounded-lg text-zinc-400 dark:text-zinc-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              onClick={() => setConfirmDelete(transaction)}
                              aria-label="Elimina transazione"
                              className="p-1.5 rounded-lg text-zinc-400 dark:text-zinc-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </SwipeRow>
                    )
                  })}
                </Card>
              </section>
            ))}
            <p className="sm:hidden text-center text-xs text-zinc-400">Scorri una riga verso sinistra per modificarla o eliminarla</p>
          </div>
        )}

        {/* Pagination */}
        {!isLoading && totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredTransactions?.length ?? 0)} di {filteredTransactions?.length}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setCurrentPage(Math.max(1, page - 1))} disabled={page === 1}>
                <ChevronLeft size={14} /> Prec.
              </Button>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">{page} / {totalPages}</span>
              <Button variant="secondary" size="sm" onClick={() => setCurrentPage(Math.min(totalPages, page + 1))} disabled={page === totalPages}>
                Succ. <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Add Transaction Modal */}
      {showForm && (
        <Modal open onClose={closeForm} labelledBy="transaction-modal-title" dismissOnBackdrop={false} className="flex flex-col">
          <div className="p-6 border-b border-zinc-200 dark:border-zinc-700 flex items-center justify-between shrink-0">
            <h2 id="transaction-modal-title" className="text-xl font-bold text-zinc-900 dark:text-white">{editingTransaction ? 'Modifica Transazione' : 'Nuova Transazione'}</h2>
            <button type="button" onClick={closeForm} aria-label="Chiudi" className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200">✕</button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
            {/* Le modifiche a una rata valgono solo per quella rata */}
            {editingTransaction?.installment_plan_id && (
              <p className="text-xs rounded-lg px-3 py-2 bg-blue-50 dark:bg-blue-900/10 text-blue-700 dark:text-blue-300 border border-blue-100 dark:border-blue-900/40">
                Rata {editingTransaction.installment_number} di {editingTransaction.installment_count} di una spesa a rate:
                le modifiche riguardano solo questa rata.
              </p>
            )}

            {/* Type Selection */}
            <div className="flex gap-2">
              {(['income', 'expense', 'saving'] as TransactionType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  // Una rata resta una spesa: cambiarne il tipo spezzerebbe il piano
                  disabled={isEditingInstallment && type !== formType}
                  onClick={() => {
                    setFormType(type)
                    setFormCategoryId('')
                  }}
                  className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    formType === type
                      ? type === 'income'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                        : type === 'expense'
                        ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                        : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-400'
                  }`}
                >
                  {getTypeLabel(type)}
                </button>
              ))}
            </div>

            {/* Category */}
            <div>
              <label htmlFor="tx-category" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                Categoria
              </label>
              <select
                id="tx-category"
                value={formCategoryId}
                onChange={(e) => setFormCategoryId(e.target.value)}
                required
                className="w-full px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white"
              >
                <option value="">Seleziona categoria</option>
                {getCategories().map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon} {cat.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Amount */}
            <div>
              <label htmlFor="tx-amount" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                {formIsInstallment ? 'Importo totale (€)' : 'Importo (€)'}
              </label>
              <input
                id="tx-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
                required
                className="w-full px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white"
                placeholder="0.00"
              />
            </div>

            {/* Date */}
            <div>
              <label htmlFor="tx-date" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                Data
              </label>
              <input
                id="tx-date"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                required
                className="w-full px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white"
              />
            </div>

            {/* Description */}
            <div>
              <label htmlFor="tx-description" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                Descrizione (opzionale)
              </label>
              <input
                id="tx-description"
                type="text"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white"
                placeholder="es. Spesa al supermercato"
              />
              <CategoryHint
                type={formType}
                description={formDescription}
                categoryId={formCategoryId}
                categories={getCategories()}
                onPick={setFormCategoryId}
                className="mt-2"
              />
            </div>

            {/* Payment Method */}
            <div>
              <label htmlFor="tx-method" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                Metodo di pagamento
              </label>
              <select
                id="tx-method"
                value={formPaymentMethod}
                onChange={(e) => setFormPaymentMethod(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white"
              >
                <option value="">Seleziona metodo</option>
                {paymentMethods.map((method) => (
                  <option key={method} value={method}>{method}</option>
                ))}
                {/* Preserva un metodo salvato in precedenza ma non più nell'elenco */}
                {formPaymentMethod && !paymentMethods.includes(formPaymentMethod) && (
                  <option value={formPaymentMethod}>{formPaymentMethod}</option>
                )}
              </select>
            </div>

            {/* Paga in 3 rate (solo spese PayPal) */}
            {showInstallmentToggle && (
              <div className="rounded-lg border border-blue-100 dark:border-blue-900/40 bg-blue-50/60 dark:bg-blue-900/10 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      {editingTransaction ? 'Converti in' : 'Paga in'} {PAYPAL_INSTALLMENT_COUNT} rate con PayPal
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {editingTransaction
                        ? `Questa spesa diventa la rata 1; le altre ${PAYPAL_INSTALLMENT_COUNT - 1} vengono registrate nei mesi successivi`
                        : `Registra subito anche le rate dei ${PAYPAL_INSTALLMENT_COUNT - 1} mesi successivi, nello stesso giorno`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!formIsInstallment) {
                        if (!isPaypalMethod(formPaymentMethod)) setFormPaymentMethod(paypalMethod)
                        setFormIsRecurring(false)
                      }
                      setFormIsInstallment(v => !v)
                    }}
                    className={`relative w-11 h-6 rounded-full shrink-0 transition-colors focus:outline-none ${formIsInstallment ? 'bg-blue-500' : 'bg-zinc-300 dark:bg-zinc-600'}`}
                    aria-pressed={formIsInstallment}
                    aria-label={`Paga in ${PAYPAL_INSTALLMENT_COUNT} rate`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${formIsInstallment ? 'translate-x-5' : 'translate-x-0'}`} />
                  </button>
                </div>

                {/* Anteprima del piano: date e importo di ciascuna rata */}
                {formIsInstallment && (() => {
                  const total = parseFloat(formAmount)
                  if (isNaN(total) || total <= 0) {
                    return (
                      <p className="mt-3 pt-3 border-t border-blue-100 dark:border-blue-900/40 text-xs text-zinc-500 dark:text-zinc-400">
                        Inserisci l&apos;importo totale per vedere le rate.
                      </p>
                    )
                  }
                  const amounts = splitInstallments(total, PAYPAL_INSTALLMENT_COUNT)
                  const dates = installmentDates(formDate, PAYPAL_INSTALLMENT_COUNT)
                  // Solo un avviso: le soglie sono condizioni commerciali di
                  // PayPal, l'utente sa meglio di noi cosa gli è stato offerto
                  const outOfRange = total < PAYPAL_INSTALLMENT_MIN || total > PAYPAL_INSTALLMENT_MAX
                  return (
                    <>
                    {outOfRange && (
                      <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
                        Di solito PayPal offre le 3 rate per acquisti fra {fmt(PAYPAL_INSTALLMENT_MIN)} e {fmt(PAYPAL_INSTALLMENT_MAX)}: verifica l&apos;importo.
                      </p>
                    )}
                    <ul className="mt-3 pt-3 border-t border-blue-100 dark:border-blue-900/40 space-y-1">
                      {amounts.map((amount, i) => (
                        <li key={i} className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
                          <span>Rata {i + 1} · {formatDate(dates[i])}</span>
                          <span className="font-semibold text-zinc-700 dark:text-zinc-300">{fmt(amount)}</span>
                        </li>
                      ))}
                    </ul>
                    </>
                  )
                })()}
              </div>
            )}

            {/* Ricorrente: non ha senso su una rata, che ha già le sue date */}
            {!formIsInstallment && !isEditingInstallment && (
            <div className="flex items-center justify-between py-1">
              <div>
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Transazione ricorrente</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Es. affitto, abbonamento mensile</p>
              </div>
              <button
                type="button"
                onClick={() => setFormIsRecurring(v => !v)}
                className={`relative w-11 h-6 rounded-full transition-colors focus:outline-none ${formIsRecurring ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-600'}`}
                aria-pressed={formIsRecurring}
                aria-label="Transazione ricorrente"
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${formIsRecurring ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
            )}

            {/* Spesa ricorrente simile già nel pannello: chiede cosa fare */}
            {!editingTransaction && formIsRecurring && similarRecurringExpense && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50/70 dark:bg-amber-900/10 p-3">
                <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                  Trovata una spesa ricorrente simile nel pannello
                </p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  &ldquo;{similarRecurringExpense.name}&rdquo; · {fmt(similarRecurringExpense.amount)} il giorno {similarRecurringExpense.day_of_month}
                </p>
                <div className="mt-2 space-y-1.5">
                  <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                    <input type="radio" name="recurring-choice" checked={recurringChoice === 'link'} onChange={() => setRecurringChoice('link')} />
                    Collega questa transazione al modello esistente
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                    <input type="radio" name="recurring-choice" checked={recurringChoice === 'new'} onChange={() => setRecurringChoice('new')} />
                    Crea comunque un nuovo modello separato
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                    <input type="radio" name="recurring-choice" checked={recurringChoice === 'skip'} onChange={() => setRecurringChoice('skip')} />
                    Registra solo questa transazione, senza collegarla
                  </label>
                </div>
              </div>
            )}

            {/* Nessun modello simile: propone di salvarla nel pannello */}
            {!editingTransaction && formIsRecurring && !similarRecurringExpense && formType === 'expense' && !formIsInstallment && (
              <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 -mt-2">
                <input
                  type="checkbox"
                  checked={saveAsRecurringTemplate}
                  onChange={(e) => setSaveAsRecurringTemplate(e.target.checked)}
                />
                Aggiungi anche al pannello Spese ricorrenti (verrà generata automaticamente ogni mese)
              </label>
            )}

            {/* Eccezionale — escluso dai trend */}
            <div className="flex items-center justify-between py-1">
              <div className="pr-3">
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Movimento eccezionale</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Una tantum fuori dall&apos;ordinario (es. acquisto auto, rimborso, bonus).
                  Resta nei totali reali ma viene escluso da medie, confronti mensili e trend.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormIsExceptional(v => !v)}
                className={`relative w-11 h-6 shrink-0 rounded-full transition-colors focus:outline-none ${formIsExceptional ? 'bg-amber-500' : 'bg-zinc-300 dark:bg-zinc-600'}`}
                aria-pressed={formIsExceptional}
                aria-label="Movimento eccezionale, escluso dai trend"
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${formIsExceptional ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            {/* Actions */}
            <div className="flex gap-3 pt-4">
              <button
                type="button"
                onClick={closeForm}
                className="flex-1 py-3 px-4 rounded-lg border border-zinc-300 dark:border-zinc-600 text-zinc-700 dark:text-zinc-300 font-medium hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-medium transition-colors"
              >
                {isSaving ? 'Salvataggio...' : editingTransaction ? 'Aggiorna' : 'Salva'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Confirm delete modal */}
      {confirmDelete && (
        <Modal open onClose={() => setConfirmDelete(null)} labelledBy="delete-tx-title" size="sm" className="p-6">
          <h3 id="delete-tx-title" className="text-base font-semibold text-zinc-900 dark:text-white mb-2">Elimina transazione</h3>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-5">
            {confirmDelete.installment_plan_id
              ? `Questa è la rata ${confirmDelete.installment_number} di ${confirmDelete.installment_count} di una spesa a rate. Puoi eliminare solo questa rata, annullare le rate non ancora addebitate (reso o rimborso) oppure eliminare l'intero piano. L'azione è irreversibile.`
              : 'Questa azione è irreversibile.'}
          </p>
          {confirmDelete.installment_plan_id ? (
            <div className="space-y-2">
              <button
                onClick={() => handleDelete('plan')}
                disabled={deleteTransaction.isPending || deleteInstallmentPlan.isPending || cancelRemainingInstallments.isPending}
                className="w-full py-2.5 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
              >
                {deleteInstallmentPlan.isPending ? 'Eliminazione...' : `Elimina tutte le ${confirmDelete.installment_count} rate`}
              </button>
              <button
                onClick={() => handleDelete('remaining')}
                disabled={deleteTransaction.isPending || deleteInstallmentPlan.isPending || cancelRemainingInstallments.isPending}
                className="w-full py-2.5 px-4 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 text-sm font-medium hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-60 transition-colors"
              >
                {cancelRemainingInstallments.isPending ? 'Annullamento...' : 'Annulla le rate non ancora addebitate'}
              </button>
              <button
                onClick={() => handleDelete('single')}
                disabled={deleteTransaction.isPending || deleteInstallmentPlan.isPending || cancelRemainingInstallments.isPending}
                className="w-full py-2.5 px-4 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 text-sm font-medium hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-60 transition-colors"
              >
                {deleteTransaction.isPending ? 'Eliminazione...' : 'Elimina solo questa rata'}
              </button>
              <button
                onClick={() => setConfirmDelete(null)}
                className="w-full py-2.5 px-4 rounded-lg border border-zinc-300 dark:border-zinc-600 text-zinc-700 dark:text-zinc-300 text-sm font-medium hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors"
              >
                Annulla
              </button>
            </div>
          ) : (
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDelete(null)}
                className="flex-1 py-2.5 px-4 rounded-lg border border-zinc-300 dark:border-zinc-600 text-zinc-700 dark:text-zinc-300 text-sm font-medium hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors"
              >
                Annulla
              </button>
              <button
                onClick={() => handleDelete('single')}
                disabled={deleteTransaction.isPending}
                className="flex-1 py-2.5 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
              >
                {deleteTransaction.isPending ? 'Eliminazione...' : 'Elimina'}
              </button>
            </div>
          )}
        </Modal>
      )}

      {showImport && <ImportCSVModal onClose={() => setShowImport(false)} />}
    </DashboardLayout>
  )
}
