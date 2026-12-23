import { useEffect, useRef, useState } from 'react'
import { api, NadirDefaults, NadirInfo, NadirMode, nadirOf, NadirProfile, Project, UndoState } from './api'
import HeadingSource from './HeadingSource'
import { Basemap } from './basemaps'
import { Confirm } from './Dialogs'
import { getLang, Key, LANGS, setLang, t, useLang } from './i18n'
import { OverlaySettings, panoramaxPresets } from './panoramaxLayer'

// Settings (button ⚙ of the toolbar): display of the map for every ride, heading computation of this project
export default function SettingsDialog({
  project,
  photoId,
  overlay,
  onOverlay,
  custom,
  onRemoveBasemap,
  onHeadingsSaved,
  onHeadingSource,
  onQualitySaved,
  onNadirSaved,
  onError,
  onClose,
}: {
  project: Project
  photoId: number | null // photo shown: used by the nadir preview
  overlay: OverlaySettings
  onOverlay: (o: OverlaySettings) => void
  custom: Basemap[]
  onRemoveBasemap: (id: string) => void
  onHeadingsSaved: () => void
  onHeadingSource: (u?: UndoState) => void
  onNadirSaved: () => void
  onQualitySaved: () => void // thresholds of the points to check changed: recompute them
  onError: (m: string) => void
  onClose: () => void
}) {
  useLang()
  const [removing, setRemoving] = useState<Basemap | null>(null) // background map to remove, once confirmed
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=alertdialog]')) {
        e.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal settings" role="dialog" aria-label={t('settings.title')}>
        <div className="row between">
          <h2>{t('settings.heading')}</h2>
          <button className="small" onClick={onClose} aria-label={t('common.close')}>
            ✕
          </button>
        </div>
        <div className="small-text">
          <h3>{t('settings.language')}</h3>
          <p className="muted">{t('settings.languageHelp')}</p>
          <select value={getLang()} onChange={(e) => setLang(e.target.value as 'fr' | 'en')} aria-label={t('settings.language')}>
            {LANGS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <OverlayUrl overlay={overlay} onSave={onOverlay} />
        <div className="small-text">
          <h3>{t('settings.basemaps.title')}</h3>
          {custom.length ? (
            <ul className="settings-list">
              {custom.map((b) => (
                <li key={b.id}>
                  <span>
                    <strong>{b.name}</strong> <span className="muted mono break">{b.url}</span>
                  </span>
                  <button className="small danger" onClick={() => setRemoving(b)}>
                    {t('common.remove')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t('settings.basemaps.none')}</p>
          )}
        </div>
        {removing && (
          <Confirm
            title={t('settings.basemaps.removeTitle', { name: removing.name })}
            confirmLabel={t('common.remove')}
            danger
            onCancel={() => setRemoving(null)}
            onConfirm={() => {
              onRemoveBasemap(removing.id)
              setRemoving(null)
            }}
          >
            <p>{t('settings.basemaps.removeBody')}</p>
          </Confirm>
        )}
        <QualitySettings key={JSON.stringify(QUALITY_KEYS.map((k) => project.settings[k]))} p={project} onSaved={onQualitySaved} onError={onError} />
        <NadirSettings p={project} photoId={photoId} onSaved={onNadirSaved} onError={onError} />
        <HeadingSettings key={`${project.settings.heading_min_m}-${project.settings.heading_window_s}`} p={project} onSaved={onHeadingsSaved} onSource={onHeadingSource} onError={onError} />
      </div>
    </div>
  )
}

const QUALITY_KEYS = ['stop_m', 'stop_min', 'spacing_m', 'dop_max', 'heading_diff'] as const
const QUALITY_FIELDS: { key: (typeof QUALITY_KEYS)[number]; min: number; max: number; step: number }[] = [
  { key: 'stop_min', min: 2, max: 100, step: 1 },
  { key: 'stop_m', min: 0.5, max: 50, step: 0.5 },
  { key: 'spacing_m', min: 1, max: 1000, step: 1 },
  { key: 'dop_max', min: 0.5, max: 50, step: 0.5 },
  { key: 'heading_diff', min: 10, max: 180, step: 5 },
]

// Thresholds of the points to check (quality.py), for this project
function QualitySettings({ p, onSaved, onError }: { p: Project; onSaved: () => void; onError: (m: string) => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(QUALITY_KEYS.map((k) => [k, String(p.settings[k])])))
  const save = () =>
    api
      .updateProject(p.id, { settings: Object.fromEntries(QUALITY_KEYS.map((k) => [k, Number(v[k])])) })
      .then(onSaved, (e) => onError(e.message))
  return (
    <div className="small-text">
      <h3>{t('settings.quality.title')}</h3>
      <p className="muted">{t('settings.quality.help')}</p>
      {QUALITY_FIELDS.map((f) => (
        <div key={f.key} className="form-row wide">
          <span>{t(`settings.quality.${f.key}` as Key)}</span>
          <span>
            <input
              className="num"
              type="number"
              min={f.min}
              max={f.max}
              step={f.step}
              value={v[f.key]}
              onChange={(e) => setV({ ...v, [f.key]: e.target.value })}
              aria-label={t(`settings.quality.${f.key}` as Key)}
            />{' '}
            {t(`settings.quality.${f.key}.unit` as Key)}
          </span>
        </div>
      ))}
      <div className="row">
        <button className="small" onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </div>
  )
}

function HeadingSettings({ p, onSaved, onSource, onError }: { p: Project; onSaved: () => void; onSource: (u?: UndoState) => void; onError: (m: string) => void }) {
  const [minM, setMinM] = useState(String(p.settings.heading_min_m))
  const [win, setWin] = useState(String(p.settings.heading_window_s))
  const save = () =>
    api
      .updateProject(p.id, { settings: { heading_min_m: Number(minM), heading_window_s: Number(win) } })
      .then(onSaved, (e) => onError(e.message))
  return (
    <div className="small-text">
      <h3>{t('settings.heading.title')}</h3>
      <p className="muted">{t('settings.heading.help')}</p>
      <HeadingSource p={p} onDone={onSource} onError={onError} />
      <div className="row wrap">
        <label>
          {t('settings.heading.minDist')} <input className="num" type="number" min={1} max={100} value={minM} onChange={(e) => setMinM(e.target.value)} /> m
        </label>
        <label>
          {t('settings.heading.window')} <input className="num" type="number" min={1} max={120} value={win} onChange={(e) => setWin(e.target.value)} /> s
        </label>
        <button className="small" onClick={save}>
          {t('settings.heading.save')}
        </button>
      </div>
    </div>
  )
}

function OverlayUrl({ overlay, onSave }: { overlay: OverlaySettings; onSave: (o: OverlaySettings) => void }) {
  const [url, setUrl] = useState(overlay.url)
  return (
    <div className="small-text">
      <h3>{t('settings.overlay.title')}</h3>
      <p className="muted">{t('settings.overlay.help')}</p>
      <div className="row wrap">
        {panoramaxPresets().map((p) => (
          <label key={p.url}>
            <input
              type="radio"
              name="pnx-source"
              checked={overlay.url === p.url}
              onChange={() => {
                setUrl(p.url)
                onSave({ ...overlay, url: p.url })
              }}
            />{' '}
            {p.label}
          </label>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          const u = url.trim().replace(/\/+$/, '')
          if (/^https?:\/\//.test(u)) onSave({ ...overlay, url: u })
        }}
      >
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://panoramax.example.org" aria-label={t('settings.overlay.other')} />
        <button className="small" type="submit">
          {t('common.save')}
        </button>
      </form>
    </div>
  )
}

const NADIR_MODES: NadirMode[] = ['none', 'blur', 'logo']
const MV = 672 // drawing frame: +-84° from the nadir at 4 px/°, the same as the server's mask
const LIMIT_PX = 75 * 4

type Tool = 'brush' | 'eraser' | 'polygon'

// Canvas over the nadir preview: the drawn zone (white on transparent, saved as a PNG) is shown in red
function MaskCanvas({ pid, onChange, children }: { pid: string; onChange: (blob: Blob | null) => void; children: React.ReactNode }) {
  const view = useRef<HTMLCanvasElement>(null)
  const store = useRef<HTMLCanvasElement | null>(null)
  const [tool, setTool] = useState<Tool>('brush')
  const [deg, setDeg] = useState(6) // brush diameter, degrees
  const [, setPoly] = useState<[number, number][]>([])
  const polyRef = useRef<[number, number][]>([]) // the same vertices, current inside the pointer handlers
  const drag = useRef<number | null>(null) // index of the vertex being moved
  const skipClick = useRef(false) // a press on a vertex is not a new vertex
  const setPts = (next: [number, number][]) => {
    polyRef.current = next
    setPoly(next)
  }
  const [result, setResult] = useState(false) // true: the overlay is hidden to see the blurred preview alone
  const last = useRef<[number, number] | null>(null)
  const get = () => (store.current ??= Object.assign(document.createElement('canvas'), { width: MV, height: MV }))
  const redraw = (pts: [number, number][] = polyRef.current) => {
    const cv = view.current
    const g = cv?.getContext('2d')
    if (!cv || !g) return
    g.clearRect(0, 0, MV, MV)
    // light fill + contour of the zone (the contour is the zone grown by 2 px, minus the zone), so the preview shows through
    const edge = Object.assign(document.createElement('canvas'), { width: MV, height: MV })
    const eg = edge.getContext('2d')!
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1.5, -1.5], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5]]) eg.drawImage(get(), dx, dy)
    eg.globalCompositeOperation = 'destination-out'
    eg.drawImage(get(), 0, 0)
    eg.globalCompositeOperation = 'source-atop'
    eg.fillStyle = '#e03030'
    eg.fillRect(0, 0, MV, MV)
    g.globalAlpha = 0.15
    g.drawImage(get(), 0, 0)
    g.globalCompositeOperation = 'source-atop'
    g.fillStyle = '#e03030'
    g.fillRect(0, 0, MV, MV)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = 1
    g.drawImage(edge, 0, 0)
    g.setLineDash([6, 6])
    g.strokeStyle = '#fff'
    g.beginPath()
    g.arc(MV / 2, MV / 2, LIMIT_PX, 0, 2 * Math.PI)
    g.stroke()
    g.setLineDash([])
    g.strokeStyle = '#ffd400'
    g.lineWidth = 2
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.stroke()
    g.fillStyle = '#ffd400' // vertex handles, to grab and move
    g.strokeStyle = '#333'
    g.lineWidth = 2
    for (const [x, y] of pts) {
      g.beginPath()
      g.arc(x, y, 12, 0, 2 * Math.PI)
      g.fill()
      g.stroke()
    }
  }
  useEffect(() => {
    const im = new Image()
    im.onload = () => {
      // the stored mask is opaque L: its white pixels become the (white, transparent elsewhere) drawing
      const tmp = get().getContext('2d')
      const c = document.createElement('canvas')
      c.width = c.height = MV
      const cg = c.getContext('2d')!
      cg.drawImage(im, (MV - im.width) / 2, (MV - im.height) / 2) // a former 576 px mask (±72°) is centred
      const px = cg.getImageData(0, 0, MV, MV)
      for (let i = 0; i < px.data.length; i += 4) {
        px.data[i + 3] = px.data[i] > 127 ? 255 : 0
        px.data[i] = px.data[i + 1] = px.data[i + 2] = 255
      }
      tmp?.putImageData(px, 0, 0)
      redraw()
    }
    im.src = `/api/projects/${pid}/nadir/mask?t=${Date.now()}`
    redraw()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid])
  const pos = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const r = view.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * MV, ((e.clientY - r.top) / r.height) * MV]
  }
  const ctx = () => {
    const g = get().getContext('2d')!
    g.save()
    g.beginPath()
    g.arc(MV / 2, MV / 2, LIMIT_PX, 0, 2 * Math.PI)
    g.clip() // never beyond 75°
    g.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over'
    g.fillStyle = g.strokeStyle = '#fff'
    g.lineCap = g.lineJoin = 'round'
    g.lineWidth = deg * 4
    return g
  }
  const commit = () => {
    redraw([])
    const cv = get()
    const empty = !cv.getContext('2d')!.getImageData(0, 0, MV, MV).data.some((v, i) => i % 4 === 3 && v > 0)
    cv.toBlob((b) => onChange(empty ? null : b))
  }
  const stroke = (a: [number, number], b: [number, number]) => {
    const g = ctx()
    g.beginPath()
    g.moveTo(...a)
    g.lineTo(...b)
    g.stroke()
    g.restore()
    redraw()
  }
  // index of the vertex under the pointer (about 14 px on screen), -1 if none
  const vertexAt = (p: [number, number]) => {
    const tol = (14 * MV) / view.current!.getBoundingClientRect().width
    return polyRef.current.findIndex(([x, y]) => Math.hypot(x - p[0], y - p[1]) <= tol)
  }
  const down = (e: React.PointerEvent) => {
    if (result) return
    if (tool === 'polygon') {
      const i = vertexAt(pos(e))
      if (i >= 0) {
        drag.current = i
        skipClick.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    last.current = pos(e)
    stroke(last.current, last.current)
  }
  const move = (e: React.PointerEvent) => {
    if (drag.current !== null) {
      const p = pos(e)
      const i = drag.current
      const next = polyRef.current.map((q, j) => (j === i ? p : q))
      setPts(next)
      redraw(next)
      return
    }
    if (!last.current) return
    const p = pos(e)
    stroke(last.current, p)
    last.current = p
  }
  const up = () => {
    if (drag.current !== null) {
      drag.current = null
      return
    }
    if (last.current) {
      last.current = null
      commit()
    }
  }
  const click = (e: React.MouseEvent) => {
    const skip = skipClick.current
    skipClick.current = false
    if (skip || tool !== 'polygon' || result || e.detail > 1) return
    const next = [...polyRef.current, pos(e)]
    setPts(next)
    redraw(next)
  }
  const close = (e: React.MouseEvent) => {
    if (tool !== 'polygon' || polyRef.current.length < 2) return
    const g = ctx()
    g.beginPath()
    polyRef.current.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
    g.fill()
    g.restore()
    setPts([])
    commit()
    e.preventDefault()
  }
  const clear = () => {
    get().getContext('2d')!.clearRect(0, 0, MV, MV)
    setPts([])
    commit()
  }
  return (
    <>
      <p className="muted">{t('settings.nadir.drawHelp')}</p>
      <p className="muted">{t('settings.nadir.zoneShown')}</p>
      <div className="row wrap">
        {(['brush', 'eraser', 'polygon'] as Tool[]).map((k) => (
          <label key={k}>
            <input type="radio" name="nadir-tool" checked={tool === k} onChange={() => (setTool(k), setPts([]), redraw([]))} /> {t(`settings.nadir.${k}` as Key)}
          </label>
        ))}
        {tool === 'polygon' ? (
          <span className="muted">{t('settings.nadir.polyHelp')}</span>
        ) : (
          <label>
            {t('settings.nadir.brushSize')} <input type="range" min={1} max={30} value={deg} onChange={(e) => setDeg(Number(e.target.value))} aria-label={t('settings.nadir.brushSize')} /> {deg}°
          </label>
        )}
        <button className="small" onClick={clear}>
          {t('settings.nadir.clear')}
        </button>
        <button className="small" onClick={() => setResult(!result)} data-testid="nadir-result">
          {t(result ? 'settings.nadir.editZone' : 'settings.nadir.seeResult')}
        </button>
      </div>
      <div className="nadir-draw">
        {children}
        <canvas ref={view} width={MV} height={MV} data-testid="nadir-canvas" style={result ? { visibility: 'hidden' } : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onClick={click} onDoubleClick={close} />
      </div>
    </>
  )
}

// Blur or logo at the nadir (bottom pole of the picture), applied by an export in copy mode; defaults for new projects
function NadirSettings({ p, photoId, onSaved, onError }: { p: Project; photoId: number | null; onSaved: () => void; onError: (m: string) => void }) {
  const [info, setInfo] = useState<NadirInfo | null>(null)
  const [d, setD] = useState<NadirDefaults>(() => nadirOf(p))
  const [shown, setShown] = useState(d) // preview follows the inputs after a short pause
  const [v, setV] = useState(0) // logo version: reloads the preview
  const [note, setNote] = useState('')
  const [emptyZone, setEmptyZone] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const [profile, setProfile] = useState('') // id of the profile last chosen or saved here
  const [applied, setApplied] = useState(0) // remounts the drawing after a profile is applied
  const [name, setName] = useState('')
  const [confirm, setConfirm] = useState<'overwrite' | 'delete' | null>(null)
  useEffect(() => {
    api.nadir(p.id).then(setInfo, (e) => onError(e.message))
  }, [v, p.id, onError])
  useEffect(() => {
    const id = setTimeout(() => setShown(d), 300)
    return () => clearTimeout(id)
  }, [d])
  const reason = !info ? '' : !info.available ? t('settings.nadir.noJpegtran') : p.kind === 'panoramax' ? t('settings.nadir.pnx') : p.media === 'flat' ? t('settings.nadir.flat') : ''
  const off = !info || !!reason
  const fail = (e: Error) => onError(e.message)
  const drawing = d.nadir_mode === 'blur' && d.nadir_shape === 'mask'
  const preview = <img className="nadir-preview" src={api.nadirPreviewUrl(p.id, shown, photoId, v)} alt={t('settings.nadir.preview')} title={t('settings.nadir.preview')} />
  const changed = () => (setV((x) => x + 1), onSaved())
  const saveMask = (b: Blob | null) => {
    setEmptyZone(!b)
    ;(b ? api.putNadirMask(p.id, b) : api.deleteNadirMask(p.id)).then(changed, fail)
  }
  const upload = (f: File | undefined) => f && api.uploadNadirLogo(p.id, f).then(changed, fail)
  const chosen = info?.profiles.find((x) => x.id === profile)
  const label = (x: NadirProfile) => (x.id === 'default' ? t('settings.nadir.defaultProfile') : x.name)
  const apply = (id: string) =>
    api.applyNadirProfile(p.id, id).then((q) => {
      const next = nadirOf(q)
      setProfile(id)
      setD(next)
      setShown(next)
      setEmptyZone(false)
      setApplied((x) => x + 1)
      setNote(t('settings.nadir.profileApplied'))
      changed()
    }, fail)
  // the profile takes the values shown: they are saved in the project too
  const save = () => api.updateProject(p.id, { settings: d })
  const profileSaved = (x: NadirProfile) => {
    setProfile(x.id)
    setName('')
    setNote(t('settings.nadir.profileSaved', { name: label(x) }))
    changed()
  }
  const rotate = (n: number) => setD({ ...d, nadir_logo_rotation: Math.min(359, Math.max(0, Math.round(n) || 0)) })
  return (
    <div className="small-text nadir-settings">
      <h3>{t('settings.nadir.title')}</h3>
      <p className="muted">{t('settings.nadir.help')}</p>
      {reason && <p className="warn-text">{reason}</p>}
      <fieldset disabled={off} className="plain">
        <label className="row">
          {t('settings.nadir.profile')}
          <select value={chosen ? profile : ''} onChange={(e) => e.target.value && apply(e.target.value)} data-testid="nadir-profile">
            <option value="">{t('settings.nadir.chooseProfile')}</option>
            {info?.profiles.map((x) => (
              <option key={x.id} value={x.id}>
                {label(x)}
              </option>
            ))}
          </select>
        </label>
        <div className="row wrap">
          {NADIR_MODES.map((m) => (
            <label key={m}>
              <input type="radio" name="nadir-mode" checked={d.nadir_mode === m} onChange={() => setD({ ...d, nadir_mode: m })} /> {t(`settings.nadir.${m}` as Key)}
            </label>
          ))}
        </div>
        {d.nadir_mode === 'blur' && (
          <div className="row wrap">
            {(['disc', 'mask'] as const).map((k) => (
              <label key={k}>
                <input type="radio" name="nadir-shape" checked={d.nadir_shape === k} onChange={() => setD({ ...d, nadir_shape: k })} /> {t(k === 'disc' ? 'settings.nadir.disc' : 'settings.nadir.drawn')}
              </label>
            ))}
            {d.nadir_shape === 'mask' && (
              <button className="small" onClick={() => setD({ ...d, nadir_shape: 'disc' })}>
                {t('settings.nadir.backToDisc')}
              </button>
            )}
          </div>
        )}
        {d.nadir_mode !== 'none' && !(d.nadir_mode === 'blur' && d.nadir_shape === 'mask') && (
          <label className="row">
            {t('settings.nadir.size')}{' '}
            <input type="range" min={5} max={75} step={1} value={d.nadir_size} onChange={(e) => setD({ ...d, nadir_size: Number(e.target.value) })} aria-label={t('settings.nadir.size')} />{' '}
            {d.nadir_size}°
          </label>
        )}
        {d.nadir_mode === 'logo' && (
          <label className="row">
            {t('settings.nadir.rotation')}
            <input type="range" min={0} max={359} value={d.nadir_logo_rotation} onChange={(e) => rotate(Number(e.target.value))} aria-label={t('settings.nadir.rotation')} />
            <input type="number" min={0} max={359} value={d.nadir_logo_rotation} onChange={(e) => rotate(Number(e.target.value))} aria-label={t('settings.nadir.rotationDeg')} />°
          </label>
        )}
        {d.nadir_mode === 'logo' && (
          <div className="row wrap">
            {info?.logo ? <img className="nadir-logo" src={`/api/projects/${p.id}/nadir/logo?v=${v}`} alt={t('settings.nadir.logo')} /> : <span className="warn-text">{t('settings.nadir.noLogo')}</span>}
            <button className="small" onClick={() => file.current?.click()}>
              {t('settings.nadir.chooseLogo')}
            </button>
            <input ref={file} type="file" accept="image/png" hidden onChange={(e) => upload(e.target.files?.[0])} data-testid="nadir-logo-file" />
            {info?.logo && (
              <button className="small" onClick={() => api.deleteNadirLogo(p.id).then(changed, fail)}>
                {t('common.remove')}
              </button>
            )}
          </div>
        )}
        {!off && !(shown.nadir_mode === 'logo' && !info?.logo) && (drawing ? (
          <MaskCanvas key={applied} pid={p.id} onChange={saveMask}>
            {preview}
          </MaskCanvas>
        ) : (
          preview
        ))}
        {drawing && emptyZone && <p className="warn-text">{t('settings.nadir.emptyZone')}</p>}
        <div className="row wrap">
          <button className="small" onClick={() => save().then(() => (setNote(t('settings.nadir.saved')), onSaved()), fail)}>
            {t('common.save')}
          </button>
          {note && <span className="muted">{note}</span>}
        </div>
        <div className="row wrap">
          <input type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('settings.nadir.profileName')} aria-label={t('settings.nadir.profileName')} />
          <button className="small" disabled={!name.trim()} onClick={() => save().then(() => api.createNadirProfile(p.id, name, d)).then(profileSaved, fail)}>
            {t('settings.nadir.saveProfile')}
          </button>
          {chosen && (
            <button className="small" onClick={() => setConfirm('overwrite')}>
              {t('settings.nadir.overwrite')}
            </button>
          )}
          {chosen && chosen.id !== 'default' && (
            <>
              <button className="small" disabled={!name.trim()} onClick={() => api.renameNadirProfile(chosen.id, name).then(profileSaved, fail)}>
                {t('settings.nadir.rename')}
              </button>
              <button className="small" onClick={() => setConfirm('delete')}>
                {t('settings.nadir.delete')}
              </button>
            </>
          )}
        </div>
      </fieldset>
      {confirm && chosen && (
        <Confirm
          title={t(confirm === 'delete' ? 'settings.nadir.delete' : 'settings.nadir.overwrite')}
          confirmLabel={t(confirm === 'delete' ? 'settings.nadir.delete' : 'settings.nadir.overwrite')}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null)
            if (confirm === 'delete') api.deleteNadirProfile(chosen.id).then(() => (setProfile(''), setV((x) => x + 1)), fail)
            else save().then(() => api.overwriteNadirProfile(chosen.id, p.id, d)).then(profileSaved, fail)
          }}
        >
          <p>{t(confirm === 'delete' ? 'settings.nadir.deleteConfirm' : 'settings.nadir.overwriteConfirm', { name: label(chosen) })}</p>
        </Confirm>
      )}
    </div>
  )
}
