import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { DataTable } from '../components/ui/DataTable'
import { DateRangePicker, type DateRange } from '../components/ui/DateRangePicker'
import { EmptyState } from '../components/ui/EmptyState'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { Segmented } from '../components/ui/Segmented'
import { StatCard } from '../components/ui/StatCard'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import {
  bandCostEstimate,
  categoryBreakdown,
  costPerTray,
  nextDueDate,
} from '../lib/calc'
import { addDays, formatDateFR, todayISO } from '../lib/dates'
import { fcfa } from '../lib/format'
import { bandOptionLabel } from '../lib/labels'
import { IconExpenses } from '../components/layout/icons'
import type {
  Expense,
  ExpenseCategory,
  ExpenseRecurrence,
} from '../data/types'

const RECURRENCE_LABEL: Record<ExpenseRecurrence, string> = {
  aucune: 'Aucune',
  semaine: 'Chaque semaine',
  mois: 'Chaque mois',
}

const USUAL_CATEGORIES = [
  'Aliments achetés',
  'Maïs',
  'Provende fabriquée',
  'Produits vétérinaires',
  'Alvéoles et emballages',
  'Travaux',
  'Électricité',
  'Entretien',
  'Copeaux',
  'Salaires',
  'Transport',
  'Autres charges',
]

export function DepensesPage() {
  const {
    store,
    bands,
    expenses,
    expenseCategories,
    productionEntries,
    settings,
  } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayISO()
  const ept = settings.eggsPerTray

  // ---------- Actions rapides ----------
  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      openExpenseModal()
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // ---------- Filtres ----------
  const [range, setRange] = useState<DateRange>(() => ({ from: addDays(today, -29), to: today }))
  const [fCategory, setFCategory] = useState('all')
  const [fBand, setFBand] = useState('all')
  const [query, setQuery] = useState('')

  const activeCategories = useMemo(
    () => [...expenseCategories].sort((a, b) => a.sortOrder - b.sortOrder),
    [expenseCategories],
  )
  const catName = (id: string) =>
    expenseCategories.find((c) => c.id === id)?.name ?? '—'

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return expenses
      .filter((e) => e.date >= range.from && e.date <= range.to)
      .filter((e) => fCategory === 'all' || e.categoryId === fCategory)
      .filter((e) => fBand === 'all' || (fBand === 'ferme' ? e.bandId === null : e.bandId === fBand))
      .filter(
        (e) =>
          !q ||
          e.note.toLowerCase().includes(q) ||
          catName(e.categoryId).toLowerCase().includes(q),
      )
      .sort((a, b) => (a.date < b.date ? 1 : -1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, expenseCategories, range, fCategory, fBand, query])

  // ---------- Cartes ----------
  const totalPeriod = filtered.reduce((a, e) => a + e.amountFcfa, 0)
  const countPeriod = filtered.length
  const topCategory = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of filtered) m.set(e.categoryId, (m.get(e.categoryId) ?? 0) + e.amountFcfa)
    let best: { id: string; amount: number } | null = null
    for (const [id, amount] of m) if (!best || amount > best.amount) best = { id, amount }
    return best
  }, [filtered])
  const traysPeriod = productionEntries
    .filter((e) => e.date >= range.from && e.date <= range.to)
    .reduce((a, e) => a + e.trays * ept + e.looseEggs, 0) / ept
  const cpt = costPerTray(expenses, productionEntries, range, ept)

  // ---------- Répartition ----------
  const breakdown = useMemo(
    () => categoryBreakdown(expenses, expenseCategories, range),
    [expenses, expenseCategories, range],
  )
  const breakdownTotal = breakdown.reduce((a, r) => a + r.amount, 0)

  // ---------- À venir (récurrentes) ----------
  const upcoming = useMemo(() => {
    const limit = addDays(today, 30)
    return expenses
      .filter((e) => e.nextDueOn !== null && e.nextDueOn <= limit)
      .sort((a, b) => (a.nextDueOn! < b.nextDueOn! ? -1 : 1))
  }, [expenses, today])

  // ---------- Modale dépense ----------
  const [expModal, setExpModal] = useState<{ open: boolean; expense: Expense | null }>({
    open: false,
    expense: null,
  })
  const [exDate, setExDate] = useState(today)
  const [exCategory, setExCategory] = useState('')
  const [exAmount, setExAmount] = useState('')
  const [exNote, setExNote] = useState('')
  const [exBand, setExBand] = useState('')
  const [exRec, setExRec] = useState<ExpenseRecurrence>('aucune')
  const expFormRef = useRef<HTMLFormElement>(null)
  const [exError, setExError] = useState('')

  function openExpenseModal(expense: Expense | null = null, preset?: { categoryId?: string; note?: string }) {
    setExpModal({ open: true, expense })
    setExDate(expense?.date ?? today)
    setExCategory(expense?.categoryId ?? preset?.categoryId ?? activeCategories[0]?.id ?? '')
    setExAmount(expense ? String(expense.amountFcfa) : '')
    setExNote(expense?.note ?? preset?.note ?? '')
    setExBand(expense?.bandId ?? '')
    setExRec(expense?.recurrence ?? 'aucune')
    setExError('')
  }

  const saveExpense = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    const amount = Number(exAmount)
    if (!exCategory) {
      setExError('Choisissez une catégorie.')
      return
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      setExError('Montant invalide : entier strictement positif (FCFA).')
      return
    }
    if (!exDate || exDate > today) {
      setExError('Date invalide (pas de date future).')
      return
    }
    const payload = {
      date: exDate,
      categoryId: exCategory,
      amountFcfa: amount,
      note: exNote.trim(),
      bandId: exBand || null,
      recurrence: exRec,
    }
    if (expModal.expense) {
      // Modification : on réécrit la dépense et on recalcule nextDueOn.
      const src = expModal.expense
      await store.update('expenses', src.id, {
        ...payload,
        nextDueOn: payload.recurrence === 'aucune' ? null : nextDueDate(payload.date, payload.recurrence),
      })
      push('Dépense modifiée', 'success')
    } else {
      await store.recordExpense(payload)
      push('Dépense enregistrée', 'success')
    }
    setExpModal({ open: false, expense: null })
  }

  // ---------- Modale échéance ----------
  const [dueModal, setDueModal] = useState<Expense | null>(null)
  const [dueAmount, setDueAmount] = useState('')
  const [dueError, setDueError] = useState('')

  const openDue = (exp: Expense) => {
    setDueModal(exp)
    setDueAmount(String(exp.amountFcfa))
    setDueError('')
  }
  const postDue = async (e: FormEvent) => {
    e.preventDefault()
    if (!store || !dueModal) return
    const amount = Number(dueAmount)
    if (!Number.isInteger(amount) || amount <= 0) {
      setDueError('Montant invalide.')
      return
    }
    await store.postDueExpense(dueModal.id, { date: today, amountFcfa: amount })
    push('Dépense enregistrée', 'success')
    setDueModal(null)
  }

  // ---------- Catégories ----------
  const [catModal, setCatModal] = useState<{ open: boolean; category: ExpenseCategory | null }>({
    open: false,
    category: null,
  })
  const [catNameInput, setCatNameInput] = useState('')
  const [catError, setCatError] = useState('')
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<ExpenseCategory | null>(null)
  const [confirmDeleteExp, setConfirmDeleteExp] = useState<Expense | null>(null)

  const catUsage = (id: string) => expenses.some((e) => e.categoryId === id)

  const saveCategory = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    const name = catNameInput.trim()
    if (!name) {
      setCatError('Le nom est obligatoire.')
      return
    }
    if (catModal.category) {
      await store.update('expenseCategories', catModal.category.id, { name })
      push('Catégorie renommée', 'success')
    } else {
      await store.create('expenseCategories', {
        id: crypto.randomUUID(),
        name,
        active: true,
        sortOrder: expenseCategories.length,
      })
      push('Catégorie créée', 'success')
    }
    setCatModal({ open: false, category: null })
  }

  const seedCategories = async () => {
    if (!store) return
    for (let i = 0; i < USUAL_CATEGORIES.length; i++) {
      await store.create('expenseCategories', {
        id: crypto.randomUUID(),
        name: USUAL_CATEGORIES[i],
        active: true,
        sortOrder: i,
      })
    }
    push('Catégories ajoutées', 'success')
  }

  const moveCategory = async (cat: ExpenseCategory, dir: -1 | 1) => {
    if (!store) return
    const sorted = [...activeCategories].sort((a, b) => a.sortOrder - b.sortOrder)
    const idx = sorted.findIndex((c) => c.id === cat.id)
    const swap = sorted[idx + dir]
    if (!swap) return
    await store.update('expenseCategories', cat.id, { sortOrder: swap.sortOrder })
    await store.update('expenseCategories', swap.id, { sortOrder: cat.sortOrder })
  }

  const deleteExpense = async () => {
    if (!store || !confirmDeleteExp) return
    await store.remove('expenses', confirmDeleteExp.id)
    push('Dépense supprimée', 'success')
    setConfirmDeleteExp(null)
  }
  const deleteCategory = async () => {
    if (!store || !confirmDeleteCat) return
    await store.remove('expenseCategories', confirmDeleteCat.id)
    push('Catégorie supprimée', 'success')
    setConfirmDeleteCat(null)
  }

  const exportCSV = () => {
    const header = 'Date;Catégorie;Note;Bande;Montant;Récurrence;Prochaine échéance\n'
    const lines = filtered.map((e) =>
      [
        e.date,
        catName(e.categoryId),
        e.note,
        e.bandId ? (bands.find((b) => b.id === e.bandId)?.name ?? '') : 'Toute la ferme',
        e.amountFcfa,
        RECURRENCE_LABEL[e.recurrence],
        e.nextDueOn ?? '',
      ].join(';'),
    )
    const blob = new Blob(['﻿' + header + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `depenses-${range.from}-${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
    push('Export CSV téléchargé', 'success')
  }

  const salariesCategory = activeCategories.find((c) => c.name.toLowerCase() === 'salaires')

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      <Reveal delay={0} className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-secondary">
          {expenses.length === 0
            ? 'Aucune dépense pour l’instant.'
            : `${expenses.length} dépense${expenses.length > 1 ? 's' : ''} enregistrée${expenses.length > 1 ? 's' : ''}`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() =>
              openExpenseModal(null, {
                categoryId: salariesCategory?.id,
                note: `${today.slice(0, 7)}`,
              })
            }
            disabled={!salariesCategory}
            title={salariesCategory ? undefined : 'Créez d’abord la catégorie « Salaires »'}
          >
            Dépense de salaires
          </Button>
          <Button onClick={() => openExpenseModal()}>+ Nouvelle dépense</Button>
        </div>
      </Reveal>

      {/* Catalogue */}
      <Reveal delay={55}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Catégories de dépenses</h2>
            <div className="flex gap-2">
              {expenseCategories.length === 0 ? (
                <Button variant="outline" onClick={() => void seedCategories()}>
                  Ajouter les catégories habituelles
                </Button>
              ) : null}
              <Button
                variant="outline"
                onClick={() => {
                  setCatModal({ open: true, category: null })
                  setCatNameInput('')
                  setCatError('')
                }}
              >
                + Créer une catégorie
              </Button>
            </div>
          </div>
          {expenseCategories.length === 0 ? (
            <EmptyState
              title="Aucune catégorie"
              message="Créez une catégorie ou ajoutez les catégories habituelles pour classer vos dépenses."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    onClick={() => {
                      setCatModal({ open: true, category: null })
                      setCatNameInput('')
                      setCatError('')
                    }}
                  >
                    Créer une catégorie
                  </Button>
                  <Button variant="outline" onClick={() => void seedCategories()}>
                    Ajouter les catégories habituelles
                  </Button>
                </div>
              }
            />
          ) : (
            <ul className="flex flex-col">
              {activeCategories.map((c, i) => (
                <li
                  key={c.id}
                  className="py-2.5 flex flex-wrap items-center gap-2 border-t first:border-t-0 text-sm"
                  style={{ borderColor: 'var(--glass-border)', opacity: c.active ? 1 : 0.55 }}
                >
                  <span className="text-xs text-secondary tabular-nums w-6">{i + 1}.</span>
                  <span className="font-semibold flex-1 min-w-0">{c.name}</span>
                  {!c.active ? <span className="text-xs text-secondary">(inactive)</span> : null}
                  <Button variant="outline" className="!py-1 !px-2 text-xs" onClick={() => moveCategory(c, -1)} disabled={i === 0} aria-label={`Monter ${c.name}`}>↑</Button>
                  <Button variant="outline" className="!py-1 !px-2 text-xs" onClick={() => moveCategory(c, 1)} disabled={i === activeCategories.length - 1} aria-label={`Descendre ${c.name}`}>↓</Button>
                  <Button
                    variant="outline"
                    className="!py-1 !px-2.5 text-xs"
                    onClick={() => {
                      setCatModal({ open: true, category: c })
                      setCatNameInput(c.name)
                      setCatError('')
                    }}
                  >
                    Renommer
                  </Button>
                  <Button
                    variant="outline"
                    className="!py-1 !px-2.5 text-xs"
                    onClick={() => void store?.update('expenseCategories', c.id, { active: !c.active })}
                  >
                    {c.active ? 'Désactiver' : 'Réactiver'}
                  </Button>
                  {!catUsage(c.id) ? (
                    <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => setConfirmDeleteCat(c)}>
                      Supprimer
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      </Reveal>

      {/* Cartes période */}
      <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
        <StatCard label="Total dépenses (période)" icon={<IconExpenses width={20} height={20} />} tone="warn" value={countPeriod > 0 ? fcfa(totalPeriod) : '—'} revealDelay={0} />
        <StatCard label="Nombre de dépenses" icon={<IconExpenses width={20} height={20} />} tone="neutral" value={countPeriod > 0 ? countPeriod : '—'} revealDelay={55} />
        <StatCard
          label="Catégorie la plus coûteuse"
          icon={<IconExpenses width={20} height={20} />}
          tone="warn"
          value={topCategory ? catName(topCategory.id) : '—'}
          revealDelay={110}
        />
        <StatCard
          label="Coût moyen par plateau"
          icon={<IconExpenses width={20} height={20} />}
          tone="accent"
          value={cpt !== null ? `${fcfa(Math.round(cpt))}` : traysPeriod > 0 || expenses.length > 0 ? '—' : '—'}
          revealDelay={165}
        />
      </div>
      {expenses.length > 0 && cpt === null ? (
        <p className="text-xs text-secondary -mt-2">
          Prix de revient indisponible : il faut des dépenses et de la production sur la période.
        </p>
      ) : null}

      {/* À venir */}
      {upcoming.length > 0 ? (
        <Reveal delay={220}>
          <GlassCard className="p-5 md:p-6">
            <h2 className="font-bold text-lg mb-1">À venir</h2>
            <p className="text-sm text-secondary mb-4">Échéances des 30 prochains jours.</p>
            <ul className="flex flex-col">
              {upcoming.map((e) => {
                const overdue = e.nextDueOn! < today
                const soon = !overdue && e.nextDueOn! <= addDays(today, 3)
                return (
                  <li
                    key={e.id}
                    className="py-3 flex flex-wrap items-center gap-3 border-t first:border-t-0"
                    style={{ borderColor: 'var(--glass-border)' }}
                  >
                    <div
                      className="flex-1 min-w-0 rounded-lg px-3 py-2"
                      style={
                        overdue || soon
                          ? { border: '1.5px solid var(--danger-border)' }
                          : { border: '1px solid var(--glass-border)' }
                      }
                    >
                      <p className="text-sm font-semibold flex items-center gap-2">
                        {catName(e.categoryId)}
                        {overdue || soon ? (
                          <span
                            className="inline-block w-2 h-2 rounded-full shrink-0"
                            style={{
                              background: 'var(--danger)',
                              boxShadow: '0 0 0 3px color-mix(in srgb, var(--danger) 25%, transparent)',
                            }}
                            aria-label={overdue ? 'Échéance dépassée' : 'Échéance proche'}
                          />
                        ) : null}
                      </p>
                      <p className="text-xs text-secondary">
                        {fcfa(e.amountFcfa)} · échéance {formatDateFR(e.nextDueOn!)}
                        {e.recurrence === 'semaine' ? ' · chaque semaine' : e.recurrence === 'mois' ? ' · chaque mois' : ''}
                        {e.note ? ` · ${e.note}` : ''}
                      </p>
                    </div>
                    <Button variant="outline" className="!py-1.5 !px-3 text-xs" onClick={() => openDue(e)}>
                      Enregistrer cette dépense
                    </Button>
                  </li>
                )
              })}
            </ul>
          </GlassCard>
        </Reveal>
      ) : null}

      {/* Liste */}
      <Reveal delay={275}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Dépenses</h2>
            <Button variant="outline" onClick={exportCSV} disabled={filtered.length === 0}>
              Exporter CSV
            </Button>
          </div>
          <div className="flex flex-col gap-4 mb-4">
            <DateRangePicker value={range} onChange={setRange} />
            <div className="flex flex-wrap gap-3">
              <input
                type="search"
                className="field-input !w-48"
                placeholder="Rechercher…"
                aria-label="Rechercher une dépense"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Catégorie
                <select className="field-input !w-auto" value={fCategory} onChange={(e) => setFCategory(e.target.value)}>
                  <option value="all">Toutes</option>
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Bande
                <select className="field-input !w-auto" value={fBand} onChange={(e) => setFBand(e.target.value)}>
                  <option value="all">Toutes</option>
                  <option value="ferme">Toute la ferme</option>
                  {bands.map((b) => (
                    <option key={b.id} value={b.id}>{bandOptionLabel(b)}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <DataTable<Expense>
            columns={[
              { key: 'date', header: 'Date', render: (e) => formatDateFR(e.date) },
              { key: 'cat', header: 'Catégorie', role: 'title', render: (e) => catName(e.categoryId) },
              { key: 'note', header: 'Note', render: (e) => <span className="text-secondary">{e.note || '—'}</span> },
              {
                key: 'bande',
                header: 'Bande',
                render: (e) => (e.bandId ? (bands.find((b) => b.id === e.bandId)?.name ?? '—') : 'Toute la ferme'),
              },
              {
                key: 'montant',
                header: 'Montant',
                role: 'amount',
                render: (e) => <span className="tabular-nums font-semibold">{fcfa(e.amountFcfa)}</span>,
              },
              {
                key: 'rec',
                header: 'Récurrence',
                render: (e) =>
                  e.recurrence !== 'aucune' ? (
                    <span className="text-xs">
                      {RECURRENCE_LABEL[e.recurrence]}
                      {e.nextDueOn ? ` · ${formatDateFR(e.nextDueOn)}` : ''}
                    </span>
                  ) : (
                    <span className="text-secondary">—</span>
                  ),
              },
              {
                key: 'actions',
                header: '',
                render: (e) => (
                  <div className="flex gap-2">
                    <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => openExpenseModal(e)}>
                      Modifier
                    </Button>
                    <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => setConfirmDeleteExp(e)}>
                      Supprimer
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={filtered}
            rowKey={(e) => e.id}
            emptyMessage="Aucune dépense sur la période"
          />
        </GlassCard>
      </Reveal>

      {/* Répartition */}
      <Reveal delay={330}>
        <GlassCard className="p-5 md:p-6">
          <h2 className="font-bold text-lg mb-4">Répartition par catégorie</h2>
          {breakdown.length === 0 ? (
            <p className="text-sm text-secondary py-4 text-center">Aucune dépense sur la période.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {breakdown.map((r, i) => (
                <li key={r.category?.id ?? 'inconnue'}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-semibold">{r.category?.name ?? '—'}</span>
                    <span className="tabular-nums text-secondary">
                      {fcfa(r.amount)} · {r.pct.toFixed(0)} %
                    </span>
                  </div>
                  <div
                    className="h-2.5 rounded-full overflow-hidden"
                    style={{ background: 'var(--glass-bg-strong)' }}
                    role="img"
                    aria-label={`${r.category?.name ?? 'Catégorie'} : ${r.pct.toFixed(0)} %`}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${r.pct}%`,
                        background: 'var(--accent)',
                        transition: 'width 0.6s var(--ease)',
                        transitionDelay: `${i * 60}ms`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {breakdownTotal > 0 ? (
            <p className="text-xs text-secondary mt-4">Total : {fcfa(breakdownTotal)}</p>
          ) : null}
        </GlassCard>
      </Reveal>

      {/* Prix de revient par bande (estimation) */}
      {bands.length > 0 && expenses.length > 0 ? (
        <Reveal delay={385}>
          <GlassCard className="p-5 md:p-6">
            <h2 className="font-bold text-lg mb-1">Prix de revient estimé par bande</h2>
            <p className="text-sm text-secondary mb-4">
              Estimation : dépenses de la bande + part des dépenses « Toute la ferme » répartie au
              prorata des œufs produits, divisée par les plateaux sains produits par la bande.
            </p>
            <ul className="flex flex-col">
              {bands.map((b) => {
                const est = bandCostEstimate(b.id, expenses, productionEntries, bands, ept)
                return (
                  <li
                    key={b.id}
                    className="py-2.5 flex items-center gap-3 border-t first:border-t-0 text-sm"
                    style={{ borderColor: 'var(--glass-border)' }}
                  >
                    <span className="font-semibold flex-1">{b.name}</span>
                    {est !== null ? (
                      <span className="tabular-nums font-bold">{fcfa(Math.round(est))} / plateau</span>
                    ) : (
                      <span className="text-secondary">—</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </GlassCard>
        </Reveal>
      ) : null}

      {/* Modale dépense */}
      <Modal
        open={expModal.open}
        onClose={() => setExpModal({ open: false, expense: null })}
        title={expModal.expense ? 'Modifier la dépense' : 'Nouvelle dépense'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setExpModal({ open: false, expense: null })}>Annuler</Button>
            <Button type="button" onClick={() => expFormRef.current?.requestSubmit()}>Enregistrer</Button>
          </div>
        }
      >
        <form ref={expFormRef} onSubmit={(e) => void saveExpense(e)} className="flex flex-col gap-4" noValidate>
          <Field label="Date" type="date" value={exDate} max={today} onChange={(e) => setExDate(e.target.value)} required />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="exp-cat" className="text-sm font-semibold">Catégorie</label>
            <select id="exp-cat" className="field-input" value={exCategory} onChange={(e) => setExCategory(e.target.value)}>
              {activeCategories.filter((c) => c.active || c.id === exCategory).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {activeCategories.length === 0 ? (
              <p className="text-xs">
                <button type="button" className="underline font-semibold" onClick={() => { setExpModal({ open: false, expense: null }); setCatModal({ open: true, category: null }); setCatNameInput(''); setCatError(''); }}>
                  Créer une catégorie
                </button>
              </p>
            ) : null}
          </div>
          <Field label="Montant (FCFA)" type="number" inputMode="numeric" min={1} step={1} value={exAmount} onChange={(e) => setExAmount(e.target.value)} required />
          <Field label="Note (facultatif)" value={exNote} onChange={(e) => setExNote(e.target.value)} placeholder="Ex. : personne concernée pour les salaires" />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="exp-band" className="text-sm font-semibold">Bande (facultatif)</label>
            <select id="exp-band" className="field-input" value={exBand} onChange={(e) => setExBand(e.target.value)}>
              <option value="">Toute la ferme</option>
              {bands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="exp-rec-label">Récurrence (facultatif)</span>
            <Segmented
              ariaLabel="Récurrence"
              value={exRec}
              onChange={setExRec}
              options={(Object.keys(RECURRENCE_LABEL) as ExpenseRecurrence[]).map((r) => ({
                value: r,
                label: RECURRENCE_LABEL[r],
              }))}
            />
          </div>
          {exError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{exError}</p> : null}
        </form>
      </Modal>

      {/* Modale échéance */}
      <Modal
        open={dueModal !== null}
        onClose={() => setDueModal(null)}
        title="Enregistrer cette dépense"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDueModal(null)}>Annuler</Button>
            <Button type="submit" form="due-expense-form">Enregistrer</Button>
          </div>
        }
      >
        {dueModal ? (
          <form id="due-expense-form" onSubmit={(e) => void postDue(e)} className="flex flex-col gap-4" noValidate>
            <p className="text-sm text-secondary">
              {catName(dueModal.categoryId)} · échéance {formatDateFR(dueModal.nextDueOn ?? '')}
            </p>
            <Field
              label="Montant (FCFA)"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={dueAmount}
              onChange={(e) => setDueAmount(e.target.value)}
              required
            />
            {dueError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{dueError}</p> : null}
          </form>
        ) : null}
      </Modal>

      {/* Modale catégorie */}
      <Modal
        open={catModal.open}
        onClose={() => setCatModal({ open: false, category: null })}
        title={catModal.category ? 'Renommer la catégorie' : 'Créer une catégorie'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCatModal({ open: false, category: null })}>Annuler</Button>
            <Button type="submit" form="category-form">{catModal.category ? 'Enregistrer' : 'Créer'}</Button>
          </div>
        }
      >
        <form id="category-form" onSubmit={(e) => void saveCategory(e)} className="flex flex-col gap-4" noValidate>
          <Field label="Nom" value={catNameInput} onChange={(e) => setCatNameInput(e.target.value)} error={catError} required />
        </form>
      </Modal>

      {/* Confirmations */}
      <Modal
        open={confirmDeleteExp !== null}
        onClose={() => setConfirmDeleteExp(null)}
        title="Supprimer la dépense ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDeleteExp(null)}>Annuler</Button>
            <Button type="button" onClick={() => void deleteExpense()}>Supprimer</Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          La dépense du {confirmDeleteExp ? formatDateFR(confirmDeleteExp.date) : ''} (
          {confirmDeleteExp ? fcfa(confirmDeleteExp.amountFcfa) : ''}) sera supprimée.
        </p>
      </Modal>
      <Modal
        open={confirmDeleteCat !== null}
        onClose={() => setConfirmDeleteCat(null)}
        title="Supprimer la catégorie ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDeleteCat(null)}>Annuler</Button>
            <Button type="button" onClick={() => void deleteCategory()}>Supprimer</Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          « {confirmDeleteCat?.name} » sera supprimée. Seules les catégories inutilisées peuvent être supprimées.
        </p>
      </Modal>
    </div>
  )
}
