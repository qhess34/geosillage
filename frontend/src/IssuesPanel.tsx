import { t, useLang } from './i18n'
import { Issue, issueDetail, IssueStep, issueText, isIgnorable, sameIssue, STEP_KINDS } from './issues'

const stepTitle = (s: IssueStep) => t(`step.${s}`)

// What is left to fix for a step, at the top of its tab, grouped by kind with the cause and the fix. A click on an
// item goes to its photo: map centred on it, card explaining it above this list (same tab).
export default function IssuesPanel({
  step,
  issues,
  current,
  duplicates,
  onPick,
  ignored,
  showIgnored,
  onShowIgnored,
  onIgnore,
  onIgnoreAll,
  onInterpolateAll,
}: {
  step: IssueStep
  issues: Issue[]
  current: Issue | null // the item being corrected (highlighted)
  duplicates: number // identical files set aside on import (nothing to do)
  onPick: (i: Issue) => void
  ignored: Issue[] // ignored by the user (listed only when asked, greyed)
  showIgnored: boolean
  onShowIgnored: (v: boolean) => void
  onIgnore: (i: Issue, wasIgnored: boolean) => void
  onIgnoreAll: (k: Issue['kind']) => void
  onInterpolateAll?: () => void
}) {
  useLang()
  const shown = showIgnored ? [...issues, ...ignored] : issues
  const kinds = STEP_KINDS[step].filter((k) => shown.some((i) => i.kind === k))
  const where = (i: Issue) => (i.end > i.start ? t('issues.panel.photos', { a: i.start + 1, b: i.end + 1 }) : t('issues.panel.photo', { a: i.start + 1 }))
  return (
    <section className="issues-list small-text" role="region" aria-label={t('issues.panel.label', { step: stepTitle(step) })}>
      <h3>{t('issues.panel.title', { n: issues.length })}</h3>
      {step === 'dups' && duplicates > 0 && (
        <p className="muted">
          {t('issues.panel.dups', { n: duplicates })}
        </p>
      )}
      {issues.length === 0 && <p className="muted">{t('issues.panel.none')}</p>}
      {ignored.length > 0 && (
        <label className="row small-text">
          <input type="checkbox" checked={showIgnored} onChange={(e) => onShowIgnored(e.target.checked)} /> {t('issues.showIgnored', { n: ignored.length })}
        </label>
      )}
      {kinds.map((k) => {
        const list = shown.filter((i) => i.kind === k).sort((a, b) => a.start - b.start)
        const active = list.filter((i) => !i.ignored).length
        return (
          <section key={k} className="issues-group">
            <h4>
              {issueText(k).title} ({active})
            </h4>
            <p className="muted">
              <strong>{t('issues.cause')}</strong> {issueText(k).cause} <strong>{t('issues.fix')}</strong> {issueText(k).fix}
            </p>
            {!isIgnorable(k) && <p className="muted">{t(`issues.notIgnorable.${k as 'missing' | 'unclassified'}`)}</p>}
            {isIgnorable(k) && active > 1 && (
              <button className="small" onClick={() => onIgnoreAll(k)} title={t('issues.ignoreAllTitle')}>
                {t('issues.ignoreAll', { n: active })}
              </button>
            )}
            {k === 'missing' && onInterpolateAll && (
              <button className="small" onClick={onInterpolateAll} title={t('issues.interpAllTitle')}>
                {t('issues.interpAll')}
              </button>
            )}
            <ul>
              {list.map((i) => {
                const on = current != null && sameIssue(current, i)
                return (
                  <li key={`${i.kind}-${i.start}`} className={`row${i.ignored ? ' ignored' : ''}`} style={i.ignored ? { opacity: 0.55 } : undefined}>
                    <button className={`issue-item${on ? ' current' : ''}`} onClick={() => onPick(i)} title={t('issues.goto')}>
                      <span>{where(i)}</span>
                      <span className="muted">{issueDetail(i)}</span>
                    </button>
                    {isIgnorable(i.kind) && (
                      <button className="small" onClick={() => onIgnore(i, !!i.ignored)} title={t(i.ignored ? 'issues.unignoreTitle' : 'issues.ignoreTitle')}>
                        {t(i.ignored ? 'issues.unignore' : 'issues.ignore')}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </section>
  )
}
