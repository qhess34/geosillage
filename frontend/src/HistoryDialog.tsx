import { useEffect, useState } from 'react'
import { api, HistoryOp, SeqState } from './api'
import { Confirm } from './Dialogs'
import { locale, t, useLang } from './i18n'

// Journal of the edits: go back to the state after any of them (the undone ones stay in the list, greyed out)
function when(ts: number): string {
  const d = new Date(ts * 1000)
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay ? d.toLocaleTimeString(locale()) : d.toLocaleString(locale())
}

export function HistoryDialog({
  projectId,
  onClose,
  onDone,
  onError,
}: {
  projectId: string
  onClose: () => void
  onDone: (s: SeqState & { done?: string }) => unknown
  onError: (m: string) => void
}) {
  useLang()
  const [data, setData] = useState<{ ops: HistoryOp[]; max_ops: number } | null>(null)
  const [ask, setAsk] = useState<{ op: HistoryOp; n: number } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.history(projectId).then(setData, (e) => onError(e.message))
  }, [projectId, onError])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !ask && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, ask])

  const go = async (op: HistoryOp) => {
    setAsk(null)
    setBusy(true)
    try {
      const r = await api.revertHistory(projectId, op.id)
      await onDone({ ...r, done: t(r.action === 'undo' ? 'hist.doneUndo' : 'hist.doneRedo', { n: r.n }) })
      onClose()
    } catch (e) {
      onError((e as Error).message)
      setBusy(false)
    }
  }
  const click = (op: HistoryOp) => {
    const ops = data!.ops
    if (op.undone) return go(op)
    const n = ops.filter((o) => !o.undone && o.id > op.id).length
    if (n === 0) return
    setAsk({ op, n })
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={t('hist.title')}>
        <h2>{t('hist.title')}</h2>
        {!data ? (
          <p className="muted">…</p>
        ) : data.ops.length === 0 ? (
          <p className="muted">{t('hist.empty')}</p>
        ) : (
          <ul className="history-list">
            {data.ops.map((op, i) => {
              const current = !op.undone && (i === 0 || data.ops[i - 1].undone === 1)
              return (
                <li key={op.id} className={op.undone ? 'undone' : ''} data-testid="history-op">
                  <span className="when">{when(op.ts)}</span>
                  <span className="what">
                    <strong>{op.label}</strong>
                    {op.summary && <span className="muted small-text"> — {op.summary}</span>}
                  </span>
                  {current ? (
                    <span className="muted small-text">{t('hist.current')}</span>
                  ) : (
                    <button disabled={busy} onClick={() => click(op)}>
                      {op.undone ? t('hist.redoTo') : t('hist.revertTo')}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {data && <p className="small-text muted">{t('hist.limit', { n: data.max_ops })}</p>}
        <div className="actions">
          <button onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
      {ask && (
        <Confirm title={t('hist.confirmTitle')} confirmLabel={t('hist.revertTo')} onConfirm={() => go(ask.op)} onCancel={() => setAsk(null)}>
          <p>{t('hist.confirm', { n: ask.n })}</p>
        </Confirm>
      )}
    </div>
  )
}
