import { useState } from 'react'
import { api, UndoState } from './api'
import { Confirm } from './Dialogs'
import { t, useLang, type Key } from './i18n'

export type Scope = 'all' | 'seq' | 'sel'
export type Mode = 'rotate' | 'set'

// One bulk setting (camera orientation = yaw, or heading offset): « rotate by N° » (relative) or « set to N° »
// (absolute, N = 0 resets), on the whole ride, the sequence of the displayed photo or the selected range.
export default function BulkAngle({
  projectId,
  kind,
  label,
  help,
  seq,
  range,
  nAll,
  onDone,
  onError,
}: {
  projectId: string
  kind: 'yaw' | 'heading'
  label: string
  help: string
  seq: { id: number; name: string; count: number } | null // sequence of the displayed photo
  range: [number, number] | null // selection on the timeline
  nAll: number
  onDone: (u?: UndoState) => void
  onError: (m: string) => void
}) {
  useLang()
  const [mode, setMode] = useState<Mode>('set')
  const [scope, setScope] = useState<Scope>('all')
  const [value, setValue] = useState('0')
  const [ask, setAsk] = useState(false)
  const nSel = range ? Math.abs(range[1] - range[0]) + 1 : 0
  const eff: Scope = scope === 'sel' && !range ? 'all' : scope === 'seq' && !seq ? 'all' : scope
  const n = eff === 'all' ? nAll : eff === 'seq' ? seq!.count : nSel
  const v = Number(value.replace(',', '.'))
  const valid = value.trim() !== '' && Number.isFinite(v) && Math.abs(v) <= 360 && (mode === 'set' || v !== 0)
  const what = eff === 'all' ? t('bulk.what.all') : eff === 'seq' ? t('yaw.what.seq', { name: seq!.name }) : t('yaw.what.sel', { n: nSel })
  const run = () => {
    setAsk(false)
    const tgt = eff === 'all' ? { all: true as const } : eff === 'seq' ? { sequence_id: seq!.id } : { start_idx: range![0], end_idx: range![1] }
    const p =
      kind === 'yaw'
        ? mode === 'rotate'
          ? api.rotateYaw(projectId, tgt, v)
          : api.setYaw(projectId, tgt, v === 0 ? null : v)
        : api.headingOffset(projectId, tgt, v, mode === 'rotate')
    p.then((r) => onDone(r.undo), (e) => onError(e.message))
  }
  const k = `bulk.${kind}`
  const tk = (suffix: string) => t(`${k}.${mode}${suffix}` as Key, { what, n, value: v })
  return (
    <div className="form-row bulk-angle" data-kind={kind}>
      <span title={help}>{label}</span>
      <span>
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} aria-label={t('bulk.mode')}>
          <option value="rotate">{t('bulk.rotate')}</option>
          <option value="set">{t('bulk.set')}</option>
        </select>{' '}
        <input className="num" type="number" step="0.5" min={-360} max={360} value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('bulk.angle')} />°{' '}
        <select value={eff} onChange={(e) => setScope(e.target.value as Scope)} aria-label={t('bulk.scope')}>
          <option value="all">{t('bulk.scope.all')}</option>
          <option value="seq" disabled={!seq}>
            {t('bulk.scope.seq')}
          </option>
          <option value="sel" disabled={!range} title={range ? undefined : t('bulk.scope.selNone')}>
            {t('bulk.scope.sel')}
          </option>
        </select>{' '}
        <button className="small" disabled={!valid} onClick={() => setAsk(true)} title={tk('Help')}>
          {t('bulk.apply')}
        </button>
        <span className="muted"> {tk('Help')}</span>
      </span>
      {ask && (
        <Confirm
          title={t('bulk.confirmTitle', { n })}
          confirmLabel={t('bulk.confirm', { n })}
          onCancel={() => setAsk(false)}
          onConfirm={run}
        >
          <p>{tk('Body')}</p>
          <p className="muted">{t('bulk.undo')}</p>
        </Confirm>
      )}
    </div>
  )
}
