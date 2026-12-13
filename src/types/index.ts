// Core types for SmartBudget

import type { SpendingGroup } from '@/lib/kakebo'
export type { SpendingGroup }

export interface Profile {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  created_at: string
  updated_at: string
}

export interface Settings {
  id: string
  user_id: string
  currency: string
  locale: string
  initial_balance: number
  onboarding_completed: boolean
  notify_email: boolean
  notify_telegram: boolean
  telegram_chat_id: string | null
  notification_email: string | null
  payment_methods: string[] | null
  created_at: string
  updated_at: string
}

export interface IncomeCategory {
  id: string
  user_id: string
  name: string
  icon: string | null
  color: string
  sort_order: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ExpenseCategory {
  id: string
  user_id: string
  name: string
  icon: string | null
  color: string
  sort_order: number
  is_active: boolean
  // Gruppo Kakebo (grado di necessità), null = da classificare
  spending_group: SpendingGroup | null
  created_at: string
  updated_at: string
  subcategories?: ExpenseSubcategory[]
}

export interface ExpenseSubcategory {
  id: string
  category_id: string
  user_id: string
  name: string
  icon: string | null
  sort_order: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface SavingCategory {
  id: string
  user_id: string
  name: string
  icon: string | null
  color: string
  sort_order: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface DebtItem {
  id: string
  user_id: string
  name: string
  description: string | null
  total_amount: number
  remaining_amount: number
  interest_rate: number | null
  start_date: string | null
  due_date: string | null
  monthly_payment: number | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface MonthlyBudget {
  id: string
  user_id: string
  month: number
  year: number
  notes: string | null
  created_at: string
  updated_at: string
  items?: MonthlyBudgetItem[]
}

export interface MonthlyBudgetItem {
  id: string
  budget_id: string
  user_id: string
  category_type: 'income' | 'expense' | 'saving'
  category_id: string
  planned_amount: number
  created_at: string
  updated_at: string
}

export type TransactionType = 'income' | 'expense' | 'saving' | 'debt'

export interface Transaction {
  id: string
  user_id: string
  type: TransactionType
  category_id: string | null
  subcategory_id: string | null
  amount: number
  date: string
  description: string | null
  payment_method: string | null
  tags: string[] | null
  notes: string | null
  is_recurring: boolean
  recurring_id: string | null
  // Collega la transazione al modello in recurring_expenses da cui è stata
  // generata automaticamente (o a cui è stata collegata manualmente dal form)
  recurring_expense_id: string | null
  // Spese dilazionate (PayPal "Paga in 3 rate"): valorizzati solo sulle rate
  installment_plan_id: string | null
  installment_number: number | null
  installment_count: number | null
  // Movimento eccezionale/una tantum: conta nei totali reali ma è escluso
  // da medie, delta mese su mese, trend annuali, stime e alert
  is_exceptional: boolean
  // Import da estratto (migrate_import_source.sql): fonte e impronta del movimento
  import_source?: string | null
  external_id?: string | null
  created_at: string
  updated_at: string
  // Joined fields
  category?: IncomeCategory | ExpenseCategory | SavingCategory
  subcategory?: ExpenseSubcategory
}

// ── Spese ricorrenti (pannello /spese-ricorrenti) ───────────────────────────
// Modello da cui vengono generate automaticamente le occorrenze mensili
// (normali righe in `transactions` con recurring_expense_id valorizzato).
export interface RecurringExpense {
  id: string
  user_id: string
  name: string
  category_id: string | null
  subcategory_id: string | null
  amount: number
  day_of_month: number
  payment_method: string | null
  notes: string | null
  start_date: string
  is_active: boolean
  created_at: string
  updated_at: string
  // Joined fields
  category?: ExpenseCategory
  subcategory?: ExpenseSubcategory
}

export interface RecurringExpenseFormData {
  name: string
  category_id?: string
  subcategory_id?: string
  amount: number
  day_of_month: number
  payment_method?: string
  notes?: string
  start_date: string
  is_active?: boolean
}

// Stato di una singola rata di un piano di rateizzazione
export type InstallmentStatus = 'addebitata' | 'programmata'

export interface InstallmentEntry {
  id: string
  number: number
  amount: number
  date: string
  status: InstallmentStatus
}

// Stato complessivo del piano: nessuna rata addebitata / in corso / tutte addebitate
export type InstallmentPlanStatus = 'programmato' | 'in_corso' | 'completato'

export interface InstallmentPlan {
  planId: string
  description: string | null
  categoryId: string | null
  paymentMethod: string | null
  totalAmount: number
  installments: InstallmentEntry[]
  // Rate previste dal piano (installment_count) e quante mancano perché
  // eliminate singolarmente
  installmentCount: number
  missingCount: number
  chargedCount: number
  chargedAmount: number
  remainingAmount: number
  // Prossima rata ancora da addebitare, null se il piano è chiuso
  nextInstallment: InstallmentEntry | null
  status: InstallmentPlanStatus
  // Quota del piano che cade nel mese analizzato
  amountInMonth: number
}

export type InvoiceStatus = 'pending' | 'paid' | 'overdue' | 'cancelled'
export type InvoiceRecurrence = 'once' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'

export interface Invoice {
  id: string
  user_id: string
  name: string
  description: string | null
  amount: number
  due_date: string
  paid_date: string | null
  paid_amount: number | null
  recurrence: InvoiceRecurrence | null
  status: InvoiceStatus
  category_id: string | null
  reminder_days: number
  auto_renew: boolean
  created_at: string
  updated_at: string
}

export type GoalType = 'saving' | 'debt'

export interface Goal {
  id: string
  user_id: string
  name: string
  description: string | null
  type: GoalType
  target_amount: number
  current_amount: number
  deadline: string | null
  category_id: string | null
  icon: string | null
  color: string | null
  is_completed: boolean
  completed_at: string | null
  created_at: string
  updated_at: string
}

// Dashboard KPIs
export interface MonthlyKPIs {
  totalIncome: number
  totalExpenses: number
  totalSavings: number
  totalDebts: number
  balance: number
  incomePercent: number
  expensePercent: number
  savingsPercent: number
}

// Form types
export interface TransactionFormData {
  type: TransactionType
  category_id?: string
  subcategory_id?: string
  amount: number
  date: string
  // null cancella il valore in modifica; undefined lo lascia invariato
  description?: string | null
  payment_method?: string | null
  tags?: string[]
  notes?: string
  is_recurring?: boolean
  recurring_expense_id?: string
  installment_plan_id?: string
  installment_number?: number
  installment_count?: number
  is_exceptional?: boolean
}

export interface CategoryFormData {
  name: string
  icon?: string
  color?: string
}
