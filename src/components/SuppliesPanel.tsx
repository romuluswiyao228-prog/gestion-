import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from './ui/Button'
import { DataTable } from './ui/DataTable'
import { EmptyState } from './ui/EmptyState'
import { Field } from './ui/Field'
import { GlassCard } from './ui/GlassCard'
import { Modal } from './ui/Modal'
import { Segmented } from './ui/Segmented'
import { useToast } from './ui/toast-context'
import { useData } from '../data/hooks'
import {
  autonomyDays,
  feedPerTray,
  supplyAvgDailyConsumption,
  supplyStock,
} from '../lib/calc'
import { addDays, formatDateFR, todayISO } from '../lib/dates'
import { bandOptionLabel, SUPPLY_CATEGORY_LABEL, SUPPLY_MOVEMENT_LABEL } from '../lib/labels'
import type {
  SupplyItem,
  SupplyCategory,
  SupplyMovement,
  SupplyMovementKind,
} from '../data/types'

const CATEGORIES = Object.keys(SUPPLY_CATEGORY_LABEL) as SupplyCategory[]
const CONSUMPTION_KINDS: SupplyMovementKind[] = ['sortie', 'perte']

export function SuppliesPanel() {
  const {
    store,
    bands,
    productionEntries,
    expenseCategories,
    supplyItems,
    supplyMovements,
    settings,
  } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayISO()
  const ept = settings.eggsPerTray

  // ---------- Filtres liste ----------
  const [query, setQuery] = useState('')
  const [fCat, setFCat] = useState<'all' | SupplyCategory>('all')

  const activeItems = useMemo(
    () =>
      supplyItems
        .filter((i) => i.active)
        .sort((a, b) => SUPPLY_CATEGORY_LABEL[a.category].localeCompare(SUPPLY_CATEGORY_LABEL[b.category]) || a.name.localeCompare(b.name)),
    [supplyItems],
  )
  const stockOf = (id: string) => supplyStock(supplyMovements, id)

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    return activeItems.filter(
      (i) =>
        (fCat === 'all' || i.category === fCat) &&
        (!q || i.name.toLowerCase().includes(q)),
    )
  }, [activeItems, fCat, query])

  // ---------- Actions rapides ----------
  const [itemModal, setItemModal] = useState<{ open: boolean; item: SupplyItem | null }>({ open: false, item: null })
  const [entryModal, setEntryModal] = useState<{ open: boolean; itemId: string | null }>({ open: false, itemId: null })
  const [exitModal, setExitModal] = useState<{ open: boolean; itemId: string | null; kind: 'sortie' | 'perte' | 'ajustement' }>({ open: false, itemId: null, kind: 'sortie' })
  const exitFormRef = useRef<HTMLFormElement>(null)
  const [fabModal, setFabModal] = useState(false)

  const openEntry = (itemId: string | null = null) => setEntryModal({ open: true, itemId })
  const openExit = (itemId: string | null = null, kind: 'sortie' | 'perte' | 'ajustement' = 'sortie') =>
    setExitModal({ open: true, itemId, kind })
  const openFab = () => setFabModal(true)

  useEffect(() => {
    const a = searchParams.get('action')
    if (a === 'entree') { openEntry(); setSearchParams({}, { replace: true }) }
    else if (a === 'sortie') { openExit(); setSearchParams({}, { replace: true }) }
    else if (a === 'fabrication') { openFab(); setSearchParams({}, { replace: true }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // ---------- Modale article ----------
  const [itName, setItName] = useState('')
  const [itCat, setItCat] = useState<SupplyCategory>('aliment')
  const [itUnit, setItUnit] = useState('')
  const [itThreshold, setItThreshold] = useState('')
  const [itExpiry, setItExpiry] = useState('')
  const [itNote, setItNote] = useState('')
  const [itError, setItError] = useState('')

  const openItemModal = (item: SupplyItem | null = null) => {
    setItemModal({ open: true, item })
    setItName(item?.name ?? '')
    setItCat(item?.category ?? 'aliment')
    setItUnit(item?.unit ?? '')
    setItThreshold(item?.alertThreshold != null ? String(item.alertThreshold) : '')
    setItExpiry(item?.expiryDate ?? '')
    setItNote(item?.note ?? '')
    setItError('')
  }

  const saveItem = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    const name = itName.trim()
    const unit = itUnit.trim()
    if (!name || !unit) {
      setItError('Nom et unité sont obligatoires.')
      return
    }
    const threshold = itThreshold.trim() === '' ? null : Number(itThreshold)
    if (threshold !== null && (!Number.isFinite(threshold) || threshold < 0)) {
      setItError('Seuil d’alerte invalide.')
      return
    }
    const payload = {
      name,
      category: itCat,
      unit,
      alertThreshold: threshold,
      expiryDate: itExpiry || null,
      note: itNote.trim(),
      active: itemModal.item?.active ?? true,
    }
    if (itemModal.item) {
      await store.update('supplyItems', itemModal.item.id, payload)
      push('Article modifié', 'success')
    } else {
      await store.create('supplyItems', { id: crypto.randomUUID(), ...payload })
      push('Article créé', 'success')
    }
    setItemModal({ open: false, item: null })
  }

  // ---------- Modale entrée ----------
  const [enItem, setEnItem] = useState('')
  const [enQty, setEnQty] = useState('')
  const [enDate, setEnDate] = useState(today)
  const [enCost, setEnCost] = useState('')
  const [enNote, setEnNote] = useState('')
  const [enWithExpense, setEnWithExpense] = useState(false)
  const [enExpCat, setEnExpCat] = useState('')
  const [enExpAmount, setEnExpAmount] = useState('')
  const [enError, setEnError] = useState('')

  useEffect(() => {
    if (entryModal.open) {
      setEnItem(entryModal.itemId ?? activeItems[0]?.id ?? '')
      setEnQty('')
      setEnDate(today)
      setEnCost('')
      setEnNote('')
      setEnWithExpense(false)
      setEnExpCat(expenseCategories[0]?.id ?? '')
      setEnExpAmount('')
      setEnError('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryModal])

  const qtyNum = Number(enQty)
  const costNum = enCost.trim() === '' ? null : Number(enCost)
  const expAmountDefault =
    enWithExpense && Number.isFinite(qtyNum) && qtyNum > 0 && costNum !== null
      ? Math.round(qtyNum * costNum)
      : null

  const saveEntry = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    if (!enItem) { setEnError('Choisissez un article.'); return }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) { setEnError('Quantité invalide.'); return }
    if (!enDate || enDate > today) { setEnError('Date invalide.'); return }
    if (enWithExpense) {
      const raw = enExpAmount.trim() === '' ? expAmountDefault : Math.round(Number(enExpAmount))
      const amt = raw === null ? NaN : raw
      if (!enExpCat || !Number.isInteger(amt) || amt <= 0) {
        setEnError('Catégorie de dépense et montant valides requis.')
        return
      }
      await store.recordSupplyEntry({
        itemId: enItem, qty: qtyNum, date: enDate, unitCost: costNum, note: enNote.trim(),
        expense: { categoryId: enExpCat, amountFcfa: amt, note: enNote.trim() || 'Achat stock' },
      })
    } else {
      await store.recordSupplyEntry({
        itemId: enItem, qty: qtyNum, date: enDate, unitCost: costNum, note: enNote.trim(),
      })
    }
    push('Entrée enregistrée', 'success')
    setEntryModal({ open: false, itemId: null })
  }

  // ---------- Modale sortie / perte / ajustement ----------
  const [exItem, setExItem] = useState('')
  const [exQty, setExQty] = useState('')
  const [exDate, setExDate] = useState(today)
  const [exBand, setExBand] = useState('')
  const [exNote, setExNote] = useState('')
  const [exError, setExError] = useState('')

  useEffect(() => {
    if (exitModal.open) {
      setExItem(exitModal.itemId ?? activeItems[0]?.id ?? '')
      setExQty('')
      setExDate(today)
      setExBand('')
      setExNote('')
      setExError('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitModal])

  const exQtyNum = Number(exQty)
  const exStock = exItem ? stockOf(exItem) : 0

  const saveExit = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    if (!exItem) { setExError('Choisissez un article.'); return }
    if (!Number.isFinite(exQtyNum) || exQtyNum <= 0) { setExError('Quantité invalide.'); return }
    if (exitModal.kind === 'ajustement' && !exNote.trim()) {
      setExError('Une note est obligatoire pour un ajustement.'); return
    }
    try {
      await store.recordSupplyExit({
        itemId: exItem,
        qty: exQtyNum,
        kind: exitModal.kind,
        date: exDate,
        bandId: exBand || null,
        note: exNote.trim(),
      })
      push('Mouvement enregistré', 'success')
      setExitModal({ open: false, itemId: null, kind: 'sortie' })
    } catch (err) {
      setExError(err instanceof Error ? err.message : 'Erreur')
    }
  }

  // ---------- Modale fabrication ----------
  const [fabProd, setFabProd] = useState('')
  const [fabQty, setFabQty] = useState('')
  const [fabDate, setFabDate] = useState(today)
  const [fabNote, setFabNote] = useState('')
  const [fabLines, setFabLines] = useState<{ itemId: string; qty: string }[]>([{ itemId: '', qty: '' }])
  const [fabError, setFabError] = useState('')

  useEffect(() => {
    if (fabModal) {
      setFabProd(supplyItems.find((i) => i.category === 'provende' && i.active)?.id ?? '')
      setFabQty('')
      setFabDate(today)
      setFabNote('')
      setFabLines([{ itemId: supplyItems.find((i) => i.category === 'ingredient' && i.active)?.id ?? '', qty: '' }])
      setFabError('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fabModal])

  const ingredientItems = activeItems.filter((i) => i.category === 'ingredient' || i.category === 'aliment')
  const provendeItems = activeItems.filter((i) => i.category === 'provende')

  const saveFab = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    const q = Number(fabQty)
    if (!fabProd || !Number.isFinite(q) || q <= 0) { setFabError('Produit et quantité valides requis.'); return }
    const lines = fabLines
      .filter((l) => l.itemId && Number(l.qty) > 0)
      .map((l) => ({ itemId: l.itemId, qty: Number(l.qty) }))
    if (lines.length === 0) { setFabError('Ajoutez au moins un ingrédient.'); return }
    try {
      await store.recordFabrication({ productItemId: fabProd, qty: q, date: fabDate, lines, note: fabNote.trim() })
      push('Fabrication enregistrée', 'success')
      setFabModal(false)
    } catch (err) {
      setFabError(err instanceof Error ? err.message : 'Erreur')
    }
  }

  // ---------- Historique des mouvements ----------
  const [mvItem, setMvItem] = useState('all')
  const [mvKind, setMvKind] = useState<'all' | SupplyMovementKind>('all')
  const [mvQuery, setMvQuery] = useState('')
  const [confirmDeleteMv, setConfirmDeleteMv] = useState<SupplyMovement | null>(null)

  const itemName = (id: string) => supplyItems.find((i) => i.id === id)?.name ?? '—'
  const itemUnit = (id: string) => supplyItems.find((i) => i.id === id)?.unit ?? ''

  const filteredMovements = useMemo(() => {
    const q = mvQuery.trim().toLowerCase()
    return [...supplyMovements]
      .filter((m) => mvItem === 'all' || m.itemId === mvItem)
      .filter((m) => mvKind === 'all' || m.kind === mvKind)
      .filter((m) => !q || itemName(m.itemId).toLowerCase().includes(q) || m.note.toLowerCase().includes(q))
      .sort((a, b) => (a.date < b.date ? 1 : -1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplyMovements, supplyItems, mvItem, mvKind, mvQuery])

  const deleteMovement = async () => {
    if (!store || !confirmDeleteMv) return
    await store.remove('supplyMovements', confirmDeleteMv.id)
    push('Mouvement supprimé', 'success')
    setConfirmDeleteMv(null)
  }

  const exportCSV = () => {
    const header = 'Date;Article;Type;Quantité;Unité;Coût unitaire;Bande;Note\n'
    const lines = filteredMovements.map((m) =>
      [
        m.date,
        itemName(m.itemId),
        SUPPLY_MOVEMENT_LABEL[m.kind] ?? m.kind,
        m.qty,
        itemUnit(m.itemId),
        m.unitCost ?? '',
        m.bandId ? (bands.find((b) => b.id === m.bandId)?.name ?? '') : '',
        m.note,
      ].join(';'),
    )
    const blob = new Blob(['﻿' + header + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'mouvements-stock.csv'
    a.click()
    URL.revokeObjectURL(url)
    push('Export CSV téléchargé', 'success')
  }

  // ---------- Indicateurs par article ----------
  const range14 = useMemo(() => ({ from: addDays(today, -13), to: today }), [today])
  const indicators = (item: SupplyItem) => {
    const outDays = supplyMovements.filter(
      (m) => m.itemId === item.id && CONSUMPTION_KINDS.includes(m.kind) && m.date >= range14.from && m.date <= range14.to,
    ).length
    if (outDays < 7) return null
    const avg = supplyAvgDailyConsumption(supplyMovements, item.id, range14)
    const stock = stockOf(item.id)
    const auto = autonomyDays(stock, avg)
    const fpt = item.category === 'aliment'
      ? feedPerTray(supplyMovements, item.id, productionEntries, ept, range14)
      : null
    return { avg, auto, fpt }
  }

  const expiryAlert = (item: SupplyItem) => {
    if (!item.expiryDate) return null
    if (item.expiryDate < today) return 'expiré'
    if (item.expiryDate <= addDays(today, 14)) return 'bientôt'
    return null
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-secondary">
          {supplyItems.length === 0
            ? 'Aucun article pour l’instant.'
            : `${activeItems.length} article${activeItems.length > 1 ? 's' : ''} en catalogue`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => openExit(null, 'perte')}>Perte</Button>
          <Button variant="outline" onClick={() => openExit(null, 'ajustement')}>Ajustement</Button>
          <Button variant="outline" onClick={openFab} disabled={provendeItems.length === 0} title={provendeItems.length === 0 ? 'Créez d’abord un article « provende »' : undefined}>
            Fabrication de provende
          </Button>
          <Button variant="outline" onClick={() => openExit()}>Sortie (utilisation)</Button>
          <Button onClick={() => openEntry()}>+ Entrée (achat)</Button>
        </div>
      </div>

      {/* Catalogue */}
      <GlassCard className="p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-bold text-lg">Articles</h2>
          <Button variant="outline" onClick={() => openItemModal()}>+ Créer un article</Button>
        </div>
        {supplyItems.length === 0 ? (
          <EmptyState
            title="Aucun article"
            message="Créez le premier article (maïs, aliment, vaccin, matériel…) pour gérer les stocks d’approvisionnement."
            action={<Button onClick={() => openItemModal()}>Créer un article</Button>}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 mb-4">
              <input
                type="search"
                className="field-input !w-56"
                placeholder="Rechercher un article…"
                aria-label="Rechercher un article"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Segmented
                ariaLabel="Filtrer par catégorie"
                value={fCat}
                onChange={setFCat}
                options={[
                  { value: 'all', label: 'Toutes' },
                  ...CATEGORIES.map((c) => ({ value: c, label: SUPPLY_CATEGORY_LABEL[c] })),
                ]}
              />
            </div>
            {filteredItems.length === 0 ? (
              <p className="text-sm text-secondary py-6 text-center">Aucun article pour ces filtres.</p>
            ) : (
              <ul className="flex flex-col">
                {filteredItems.map((item) => {
                  const stock = stockOf(item.id)
                  const low = item.alertThreshold !== null && stock <= item.alertThreshold
                  const exp = expiryAlert(item)
                  const ind = indicators(item)
                  return (
                    <li key={item.id} className="py-3 border-t first:border-t-0" style={{ borderColor: 'var(--glass-border)' }}>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                            {item.name}
                            <span className="chip !text-[10px]">{SUPPLY_CATEGORY_LABEL[item.category]}</span>
                            {low || exp ? (
                              <span
                                className="inline-block w-2 h-2 rounded-full shrink-0"
                                style={{
                                  background: 'var(--danger)',
                                  boxShadow: '0 0 0 3px color-mix(in srgb, var(--danger) 25%, transparent)',
                                }}
                                aria-label={low ? 'Sous le seuil' : 'Péremption proche'}
                              />
                            ) : null}
                          </p>
                          <p className="text-xs text-secondary">
                            Stock : <span className="tabular-nums font-semibold" style={{ color: 'var(--text)' }}>{stock} {item.unit}</span>
                            {item.alertThreshold !== null ? ` · seuil ${item.alertThreshold} ${item.unit}` : ''}
                            {item.expiryDate ? ` · péremption ${formatDateFR(item.expiryDate)}${exp === 'expiré' ? ' (dépassée)' : exp === 'bientôt' ? ' (< 14 j)' : ''}` : ''}
                            {item.note ? ` · ${item.note}` : ''}
                          </p>
                          {ind ? (
                            <p className="text-xs text-secondary mt-0.5">
                              Conso moy. {ind.avg !== null ? `${ind.avg.toFixed(2)} ${item.unit}/j` : '—'}
                              {' · '}Autonomie {ind.auto !== null ? `environ ${Math.floor(ind.auto)} jours` : '—'}
                              {ind.fpt !== null ? ` · ${ind.fpt.toFixed(2)} ${item.unit}/plateau` : ''}
                            </p>
                          ) : (
                            <p className="text-xs text-secondary mt-0.5">
                              Indicateurs : — (pas assez de jours de sorties)
                            </p>
                          )}
                        </div>
                        <div className="flex gap-1.5 flex-wrap">
                          <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => openEntry(item.id)}>Entrée</Button>
                          <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => openExit(item.id)}>Sortie</Button>
                          <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => openItemModal(item)}>Modifier</Button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </GlassCard>

      {/* Historique des mouvements */}
      {supplyMovements.length > 0 ? (
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Mouvements</h2>
            <Button variant="outline" onClick={exportCSV} disabled={filteredMovements.length === 0}>Exporter CSV</Button>
          </div>
          <div className="flex flex-col gap-3 mb-4">
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Article
                <select className="field-input !w-auto" value={mvItem} onChange={(e) => setMvItem(e.target.value)}>
                  <option value="all">Tous</option>
                  {supplyItems.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </label>
              <Segmented
                ariaLabel="Filtrer par type"
                value={mvKind}
                onChange={setMvKind}
                options={[
                  { value: 'all', label: 'Tous' },
                  ...(['entree', 'sortie', 'fabrication_entree', 'fabrication_sortie', 'perte', 'ajustement'] as SupplyMovementKind[]).map((k) => ({ value: k, label: SUPPLY_MOVEMENT_LABEL[k] })),
                ]}
              />
            </div>
            <input
              type="search"
              className="field-input !w-56"
              placeholder="Rechercher…"
              aria-label="Rechercher un mouvement"
              value={mvQuery}
              onChange={(e) => setMvQuery(e.target.value)}
            />
          </div>
          <DataTable<SupplyMovement>
            columns={[
              { key: 'date', header: 'Date', render: (m) => formatDateFR(m.date) },
              { key: 'article', header: 'Article', role: 'title', render: (m) => itemName(m.itemId) },
              { key: 'type', header: 'Type', render: (m) => SUPPLY_MOVEMENT_LABEL[m.kind] ?? m.kind },
              {
                key: 'qty',
                header: 'Quantité',
                role: 'amount',
                render: (m) => (
                  <span className="tabular-nums font-semibold">
                    {m.qty >= 0 ? '+' : '−'}{Math.abs(m.qty)} {itemUnit(m.itemId)}
                  </span>
                ),
              },
              { key: 'bande', header: 'Bande', render: (m) => (m.bandId ? (bands.find((b) => b.id === m.bandId)?.name ?? '—') : '—') },
              { key: 'note', header: 'Note', render: (m) => <span className="text-secondary">{m.note || '—'}</span> },
              {
                key: 'actions',
                header: '',
                render: (m) => (
                  <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => setConfirmDeleteMv(m)}>Supprimer</Button>
                ),
              },
            ]}
            rows={filteredMovements}
            rowKey={(m) => m.id}
            emptyMessage="Aucun mouvement pour ces filtres"
          />
        </GlassCard>
      ) : null}

      {/* Modale article */}
      <Modal
        open={itemModal.open}
        onClose={() => setItemModal({ open: false, item: null })}
        title={itemModal.item ? 'Modifier l’article' : 'Créer un article'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setItemModal({ open: false, item: null })}>Annuler</Button>
            <Button type="submit" form="supply-item-form">{itemModal.item ? 'Enregistrer' : 'Créer'}</Button>
          </div>
        }
      >
        <form id="supply-item-form" onSubmit={(e) => void saveItem(e)} className="flex flex-col gap-4" noValidate>
          <Field label="Nom" value={itName} onChange={(e) => setItName(e.target.value)} required />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="it-cat-label">Catégorie</span>
            <Segmented
              ariaLabel="Catégorie"
              value={itCat}
              onChange={setItCat}
              options={CATEGORIES.map((c) => ({ value: c, label: SUPPLY_CATEGORY_LABEL[c] }))}
            />
          </div>
          <Field label="Unité (kg, sac, litre, unité…)" value={itUnit} onChange={(e) => setItUnit(e.target.value)} placeholder="kg" required />
          <Field label="Seuil d’alerte (facultatif)" type="number" inputMode="decimal" min={0} step="any" value={itThreshold} onChange={(e) => setItThreshold(e.target.value)} />
          <Field label="Date de péremption (facultatif)" type="date" value={itExpiry} onChange={(e) => setItExpiry(e.target.value)} />
          <Field label="Note (facultatif)" value={itNote} onChange={(e) => setItNote(e.target.value)} />
          {itError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{itError}</p> : null}
        </form>
      </Modal>

      {/* Modale entrée */}
      <Modal
        open={entryModal.open}
        onClose={() => setEntryModal({ open: false, itemId: null })}
        title="Entrée (achat)"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEntryModal({ open: false, itemId: null })}>Annuler</Button>
            <Button type="submit" form="supply-entry-form">Enregistrer</Button>
          </div>
        }
      >
        <form id="supply-entry-form" onSubmit={(e) => void saveEntry(e)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="en-item" className="text-sm font-semibold">Article</label>
            <select id="en-item" className="field-input" value={enItem} onChange={(e) => setEnItem(e.target.value)}>
              {activeItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
            </select>
          </div>
          <Field label="Quantité" type="number" inputMode="decimal" min={0} step="any" value={enQty} onChange={(e) => setEnQty(e.target.value)} required />
          <Field label="Date" type="date" value={enDate} max={today} onChange={(e) => setEnDate(e.target.value)} required />
          <Field label="Coût unitaire (FCFA, facultatif)" type="number" inputMode="numeric" min={0} step={1} value={enCost} onChange={(e) => setEnCost(e.target.value)} />
          <Field label="Note (facultatif)" value={enNote} onChange={(e) => setEnNote(e.target.value)} />
          <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
            <input type="checkbox" checked={enWithExpense} onChange={(e) => setEnWithExpense(e.target.checked)} />
            Créer la dépense associée
          </label>
          {enWithExpense ? (
            <div className="flex flex-col gap-3 pl-4 border-l-2" style={{ borderColor: 'var(--glass-border)' }}>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="en-exp-cat" className="text-sm font-semibold">Catégorie de dépense</label>
                <select id="en-exp-cat" className="field-input" value={enExpCat} onChange={(e) => setEnExpCat(e.target.value)}>
                  {expenseCategories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {expenseCategories.length === 0 ? <p className="text-xs text-secondary">Créez d’abord des catégories dans Dépenses.</p> : null}
              </div>
              <Field
                label="Montant de la dépense (FCFA)"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={enExpAmount}
                onChange={(e) => setEnExpAmount(e.target.value)}
                placeholder={expAmountDefault !== null ? String(expAmountDefault) : 'Quantité × coût unitaire'}
              />
            </div>
          ) : null}
          {enError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{enError}</p> : null}
        </form>
      </Modal>

      {/* Modale sortie / perte / ajustement */}
      <Modal
        open={exitModal.open}
        onClose={() => setExitModal({ open: false, itemId: null, kind: 'sortie' })}
        title={exitModal.kind === 'sortie' ? 'Sortie (utilisation)' : exitModal.kind === 'perte' ? 'Perte' : 'Ajustement'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setExitModal({ open: false, itemId: null, kind: 'sortie' })}>Annuler</Button>
            <Button type="button" onClick={() => exitFormRef.current?.requestSubmit()}>Enregistrer</Button>
          </div>
        }
      >
        <form ref={exitFormRef} onSubmit={(e) => void saveExit(e)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ex-item" className="text-sm font-semibold">Article</label>
            <select id="ex-item" className="field-input" value={exItem} onChange={(e) => setExItem(e.target.value)}>
              {activeItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
            </select>
            {exItem ? (
              <p className="text-xs text-secondary tabular-nums">Stock disponible : {exStock} {itemUnit(exItem)}</p>
            ) : null}
          </div>
          <Field label="Quantité" type="number" inputMode="decimal" min={0} step="any" value={exQty} onChange={(e) => setExQty(e.target.value)} required />
          <Field label="Date" type="date" value={exDate} max={today} onChange={(e) => setExDate(e.target.value)} required />
          {exitModal.kind === 'sortie' ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="ex-band" className="text-sm font-semibold">Bande (facultatif)</label>
              <select id="ex-band" className="field-input" value={exBand} onChange={(e) => setExBand(e.target.value)}>
                <option value="">—</option>
                {bands.map((b) => <option key={b.id} value={b.id}>{bandOptionLabel(b)}</option>)}
              </select>
            </div>
          ) : null}
          <Field
            label={exitModal.kind === 'ajustement' ? 'Note (obligatoire)' : 'Note (facultatif)'}
            value={exNote}
            onChange={(e) => setExNote(e.target.value)}
          />
          {exError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{exError}</p> : null}
        </form>
      </Modal>

      {/* Modale fabrication */}
      <Modal
        open={fabModal}
        onClose={() => setFabModal(false)}
        title="Fabrication de provende"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setFabModal(false)}>Annuler</Button>
            <Button type="submit" form="supply-fab-form">Enregistrer</Button>
          </div>
        }
      >
        <form id="supply-fab-form" onSubmit={(e) => void saveFab(e)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="fab-prod" className="text-sm font-semibold">Article produit</label>
            <select id="fab-prod" className="field-input" value={fabProd} onChange={(e) => setFabProd(e.target.value)}>
              {provendeItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
            </select>
            {provendeItems.length === 0 ? <p className="text-xs text-secondary">Créez d’abord un article de catégorie « provende ».</p> : null}
          </div>
          <Field label="Quantité produite" type="number" inputMode="decimal" min={0} step="any" value={fabQty} onChange={(e) => setFabQty(e.target.value)} required />
          <Field label="Date" type="date" value={fabDate} max={today} onChange={(e) => setFabDate(e.target.value)} required />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Ingrédients consommés</span>
            {fabLines.map((l, idx) => (
              <div key={idx} className="flex gap-2 items-end">
                <div className="flex-1 flex flex-col gap-1">
                  <label className="text-xs text-secondary" htmlFor={`fab-item-${idx}`}>Article</label>
                  <select
                    id={`fab-item-${idx}`}
                    className="field-input"
                    value={l.itemId}
                    onChange={(e) => setFabLines((ls) => ls.map((x, i) => (i === idx ? { ...x, itemId: e.target.value } : x)))}
                  >
                    <option value="">Choisir…</option>
                    {ingredientItems.map((i) => <option key={i.id} value={i.id}>{i.name} (stock {stockOf(i.id)} {i.unit})</option>)}
                  </select>
                </div>
                <div className="w-28 flex flex-col gap-1">
                  <label className="text-xs text-secondary" htmlFor={`fab-qty-${idx}`}>Quantité</label>
                  <input
                    id={`fab-qty-${idx}`}
                    className="field-input"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={l.qty}
                    onChange={(e) => setFabLines((ls) => ls.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))}
                  />
                </div>
                {fabLines.length > 1 ? (
                  <Button type="button" variant="outline" className="!py-1.5 !px-2 text-xs" onClick={() => setFabLines((ls) => ls.filter((_, i) => i !== idx))} aria-label="Retirer la ligne">×</Button>
                ) : null}
              </div>
            ))}
            <Button type="button" variant="outline" className="!py-1.5 text-xs self-start" onClick={() => setFabLines((ls) => [...ls, { itemId: '', qty: '' }])}>
              + Ajouter un ingrédient
            </Button>
          </div>
          <Field label="Note (facultatif)" value={fabNote} onChange={(e) => setFabNote(e.target.value)} />
          {fabError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{fabError}</p> : null}
        </form>
      </Modal>

      {/* Confirmation suppression mouvement */}
      <Modal
        open={confirmDeleteMv !== null}
        onClose={() => setConfirmDeleteMv(null)}
        title="Supprimer le mouvement ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDeleteMv(null)}>Annuler</Button>
            <Button type="button" onClick={() => void deleteMovement()}>Supprimer</Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          Le mouvement du {confirmDeleteMv ? formatDateFR(confirmDeleteMv.date) : ''} sera supprimé ; le stock sera recalculé.
        </p>
      </Modal>
    </div>
  )
}
