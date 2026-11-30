import { PanoData, Viewer } from '@photo-sphere-viewer/core'
import '@photo-sphere-viewer/core/index.css'
import { useEffect, useRef, useState } from 'react'
import PhotoViewer from './PhotoViewer'
import { t, useLang } from './i18n'

interface Props {
  thumbUrl: string
  imageUrl: string
  alt: string
  height?: number
  // Orientation of the photo (helmet camera, camera mounted backwards): the value written to
  // XMP-GPano:PoseHeadingDegrees, i.e. Panoramax's yaw. Shown exactly like the Panoramax viewer does:
  // sphereCorrection pan = yaw, so the view's front shows the image at +yaw degrees from its centre.
  yaw?: number | null
  pitch?: number | null // published picture: pers:pitch / pers:roll (display only)
  roll?: number | null
  onFixYaw?: (yaw: number) => void // "the direction of travel is where I am looking now"
  onResetYaw?: () => void
  // view direction relative to the front (degrees, right > 0): lets the map arrow turn with the view
  onView?: (yawDeg: number) => void
  flat?: boolean // flat (non 360°) picture: plain image viewer, no sphere, no toggle
}

const norm180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

// Labels of the viewer's own buttons (Photo Sphere Viewer); a function: the language can change
const psvLang = () => ({
  zoom: t('v360.zoom'),
  zoomIn: t('v360.zoomIn'),
  zoomOut: t('v360.zoomOut'),
  moveUp: t('v360.up'),
  moveDown: t('v360.down'),
  moveLeft: t('v360.left'),
  moveRight: t('v360.right'),
  fullscreen: t('v360.fullscreen'),
  loadError: t('v360.loadError'),
})

const MODE_KEY = 'pss-viewer-mode'

function savedMode(): '360' | 'flat' {
  try {
    return localStorage.getItem(MODE_KEY) === 'flat' ? 'flat' : '360'
  } catch {
    return '360'
  }
}

// 360° viewer (equirectangular). The thumbnail is shown first, then the full-resolution photo. The view
// direction is kept from one photo to the next, so stepping through a ride keeps looking the same way.
// Keyboard handling stays with the application (arrows = previous / next photo).
function Sphere({ thumbUrl, imageUrl, height, yaw, pitch, roll, onFixYaw, onResetYaw, onView }: Props) {
  const lang = useLang()
  const onViewRef = useRef(onView)
  onViewRef.current = onView
  const el = useRef<HTMLDivElement>(null)
  const viewer = useRef<Viewer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pose = yaw ?? 0

  useEffect(() => {
    const v = new Viewer({
      container: el.current as HTMLDivElement,
      panorama: thumbUrl,
      defaultYaw: 0,
      defaultZoomLvl: 0,
      keyboard: false,
      mousewheelCtrlKey: false,
      navbar: ['zoom', 'move', 'fullscreen'],
      loadingTxt: '',
      lang: psvLang(),
    })
    viewer.current = v
    ;(window as unknown as { __pssViewer?: Viewer }).__pssViewer = v // inspection in end-to-end tests
    let frame = 0
    v.addEventListener('position-updated', ({ position }) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => onViewRef.current?.(norm180((position.yaw * 180) / Math.PI)))
    })
    return () => {
      cancelAnimationFrame(frame)
      onViewRef.current?.(0)
      v.destroy()
      viewer.current = null
    }
    // the viewer is created once; photos are changed with setPanorama below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    viewer.current?.setOptions({ lang: psvLang() })
  }, [lang])

  useEffect(() => {
    const v = viewer.current
    if (!v) return
    let cancelled = false
    setError(null)
    // Like the Panoramax viewer: the XMP pose of the file is ignored, the orientation is a sphere correction
    const keep = () => ({
      position: v.getPosition(),
      zoom: v.getZoomLevel(),
      transition: false as const,
      showLoader: false,
      // pitch / roll of a published picture: corrected like the Panoramax viewer (tilt = -pitch)
      sphereCorrection: { pan: (pose * Math.PI) / 180, tilt: (-(pitch ?? 0) * Math.PI) / 180, roll: ((roll ?? 0) * Math.PI) / 180 },
      panoData: (image: HTMLImageElement, xmp?: PanoData): PanoData => ({
        ...xmp,
        isEquirectangular: true,
        fullWidth: xmp?.fullWidth ?? image.naturalWidth,
        fullHeight: xmp?.fullHeight ?? image.naturalHeight,
        croppedX: xmp?.croppedX ?? 0,
        croppedY: xmp?.croppedY ?? 0,
        poseHeading: 0,
        posePitch: 0,
        poseRoll: 0,
      }),
    })
    v.setPanorama(thumbUrl, keep())
      .catch(() => undefined)
      .then(() => (cancelled ? undefined : v.setPanorama(imageUrl, keep())))
      .catch((e) => {
        if (!cancelled && e?.type !== 'abort' && !String(e).includes('abort')) setError(t('v360.unreadable'))
      })
    return () => {
      cancelled = true
    }
    // a new yaw for the same photo reloads it (cached) with the new correction
  }, [thumbUrl, imageUrl, pose, pitch, roll])

  const fix = async () => {
    const v = viewer.current
    if (!v || !onFixYaw) return
    // stop the inertia of a mouse drag first, so the direction read is the one on screen
    await v.stopAnimation()
    // The view is in the corrected frame (front = image at +pose): the direction of travel is where we look now, i.e. at
    // pose + look from the image centre, which becomes the new orientation
    const look = norm180((v.getPosition().yaw * 180) / Math.PI)
    onFixYaw(Math.round(norm180(pose + look) * 10) / 10)
    v.rotate({ yaw: 0, pitch: v.getPosition().pitch })
  }

  return (
    <div className="viewer360" style={{ height }}>
      <div ref={el} className="viewer360-canvas" />
      {error && <div className="viewer360-error">{error}</div>}
      <button
        className="small viewer360-reset"
        onClick={() => viewer.current?.animate({ yaw: 0, pitch: 0, zoom: 0, speed: '3rpm' })}
        title={t('v360.recenterTitle')}
      >
        {t('v360.recenter')}
      </button>
      {onFixYaw && (
        <div className="viewer360-fix">
          <button className="small primary" onClick={(e) => {
              e.currentTarget.blur() // keyboard shortcuts (Space, arrows) must not re-trigger it on another photo
              fix()
            }}
            title={t('v360.fixTitle')}>
            🧭 {t('v360.fix')}
          </button>
          {yaw != null && yaw !== 0 && onResetYaw && (
            <button className="small" onClick={onResetYaw} title={t('v360.resetTitle')}>
              ↻ {yaw > 0 ? '+' : ''}
              {yaw}° ✕
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default function Viewer360(props: Props) {
  useLang()
  const [mode, setMode] = useState<'360' | 'flat'>(savedMode)
  const toggle = () => {
    const m = mode === '360' ? 'flat' : '360'
    setMode(m)
    try {
      localStorage.setItem(MODE_KEY, m)
    } catch {
      /* ignore */
    }
  }
  const flat = props.flat || mode === 'flat'
  return (
    <div className="viewer-wrap">
      {flat ? <PhotoViewer {...props} /> : <Sphere {...props} />}
      <div className="viewer-tools">
        {!props.flat && (
          <button className="small" onClick={toggle} title={t('v360.toggleTitle')}>
            {mode === '360' ? t('v360.flat') : t('v360.view360')}
          </button>
        )}
        <a className="button-link small" href={`${props.imageUrl}?hd=1`} target="_blank" rel="noreferrer" title={t('v360.originalTitle')}>
          {t('v360.original')}
        </a>
      </div>
    </div>
  )
}
