import { Project, UndoState } from './api'
import BulkAngle from './BulkAngle'
import HeadingSource from './HeadingSource'
import { capHelp, orientationHelp } from './CapOrientation'
import { t, useLang } from './i18n'

// Settings of the whole ride (heading source, heading shift, camera mount), shown at the top of
// « Sens de déplacement et orientation » (Photo tab). Series of photos: context menu or range tools.
export default function RideSettings({
  project,
  seq,
  range,
  onDone,
  onError,
}: {
  project: Project
  seq: { id: number; name: string; count: number } | null // sequence of the displayed photo
  range: [number, number] | null
  onDone: (u?: UndoState) => void
  onError: (m: string) => void
}) {
  useLang()
  const flat = project.media === 'flat'
  return (
    <div className="small-text ride-settings">
      <p className="muted section-help">{t('sum.rideHelp')}</p>
      <HeadingSource p={project} onDone={onDone} onError={onError} />
      <BulkAngle
        projectId={project.id}
        kind="heading"
        label={t('sum.headingShift')}
        help={`${capHelp()} ${t('sum.headingShiftHelp')}`}
        seq={seq}
        range={range}
        nAll={project.summary.total}
        onDone={onDone}
        onError={onError}
      />
      <BulkAngle
        projectId={project.id}
        kind="yaw"
        label={flat ? t('ride.mountFlat') : t('ride.mount')}
        help={`${orientationHelp()} ${t(flat ? 'sum.yawHelpFlat' : 'sum.yawHelp')}`}
        seq={seq}
        range={range}
        nAll={project.summary.total}
        onDone={onDone}
        onError={onError}
      />
    </div>
  )
}
