import { useState, type FormEvent } from 'react'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Segmented } from '../components/ui/Segmented'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import { nextDueDate } from '../lib/calc'
import { formatDateFR, todayISO } from '../lib/dates'
import type { Reminder, ReminderRecurrence } from '../data/types'

const REC_LABEL: Record<ReminderRecurrence, string> = {
  aucune: 'Une fois',
  semaine: 'Chaque semaine',
  mois: 'Chaque mois',
}

export function RappelsPage() {
  const { store, reminders } = useData()
  const { push } = useToast()
  const today = todayISO()

  // ---------- Saisie rapide ----------
  const [title, setTitle] = useState('')
  const [dueOn, setDueOn] = useState(today)
  const [note, setNote] = useState('')
  const [rec, setRec] = useState<ReminderRecurrence>('aucune')
  const [error, setError] = useState('')

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    const t = title.trim()
    if (!t) { setError('Le titre est obligatoire.'); return }
    if (!dueOn) { setError('La date est obligatoire.'); return }
    await store.create('reminders', {
      id: crypto.randomUUID(),
      title: t,
      dueOn,
      done: false,
      note: note.trim(),
      recurrence: rec,
    })
    push('Rappel enregistré', 'success')
    setTitle('')
    setDueOn(today)
    setNote('')
    setRec('aucune')
    setError('')
  }

  const toggle = async (r: Reminder) => {
    if (!store) return
    if (!r.done) {
      // Cocher : une récurrence recrée la prochaine échéance.
      if (r.recurrence !== 'aucune') {
        const next = nextDueDate(r.dueOn, r.recurrence)
        if (next) {
          await store.create('reminders', {
            id: crypto.randomUUID(),
            title: r.title,
            dueOn: next,
            done: false,
            note: r.note,
            recurrence: r.recurrence,
          })
        }
      }
      await store.update('reminders', r.id, { done: true })
      push('Rappel fait', 'success')
    } else {
      await store.update('reminders', r.id, { done: false })
      push('Rappel rouvert', 'success')
    }
  }

  const deleteReminder = async (r: Reminder) => {
    if (!store) return
    await store.remove('reminders', r.id)
    push('Rappel supprimé', 'success')
  }

  const aFaire = reminders
    .filter((r) => !r.done)
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1))
  const faits = reminders
    .filter((r) => r.done)
    .sort((a, b) => (a.dueOn < b.dueOn ? 1 : -1))
  const enRetard = (r: Reminder) => !r.done && r.dueOn < today

  const ReminderRow = ({ r }: { r: Reminder }) => {
    const late = enRetard(r)
    return (
      <li className="py-2.5 flex flex-wrap items-center gap-3 border-t first:border-t-0" style={{ borderColor: 'var(--glass-border)' }}>
        <button
          type="button"
          role="checkbox"
          aria-checked={r.done}
          aria-label={r.done ? `Rouvrir « ${r.title} »` : `Cocher « ${r.title} »`}
          onClick={() => void toggle(r)}
          className="w-5 h-5 rounded-md border-2 shrink-0 cursor-pointer flex items-center justify-center"
          style={{
            borderColor: r.done ? 'var(--accent)' : 'var(--glass-border)',
            background: r.done ? 'var(--accent)' : 'transparent',
          }}
        >
          {r.done ? <span style={{ color: 'var(--accent-text)' }} className="text-xs font-bold">✓</span> : null}
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold flex items-center gap-2" style={r.done ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>
            {r.title}
            {late ? (
              <span
                className="inline-block w-2 h-2 rounded-full shrink-0"
                style={{
                  background: 'var(--danger)',
                  boxShadow: '0 0 0 3px color-mix(in srgb, var(--danger) 25%, transparent)',
                }}
                aria-label="En retard"
              />
            ) : null}
          </p>
          <p className="text-xs text-secondary">
            {formatDateFR(r.dueOn)}
            {r.recurrence !== 'aucune' ? ` · ${REC_LABEL[r.recurrence].toLowerCase()}` : ''}
            {r.note ? ` · ${r.note}` : ''}
          </p>
        </div>
        <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => void deleteReminder(r)}>
          Supprimer
        </Button>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <Reveal delay={0}>
        <GlassCard className="p-5">
          <h2 className="font-bold text-lg mb-4">Nouveau rappel</h2>
          <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
            <Field label="Titre" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. : Vacciner la bande A" required />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Date" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} required />
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold" id="rec-label">Récurrence</span>
                <Segmented
                  ariaLabel="Récurrence"
                  value={rec}
                  onChange={setRec}
                  options={(Object.keys(REC_LABEL) as ReminderRecurrence[]).map((r) => ({ value: r, label: REC_LABEL[r] }))}
                />
              </div>
            </div>
            <Field label="Note (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} />
            {error ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{error}</p> : null}
            <div className="flex justify-end">
              <Button type="submit">Ajouter</Button>
            </div>
          </form>
        </GlassCard>
      </Reveal>

      <Reveal delay={55}>
        <GlassCard className="p-5 md:p-6">
          <h2 className="font-bold text-lg mb-2">À faire</h2>
          {aFaire.length === 0 ? (
            <EmptyState title="Aucun rappel à faire" message="Ajoutez un rappel ci-dessus." />
          ) : (
            <ul className="flex flex-col">{aFaire.map((r) => <ReminderRow key={r.id} r={r} />)}</ul>
          )}
        </GlassCard>
      </Reveal>

      {faits.length > 0 ? (
        <Reveal delay={110}>
          <GlassCard className="p-5 md:p-6">
            <h2 className="font-bold text-lg mb-2">Faits</h2>
            <ul className="flex flex-col">{faits.map((r) => <ReminderRow key={r.id} r={r} />)}</ul>
          </GlassCard>
        </Reveal>
      ) : null}
    </div>
  )
}
