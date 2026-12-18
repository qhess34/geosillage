import { api, Project } from './api'
import { fmtDistance, fmtDuration, fmtShift, fmtTime } from './format'
import { t, useLang } from './i18n'
import type { Key } from './i18n/fr'

// Bilan information that can be hidden (and found again): key built from its data, so new data shows it again
export interface SummaryIgnore {
  keys: string[]
  count: number // alerts of the steps ignored
  show: boolean
  onShow: (v: boolean) => void
  set: (keys: string[], ignore: boolean) => void
}
export const readKey = (g: { code: string; detail: string; count: number; photos: { id: number }[] }) => `read:${g.code}:${g.detail}:${g.photos[0]?.id}-${g.count}`
export const intervalKey = (s: { median_interval_s: number | null }) => `interval:${s.median_interval_s}`

// Orange rows are links to the matching list (points to check of a step, excluded photos) when there is one
export interface SummaryLinks {
  gps: (() => void) | null
  dups: (() => void) | null
  excluded: (() => void) | null
}

function ReadIssues({ p, onPhoto, ign }: { p: Project; onPhoto?: (id: number) => void; ign?: SummaryIgnore }) {
  const all = p.summary.read_issues ?? []
  const list = all.filter((g) => !ign || ign.show || !ign.keys.includes(readKey(g)))
  if (!list.length) return null
  return (
    <div className="read-issues" data-testid="read-issues">
      <h3>{t('ri.title')}</h3>
      {list.map((g) => (
        <details key={g.code + g.detail} className="warn-text" style={ign?.keys.includes(readKey(g)) ? { opacity: 0.55 } : undefined}>
          <summary>{t(`ri.${g.code}${g.code === 'no_gps' ? '.' + g.detail : ''}` as Key, { n: g.count, d: g.detail })}</summary>
          <ul className="small-text">
            {g.photos.map((ph) => (
              <li key={ph.id}>
                <button className="link small-text" onClick={() => onPhoto?.(ph.id)} title={t('ri.photos')}>
                  {ph.idx + 1} · {ph.filename}
                </button>
              </li>
            ))}
            {g.count > g.photos.length && <li className="muted">{t('ri.more', { n: g.count - g.photos.length })}</li>}
          </ul>
          {ign && (
            <button className="small" onClick={() => ign.set([readKey(g)], !ign.keys.includes(readKey(g)))}>
              {t(ign.keys.includes(readKey(g)) ? 'sum.unhide' : 'sum.hide')}
            </button>
          )}
        </details>
      ))}
    </div>
  )
}

function Summary({ p, onSettings, links, ign }: { p: Project; onSettings?: () => void; links?: SummaryLinks; ign?: SummaryIgnore }) {
  useLang()
  const s = p.summary
  const ivKey = intervalKey(s)
  const ivHidden = !!ign?.keys.includes(ivKey)
  const hiddenInfo = (s.read_issues ?? []).filter((g) => ign?.keys.includes(readKey(g))).length + (s.interval_warning && ivHidden ? 1 : 0)
  const ignN = (ign?.count ?? 0) + hiddenInfo
  const ivWarn = s.interval_warning && (!ivHidden || !!ign?.show)
  const row = (label: string, value: React.ReactNode, warn = false, go?: (() => void) | null, goTitle = t('sum.goList')) => (
    <tr className={warn ? 'warn' : ''}>
      <th>{label}</th>
      <td>
        {warn && go ? (
          <button className="link-btn" onClick={go} title={goTitle}>
            {value} ›
          </button>
        ) : (
          value
        )}
      </td>
    </tr>
  )
  return (
    <table className="summary">
      <tbody>
        {row(t('sum.photos'), s.total)}
        {row(t('sum.geolocated'), s.geolocated)}
        {row(t('sum.noGps'), s.no_gps, s.no_gps > 0, links?.gps)}
        {row(t('sum.noDate'), s.no_date, s.no_date > 0)}
        {row(t('sum.duplicates'), s.duplicates, s.duplicates > 0, links?.dups)}
        {row(t('sum.gpsAnomalies'), t('sum.gpsAnomaliesVal', { n: s.gps_anomalies, jumps: s.gps_jumps }), s.gps_anomalies > 0, links?.gps)}
        {row(t('sum.interruptions'), s.interruptions, s.interruptions > 0)}
        {row(t('sum.unreadable'), s.unreadable, s.unreadable > 0)}
        {row(t('sum.excluded'), s.excluded, s.excluded > 0, links?.excluded, t('sum.showExcluded'))}
        {s.missing_files > 0 && row(t('sum.missing'), s.missing_files, true)}
        {row(t('sum.media'), p.media === 'flat' ? t('sum.mediaFlat') : p.media === '360' ? t('sum.media360') : '—')}
        {s.median_interval_s != null &&
          row(
            t('sum.interval'),
            <>
              {s.median_interval_s.toLocaleString(undefined, { maximumFractionDigits: 1 })} s
              {ivWarn && (
                <div className="small-text">
                  {t('sum.intervalWarn', { gap: p.settings.gap_seconds })}{' '}
                  {onSettings && (
                    <button className="small" onClick={onSettings}>
                      ⚙ {t('sum.openSettings')}
                    </button>
                  )}{' '}
                  {ign && (
                    <button className="small" onClick={() => ign.set([ivKey], ivHidden)}>
                      {t(ivHidden ? 'sum.unhide' : 'sum.hide')}
                    </button>
                  )}
                </div>
              )}
            </>,
            ivWarn && !ivHidden,
          )}
        {ign && ignN > 0 &&
          row(
            t('sum.ignored'),
            <>
              {t('sum.ignoredVal', { n: ignN })}{' '}
              <label className="small-text">
                <input type="checkbox" checked={ign.show} onChange={(e) => ign.onShow(e.target.checked)} /> {t('sum.showIgnored')}
              </label>
            </>,
          )}
        {s.clock.state !== 'none' &&
          row(
            t('sum.clock'),
            <>
              {s.clock.state === 'ok' && t('sum.clockOk')}
              {s.clock.state === 'shifted' && t('sum.clockShifted', { shift: fmtShift(s.clock.shift_s ?? 0), tz: s.clock.tz ?? '', spread: s.clock.spread_s ?? 0 })}
              {s.clock.state === 'variable' && t('sum.clockVariable')}
              {s.clock.stuck > 0 && <div className="small-text">{t('sum.clockStuck', { n: s.clock.stuck })}</div>}
            </>,
            s.clock.state === 'shifted' || s.clock.state === 'variable' || s.clock.stuck > 0,
          )}
        {row(t('sum.start'), fmtTime(s.start))}
        {row(t('sum.end'), fmtTime(s.end))}
        {row(t('sum.duration'), fmtDuration(s.duration_s))}
        {row(t('sum.distance'), `≈ ${fmtDistance(s.distance_m)}`)}
        {row(t('sum.thumbs'), `${s.thumbs_done} / ${s.total}${s.thumbs_failed ? t('sum.thumbsFailed', { n: s.thumbs_failed }) : ''}`)}
        {row(t('sum.headings'), t('sum.headingsVal', { c: p.headings.computed, m: p.headings.manual, u: p.headings.uncertain }), p.headings.uncertain > 0, links?.gps)}
        {s.cameras.length > 0 && row(t('sum.cameras'), s.cameras.map((c) => `${c.make ?? '?'} ${c.model ?? ''} (${c.count})`).join(', '))}
      </tbody>
    </table>
  )
}

// Bilan tab: figures of the ride, maintenance buttons, source folders (ride settings: RideSettings, Photo tab)
export default function SummaryTab({
  projectId,
  project,
  isPnx,
  onRefresh,
  onSettings,
  links,
  onPhoto,
  ignore,
}: {
  ignore?: SummaryIgnore
  onPhoto?: (id: number) => void
  links?: SummaryLinks
  onSettings?: () => void
  projectId: string
  project: Project
  isPnx: boolean
  onRefresh: () => void
}) {
  useLang()
  return (
    <>
      {isPnx && <p className="muted small-text">{t('sum.pnxHidden')}</p>}
      <Summary p={project} onSettings={onSettings} links={links} ign={ignore} />
      <ReadIssues p={project} onPhoto={onPhoto} ign={ignore} />
      <div className="row wrap">
        {!isPnx && (
          <button className="small" onClick={() => api.checkFiles(projectId).then(onRefresh)} title={t('sum.checkFiles')}>
            {t('sum.checkFilesBtn')}
          </button>
        )}
        {project.summary.thumbs_failed > 0 && (
          <button className="small" onClick={() => api.retryThumbs(projectId).then(onRefresh)}>
            {t('sum.retryThumbs')}
          </button>
        )}
      </div>
      {project.source_dirs.length > 0 && (
        <>
          <h3>{t('sum.sources')}</h3>
          <ul className="sources">
            {project.source_dirs.map((d) => (
              <li key={d} className="mono small-text break">
                {d}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
