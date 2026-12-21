import { api, GpxSummary, PhotoRow, SeqState, Sequence } from './api'
import { MenuItem } from './ContextMenu'
import { t, tp } from './i18n'
import { Issue, IssueKind, issueText } from './issues'
import { SnapScope } from './OsmSnapPanel'

// Context menu (right click) on the map, the timeline or a sequence
export type MenuContext = { x: number; y: number; kind: 'photos' | 'sequence'; range?: [number, number]; sequenceId?: number | null }
export type SnapOpen = { scope: SnapScope; sequenceId: number | null; bounds?: [number, number] }
export type YawTarget = { photo_ids?: number[]; start_idx?: number; end_idx?: number; sequence_id?: number; all?: boolean }
export type YawReset = { target: YawTarget; what: string }
export type ValueDlg = { kind: 'offset' | 'yaw'; range: [number, number] }

export interface MenuDeps {
  projectId: string
  photos: PhotoRow[]
  sequences: Sequence[]
  gpx: GpxSummary | null
  isPnx: boolean
  goIdx: (idx: number) => void
  openSnap: (s: SnapOpen) => void
  openGpxSnap: (r?: [number, number]) => void
  openValueDlg: (v: ValueDlg) => void
  confirmYawReset: (c: YawReset) => void
  applyState: (s: SeqState & { done?: string }) => unknown
  activeIssues: Issue[]
  ignoreIssues: (list: Issue[], ignore: boolean) => void
  ignoreAllOfKind: (kind: IssueKind) => void
  clearSelection: () => void
  onError: (m: string) => void
}

export function contextMenuItems(ctx: MenuContext | null, d: MenuDeps): { title: string; items: MenuItem[] } {
  const { projectId, photos, sequences, gpx, isPnx, goIdx, openGpxSnap, applyState } = d
  if (!ctx) return { title: '', items: [] }
  if (ctx.kind === 'sequence') {
    const sq = sequences.find((x) => x.id === ctx.sequenceId)
    return {
      title: sq ? t('menu.sequenceTitle', { name: sq.name, n: sq.count }) : t('menu.sequence'),
      items: [
        {
          label: t('menu.snapOsm'),
          disabled: !sq,
          onClick: () => {
            if (!sq) return
            goIdx(sq.start_idx)
            d.openSnap({ scope: 'sequence', sequenceId: sq.id })
          },
        },
        {
          label: t('menu.yawResetSeq'),
          disabled: !sq,
          onClick: () => sq && d.confirmYawReset({ target: { sequence_id: sq.id }, what: t('yaw.what.seq', { name: sq.name }) }),
        },
        ...(gpx && sq ? [{ label: t('menu.snapGpx'), onClick: () => openGpxSnap([sq.start_idx, sq.end_idx]) }] : []),
      ],
    }
  }
  const r = ctx.range as [number, number]
  const inSeq = photos[r[0]]?.sequence_id ?? null
  const sameSeq = inSeq != null && photos.slice(r[0], r[1] + 1).every((p) => p.sequence_id === inSeq)
  const sq = sameSeq ? sequences.find((x) => x.id === inSeq) : undefined
  const nSel = r[1] - r[0] + 1
  const these = r[0] === r[1] ? t('menu.thisPhoto') : t('menu.thesePhotos', { n: nSel })
  const items: MenuItem[] = [
    {
      label: tp('menu.snapOsm', nSel),
      onClick: () => d.openSnap({ scope: 'custom', sequenceId: inSeq, bounds: r }),
    },
    ...(gpx
      ? [{ label: tp('menu.snapGpx', nSel), onClick: () => openGpxSnap(r) }]
      : []),
    { label: t('menu.offset', { these }), onClick: () => d.openValueDlg({ kind: 'offset', range: r }) },
    { label: t('menu.yaw', { these }), onClick: () => d.openValueDlg({ kind: 'yaw', range: r }) },
    {
      label: t('menu.yawReset', { these }),
      onClick: () => d.confirmYawReset({ target: { start_idx: r[0], end_idx: r[1] }, what: t('yaw.what.sel', { n: nSel }) }),
    },
  ]
  // alerts of the selection can be ignored (alone, or every alert of their type)
  const here = d.activeIssues.filter((i) => ['stop', 'spacing', 'gps_dop', 'heading', 'jump', 'no_heading'].includes(i.kind) && i.start <= r[1] && i.end >= r[0])
  if (here.length) {
    items.push({ label: t('menu.ignoreHere', { these, n: here.length }), onClick: () => d.ignoreIssues(here, true) })
    for (const k of [...new Set(here.map((i) => i.kind))])
      items.push({
        label: t('menu.ignoreAllKind', { type: issueText(k).title, n: d.activeIssues.filter((i) => i.kind === k).length }),
        onClick: () => d.ignoreAllOfKind(k),
      })
  }
  if (!isPnx && photos.slice(r[0], r[1] + 1).every((p) => p.sequence_id == null))
    items.push({
      label: tp('menu.createSeq', nSel),
      onClick: () =>
        api.createSequence(projectId, r[0], r[1]).then((st) => {
          applyState({ ...st, done: t('menu.seqCreated', { from: r[0] + 1, to: r[1] + 1 }) })
          d.clearSelection()
        }, (er) => d.onError(er.message)),
    })
  if (sq)
    items.push({
      label: t('menu.snapWhole', { name: sq.name }),
      onClick: () => d.openSnap({ scope: 'sequence', sequenceId: sq.id }),
    })
  return { title: r[0] === r[1] ? t('menu.photoTitle', { a: r[0] + 1 }) : t('menu.photosTitle', { a: r[0] + 1, b: r[1] + 1 }), items }
}
