import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type ColumnRole = 'title' | 'info' | 'amount' | 'actions'

export interface Column<T> {
  key: string
  header: ReactNode
  render: (row: T) => ReactNode
  className?: string
  /**
   * Rôle dans la carte mobile : 'title' (libellé principal, 1re colonne par
   * défaut), 'info' (lignes d'information), 'amount' (montant à droite),
   * 'actions' (menu ⋯, dernière colonne sans en-tête par défaut).
   */
  role?: ColumnRole
}

interface DataTableProps<T> {
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  emptyMessage?: string
}

const PAGE_SIZE = 20
const MAX_INFOS = 3

function ActionMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const updatePosition = useCallback(() => {
    const btn = btnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const panelW = panelRef.current?.offsetWidth ?? 170
    const panelH = panelRef.current?.offsetHeight ?? 140
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - panelW - 8),
    )
    const spaceBelow = window.innerHeight - rect.bottom - 8
    const top =
      spaceBelow >= panelH || rect.top < panelH + 8
        ? Math.min(rect.bottom + 6, Math.max(8, window.innerHeight - panelH - 8))
        : Math.max(8, rect.top - panelH - 6)
    setPos({ top, left })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (btnRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btnRef.current?.focus({ preventScroll: true })
      }
    }
    const onScrollOrResize = () => updatePosition()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open, updatePosition])

  return (
    <div className="relative self-start">
      <button
        ref={btnRef}
        type="button"
        className="btn btn-outline !px-3 !py-1.5 !min-h-[44px]"
        aria-label="Actions"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
      >
        ⋯
      </button>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={panelRef}
              role="menu"
              className="dt-menu-panel toast-in"
              style={{ top: pos.top, left: pos.left }}
              onClick={() => setOpen(false)}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}

function MobileCard<T>({ columns, row }: { columns: Column<T>[]; row: T }) {
  // Colonne titre : rôle explicite, sinon la première.
  const titleCol = columns.find((c) => c.role === 'title') ?? columns[0]
  const last = columns[columns.length - 1]
  const effRole = (c: Column<T>): ColumnRole => {
    if (c === titleCol) return 'title'
    if (c.role === 'amount' || c.role === 'actions' || c.role === 'info') return c.role
    if (c === last && (c.header === '' || c.header == null)) return 'actions'
    return 'info'
  }
  const infos = columns.filter((c) => effRole(c) === 'info')
  const amounts = columns.filter((c) => effRole(c) === 'amount')
  const actions = columns.find((c) => effRole(c) === 'actions')
  const shownInfos = infos.slice(0, MAX_INFOS)
  const extraInfos = infos.slice(MAX_INFOS)
  return (
    <div className="dt-card">
      <div className="dt-card-main">
        <div className="min-w-0 flex-1">
          <div className="dt-card-title">{titleCol.render(row)}</div>
          {shownInfos.length > 0 ? (
            <div className="dt-card-infos">
              {shownInfos.map((c) => (
                <span key={c.key}>
                  {typeof c.header === 'string' ? `${c.header} : ` : null}
                  <b>{c.render(row)}</b>
                </span>
              ))}
            </div>
          ) : null}
          {extraInfos.length > 0 ? (
            <p className="dt-card-extra">
              {extraInfos.map((c, i) => (
                <span key={c.key}>
                  {i > 0 ? ' · ' : null}
                  {c.render(row)}
                </span>
              ))}
            </p>
          ) : null}
        </div>
        {amounts.length > 0 ? (
          <div className="dt-card-amount">
            {amounts.map((c) => (
              <div key={c.key}>
                {c.render(row)}
                {typeof c.header === 'string' && c.header ? <small>{c.header}</small> : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {actions ? (
        <ActionMenu>
          <div className="flex flex-col gap-1 [&_.btn]:w-full [&_.btn]:justify-start">{actions.render(row)}</div>
        </ActionMenu>
      ) : null}
    </div>
  )
}

export function DataTable<T>({ columns, rows, rowKey, emptyMessage = 'Aucune donnée' }: DataTableProps<T>) {
  const [showAll, setShowAll] = useState(false)
  if (rows.length === 0) {
    return <p className="text-sm text-secondary py-6 text-center">{emptyMessage}</p>
  }
  const visibleCards = showAll ? rows : rows.slice(0, PAGE_SIZE)
  return (
    <>
      <div className="dt-table-wrap">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-secondary">
              {columns.map((c) => (
                <th key={c.key} className={`pb-2 pr-4 font-semibold whitespace-nowrap ${c.className ?? ''}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-t" style={{ borderColor: 'var(--glass-border)' }}>
                {columns.map((c) => (
                  <td key={c.key} className={`py-2.5 pr-4 align-middle ${c.className ?? ''}`}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dt-cards">
        {visibleCards.map((row) => (
          <MobileCard key={rowKey(row)} columns={columns} row={row} />
        ))}
        {!showAll && rows.length > PAGE_SIZE ? (
          <button
            type="button"
            className="btn btn-outline w-full"
            onClick={() => setShowAll(true)}
          >
            Afficher plus ({rows.length - PAGE_SIZE})
          </button>
        ) : null}
      </div>
    </>
  )
}
