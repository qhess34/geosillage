import { Dispatch, MutableRefObject, SetStateAction, useCallback, useEffect, useMemo, useState } from 'react'
import { api, PhotoRow, QualityIssue, SeqState, UndoState } from './api'
import { CheckAction } from './CheckCard'
import { t } from './i18n'
import { computeIssues, isIgnorable, Issue, IssueKind, issueKey, issueText, IssueStep, sameIssue, STEP_KINDS, stepOf } from './issues'
import type { StepTab } from './StepBar'

interface IssuesParams {
  projectId: string
  photos: PhotoRow[]
  isPnx: boolean
  current: PhotoRow | null
  goIdxRef: MutableRefObject<(idx: number) => void>
  setSeqStart: (v: number | null) => void
  setRange: (r: [number, number] | null) => void
  setTab: (t: StepTab) => void
  setCenterTick: Dispatch<SetStateAction<number>>
  setConfirmExclude: (v: { range: [number, number]; n: number }) => void
  afterHeadingChange: (u?: UndoState) => unknown
  applyState: (s: SeqState & { done?: string }) => unknown
  setError: (m: string) => void
  setNotice: (m: string) => void
}

// Points to check and the one being corrected (card and list at the top of the tab of their step, N / Shift+N)
export function useIssues({
  projectId,
  photos,
  isPnx,
  current,
  goIdxRef,
  setSeqStart,
  setRange,
  setTab,
  setCenterTick,
  setConfirmExclude,
  afterHeadingChange,
  applyState,
  setError,
  setNotice,
}: IssuesParams) {
  const [quality, setQuality] = useState<QualityIssue[]>([])
  const [confirmInterp, setConfirmInterp] = useState<number[] | null>(null) // photos to place between their neighbours

  // Alerts ignored by the user (keys, see issueKey); headings kept come flagged by the backend
  const [ignoredKeys, setIgnoredKeys] = useState<string[]>([])
  const [showIgnored, setShowIgnored] = useState(false)
  // points to check and ignored keys, reloaded together whenever the photos change (positions, exclusions, headings,
  // undo / redo / history); an older response never overwrites a newer one
  useEffect(() => {
    let stale = false
    if (photos.length) api.quality(projectId).then((q) => !stale && setQuality(q), () => undefined)
    else setQuality([])
    api.ignoredIssues(projectId).then((r) => !stale && setIgnoredKeys(r.keys), () => undefined)
    return () => {
      stale = true
    }
  }, [projectId, photos])
  const everything = useMemo(
    () => {
      const ign = new Set(ignoredKeys) // thousands of keys: a Set, not includes()
      return computeIssues(quality, photos, isPnx).map((i) =>
        isIgnorable(i.kind) && (i.ignored || ign.has(issueKey(i, photos))) ? { ...i, ignored: true } : { ...i, ignored: false },
      )
    },
    [quality, photos, isPnx, ignoredKeys],
  )
  // Everything left to check, in the order of the ride (N / Shift+N, step tabs, Bilan); the ignored ones apart
  const checkPoints = useMemo(() => everything.filter((i) => !i.ignored), [everything])
  const ignoredIssues = useMemo(() => everything.filter((i) => i.ignored), [everything])
  // the same, per step (list at the top of the step's tab)
  const byStep = (list: Issue[]) => {
    const by = (st: IssueStep) => list.filter((c) => STEP_KINDS[st].includes(c.kind))
    return { dups: by('dups'), gps: by('gps'), seq: by('seq') }
  }
  const issuesByStep = useMemo(() => byStep(checkPoints), [checkPoints])
  const ignoredByStep = useMemo(() => byStep(ignoredIssues), [ignoredIssues])
  // Ignore / report again (headings: the manual heading is kept; others: key in the project). Undoable.
  const setIgnored = useCallback(
    async (list: Issue[], ignore: boolean) => {
      if (!list.length) return
      try {
        const heads = list.filter((i) => i.kind === 'heading')
        const others = list.filter((i) => i.kind !== 'heading')
        let undo: UndoState | undefined
        if (heads.length) {
          const ids = heads.flatMap((i) => photos.slice(i.start, i.end + 1).filter((p) => !p.excluded).map((p) => p.id))
          undo = (await api.ignoreHeadings(projectId, ids, ignore)).undo
        }
        if (others.length) {
          const r = await api.setIgnoredIssues(projectId, others.map((i) => issueKey(i, photos)), ignore)
          setIgnoredKeys(r.keys)
          undo = r.undo
        }
        afterHeadingChange(undo)
        setNotice(t(ignore ? 'issues.ignored' : 'issues.unignored', { n: list.length }))
      } catch (er) {
        setError((er as Error).message)
      }
    },
    [projectId, photos, afterHeadingChange],
  )
  // Bilan information (unreadable metadata, irregular interval): raw keys
  const setIgnoredRaw = useCallback(
    (keys: string[], ignore: boolean) =>
      api.setIgnoredIssues(projectId, keys, ignore).then((r) => {
        setIgnoredKeys(r.keys)
        afterHeadingChange(r.undo)
        setNotice(t(ignore ? 'issues.ignored' : 'issues.unignored', { n: keys.length }))
      }, (er) => setError(er.message)),
    [projectId, afterHeadingChange],
  )
  // « Ignorer toutes les alertes de ce type »: a bulk action, confirmed first
  const ignoreAllOfKind = useCallback(
    (kind: IssueKind) => {
      const list = checkPoints.filter((i) => i.kind === kind)
      if (list.length && window.confirm(t('issues.ignoreAllConfirm', { n: list.length, type: issueText(kind).title }))) setIgnored(list, true)
    },
    [checkPoints, setIgnored],
  )
  // The issue being corrected (card on top of its step's tab), as reached; looked up again in the list at each
  // render: gone = fixed
  const [focusPoint, setFocusPoint] = useState<Issue | null>(null)
  // stop being corrected: its photos, widened or narrowed by hand before comparing them
  const [stopAdj, setStopAdj] = useState<[number, number] | null>(null)
  const focusLive = focusPoint ? checkPoints.find((c) => sameIssue(c, focusPoint)) ?? null : null
  const focusOn = useCallback(
    (c: Issue) => {
      goIdxRef.current(c.start)
      setSeqStart(null)
      setRange(c.end > c.start ? [c.start, c.end] : null)
      setFocusPoint(c)
      setStopAdj(c.kind === 'stop' ? [c.start, c.end] : null)
      const st = stepOf(c.kind)
      setTab(st === 'seq' ? 'sequences' : st)
      setCenterTick((t) => t + 1) // the map shows the photo, even when it does not follow the navigation
    },
    [],
  )
  useEffect(() => {
    const [a, b] = focusPoint?.kind === 'stop' && stopAdj ? stopAdj : [focusPoint?.start ?? 0, focusPoint?.end ?? 0]
    if (focusPoint && (!current || current.idx < a || current.idx > b)) setFocusPoint(null)
  }, [current, focusPoint, stopAdj])
  // « Ignorer » headings to check: the manual heading is right (computed one wrong, GPS lost); points recomputed
  const ignoreHeadings = useCallback(
    (ids: number[]) =>
      api.ignoreHeadings(projectId, ids).then((res) => {
        afterHeadingChange(res.undo)
        setNotice(t('issues.headingKept'))
      }, (er) => setError(er.message)),
    [projectId, afterHeadingChange],
  )
  // Actions of the card on the photos of the issue being corrected (exclusion: confirmed first)
  const fixIssue = useCallback(
    (what: CheckAction) => {
      if (!focusPoint) return
      const r: [number, number] = [focusPoint.start, focusPoint.end]
      const kept = photos.slice(r[0], r[1] + 1).filter((p) => !p.excluded)
      if (what === 'exclude') return setConfirmExclude({ range: r, n: kept.length })
      if (what === 'ignore-headings') return ignoreHeadings(kept.map((p) => p.id))
      if (what === 'interpolate')
        return api.positionsBatch(projectId, { photo_ids: kept.map((p) => p.id), mode: 'interpolate' }).then((res) => {
          if (!res.changed) setError(t('issues.cannotInterp'))
          else setNotice(t('issues.interpDone', { n: res.changed }))
          afterHeadingChange(res.undo)
        }, (er) => setError(er.message))
      if (what === 'clear-headings')
        return api.headingRange(projectId, r[0], r[1], 'clear').then((res) => {
          afterHeadingChange(res.undo)
          setNotice(t('issues.clearDone'))
        }, (er) => setError(er.message))
      return api
        .createSequence(projectId, r[0], r[1])
        .then((st) => applyState({ ...st, done: t('menu.seqCreated', { from: r[0] + 1, to: r[1] + 1 }) }), (er) => setError(er.message))
    },
    [focusPoint, photos, projectId, afterHeadingChange, applyState, ignoreHeadings],
  )
  // « Interpoler tous les trous possibles » (list of things to fix): every hole with a positioned photo before and
  // after; a bulk action, confirmed first
  const askInterpolateAll = useCallback(
    () =>
      api.missingPositions(projectId).then((runs) => {
        const ids = runs.filter((r) => r.prev && r.next).flatMap((r) => r.ids)
        if (ids.length) setConfirmInterp(ids)
        else setNotice(t('issues.noGap'))
      }, (e) => setError(e.message)),
    [projectId],
  )
  const interpolateAll = useCallback(
    (ids: number[]) =>
      api.positionsBatch(projectId, { photo_ids: ids, mode: 'interpolate' }).then((r) => {
        afterHeadingChange(r.undo)
        setNotice(t('issues.interpAllDone', { n: r.changed }))
      }, (e) => setError(e.message)),
    [projectId, afterHeadingChange],
  )
  const nextIssue = useCallback(() => {
    if (!focusPoint) return
    const c = checkPoints.find((x) => x.start > focusPoint.end) ?? checkPoints.find((x) => x.start > focusPoint.start)
    if (c) focusOn(c)
    else setNotice(t('issues.noMore'))
  }, [focusPoint, checkPoints, focusOn])

  return {
    quality,
    setQuality,
    checkPoints,
    issuesByStep,
    ignoredByStep,
    ignoredIssues,
    ignoredKeys,
    showIgnored,
    setShowIgnored,
    setIgnored,
    setIgnoredKeys: setIgnoredRaw,
    ignoreAllOfKind,
    focusPoint,
    setFocusPoint,
    focusLive,
    stopAdj,
    setStopAdj,
    focusOn,
    ignoreHeadings,
    fixIssue,
    askInterpolateAll,
    confirmInterp,
    setConfirmInterp,
    interpolateAll,
    nextIssue,
  }
}
