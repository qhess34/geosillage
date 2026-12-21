import { useEffect, useState } from 'react'
import { api, FsListing } from './api'
import { Children, Sel, sepOf, stateOf, toggle } from './ImportTree'
import { t, tp, useLang } from './i18n'

interface Props {
  projectId: string
  onClose: () => void
  onStarted: () => void
}

const LAST_DIR = 'pss-last-dir'

function lastDir(): string {
  try {
    return localStorage.getItem(LAST_DIR) || '~'
  } catch {
    return '~'
  }
}

// Tree of the local file system (served by the backend, which runs on this machine) with check boxes:
// a ticked folder brings all its photos (sub-folders included), a folder can be expanded to tick photos one by one
export default function ImportDialog({ projectId, onClose, onStarted }: Props) {
  useLang()
  const [root, setRoot] = useState<string | null>(null)
  const [cache, setCache] = useState<Record<string, FsListing | string>>({})
  const [typed, setTyped] = useState('')
  const [sel, setSel] = useState<Sel>({ inc: [], exc: [] })
  const [count, setCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false) // 2:1 pictures without XMP: 360° or flat?

  const load = (path: string) => {
    api.fs(path).then(
      (l) => setCache((c) => ({ ...c, [path]: l })),
      (e) => setCache((c) => ({ ...c, [path]: (e as Error).message })),
    )
  }

  const go = async (path: string) => {
    try {
      const l = await api.fs(path)
      setCache((c) => ({ ...c, [l.path]: l }))
      setRoot(l.path)
      setTyped(l.path)
      setError(null)
      try {
        localStorage.setItem(LAST_DIR, l.path)
      } catch {
        /* ignore */
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    go(lastDir())
  }, [])

  // number of photos of the selection (file names only, no EXIF reading), shortly after the last change
  useEffect(() => {
    if (!sel.inc.length) {
      setCount(0)
      return
    }
    const h = setTimeout(() => api.fsCount(sel.inc, sel.exc).then((r) => setCount(r.count), () => {}), 200)
    return () => clearTimeout(h)
  }, [sel])

  const rootState = root ? stateOf(sel, root) : 'off'
  const listing = root ? cache[root] : null

  const start = async (media?: '360' | 'flat') => {
    setBusy(true)
    try {
      if (!media) {
        const c = await api.importCheck(projectId, sel.inc, sel.exc) // refused here when the type differs from the project's
        if (c.ask) {
          setAsk(true)
          return
        }
      }
      await api.importPaths(projectId, sel.inc, sel.exc, media)
      onStarted()
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={t('imp.title')}>
        <h2>{t('imp.title')}</h2>
        <p className="muted">
          {t('imp.help')}
        </p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            go(typed)
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('imp.pathPh')} />
          <button type="submit">{t('common.open')}</button>
        </form>
        {root && (
          <div className="fs">
            <div className="fs-head">
              {(() => {
                const parent = typeof listing === 'object' && listing ? listing.parent : null
                return (
                  <button disabled={!parent} onClick={() => parent && go(parent)} title={t('fs.parent')}>
                    ↑
                  </button>
                )
              })()}
              <span className="fs-crumbs mono" title={root}>
                <strong>{root.split(sepOf(root)).filter(Boolean).pop() || root}</strong>
              </span>
              <button onClick={() => setSel(toggle(sel, root, rootState !== 'on'))}>
                {rootState === 'on' ? t('imp.selectNone') : t('imp.selectAll')}
              </button>
            </div>
            <div className="tree-scroll">
              <Children path={root} sel={sel} onSel={setSel} cache={cache} load={load} depth={0} />
            </div>
          </div>
        )}
        <p className="tree-total" role="status">
          <strong>{tp('imp.total', count)}</strong>
        </p>
        {ask && (
          <div className="warn-box small-text" role="alert">
            <p>{t('imp.ask')}</p>
            <div className="row">
              <button className="primary" disabled={busy} onClick={() => start('360')}>
                {t('imp.ask360')}
              </button>
              <button disabled={busy} onClick={() => start('flat')}>
                {t('imp.askFlat')}
              </button>
            </div>
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button onClick={onClose}>{t('common.cancel')}</button>
          <button className="primary" disabled={!count || busy} onClick={() => start()}>
            {count ? tp('imp.startN', count) : t('imp.start')}
          </button>
        </div>
      </div>
    </div>
  )
}
