import { useState } from 'react'
import { FsListing } from './api'
import { t, useLang } from './i18n'

// Selection = include entries (folders: recursive; files: alone) and exclude entries (files / folders). The most
// specific entry covering a path wins, as on the server (importer.scan).
export interface Sel {
  inc: string[]
  exc: string[]
}

export const sepOf = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/')
const under = (p: string, root: string) => p === root || p.startsWith(root.endsWith(sepOf(root)) ? root : root + sepOf(root))
const deepest = (list: string[], p: string) => list.filter((r) => under(p, r)).reduce((n, r) => Math.max(n, r.length), -1)

export type State = 'on' | 'off' | 'partial'

export function stateOf(sel: Sel, p: string): State {
  const on = deepest(sel.inc, p) > deepest(sel.exc, p)
  const opposite = (on ? sel.exc : sel.inc).some((r) => r !== p && under(r, p))
  return opposite ? 'partial' : on ? 'on' : 'off'
}

export function toggle(sel: Sel, p: string, checked: boolean): Sel {
  const keep = (l: string[]) => l.filter((r) => !under(r, p))
  const inc = keep(sel.inc)
  const exc = keep(sel.exc)
  const covered = deepest(inc, p) > deepest(exc, p) // by an ancestor
  if (checked && !covered) inc.push(p)
  if (!checked && covered) exc.push(p)
  return { inc, exc }
}

const join = (dir: string, name: string) => (dir.endsWith(sepOf(dir)) ? dir + name : dir + sepOf(dir) + name)

function Check({ state, label, onChange }: { state: State; label: string; onChange: (on: boolean) => void }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={state === 'on'}
      ref={(el) => {
        if (el) el.indeterminate = state === 'partial'
      }}
      onChange={() => onChange(state !== 'on')}
    />
  )
}

// Folder content is listed (file names only, no EXIF) when the folder is expanded
function Dir({ path, name, sel, onSel, cache, load, depth }: {
  path: string
  name: string
  sel: Sel
  onSel: (s: Sel) => void
  cache: Record<string, FsListing | string>
  load: (p: string) => void
  depth: number
}) {
  const [open, setOpen] = useState(false)
  const l = cache[path]
  const flip = () => {
    if (!open && !l) load(path)
    setOpen(!open)
  }
  return (
    <li className="tree-node">
      <div className="tree-row" style={{ paddingLeft: depth * 16 }}>
        <button className="tree-arrow" aria-expanded={open} aria-label={`${open ? t('imp.collapse') : t('imp.expand')} ${name}`} onClick={flip}>
          {open ? '▾' : '▸'}
        </button>
        <Check state={stateOf(sel, path)} label={name} onChange={(on) => onSel(toggle(sel, path, on))} />
        <button className="tree-name" onClick={flip}>📁 {name}</button>
      </div>
      {open && <Children path={path} sel={sel} onSel={onSel} cache={cache} load={load} depth={depth + 1} />}
    </li>
  )
}

export function Children({ path, sel, onSel, cache, load, depth }: {
  path: string
  sel: Sel
  onSel: (s: Sel) => void
  cache: Record<string, FsListing | string>
  load: (p: string) => void
  depth: number
}) {
  useLang()
  const l = cache[path]
  if (!l) return <p className="muted tree-msg" style={{ paddingLeft: depth * 16 }}>{t('imp.loading')}</p>
  if (typeof l === 'string') return <p className="error tree-msg" style={{ paddingLeft: depth * 16 }}>{l}</p>
  return (
    <ul className="tree">
      {l.dirs.map((d) => (
        <Dir key={d} path={join(path, d)} name={d} sel={sel} onSel={onSel} cache={cache} load={load} depth={depth} />
      ))}
      {!l.dirs.length && !l.files.length && <li className="muted tree-msg" style={{ paddingLeft: depth * 16 }}>{t('fs.empty')}</li>}
      {l.files.map((f) => {
        const p = join(path, f.name)
        const when = f.mtime ? new Date(f.mtime * 1000).toLocaleString() : ''
        return (
          <li key={f.name} className="tree-row tree-file" style={{ paddingLeft: depth * 16 + 22 }}>
            <Check state={stateOf(sel, p)} label={f.name} onChange={(on) => onSel(toggle(sel, p, on))} />
            <span className="tree-name">🖼 {f.name}</span>
            <span className="muted tree-meta">
              {when}
              {f.size != null ? ` · ${(f.size / 1e6).toFixed(1)} ${t('unit.mb')}` : ''}
            </span>
          </li>
        )
      })}
      {l.jpeg_count > l.files.length && <li className="muted tree-msg" style={{ paddingLeft: depth * 16 + 22 }}>{t('fs.more', { n: l.jpeg_count - l.files.length })}</li>}
    </ul>
  )
}

