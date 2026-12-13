import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Flame, Plus, Timer, X } from 'lucide-react'
import { Alert } from '../components/Alert'
import { Card } from '../components/Card'
import { PageHead } from '../components/PageHead'
import { addDays, dayKey, fmtLongDate, fmtMonth, fmtShort, fmtShortDate, fmtWeekRange, monthStart, parseDayKey, weekStart } from '../lib/dates'
import { allWeeks, bestStreak, byWeekday, dayMap, daysStudied, goalSecs, longestSession, month, subjectTotals, totalSecs, week } from '../lib/stats'
import { mutate, useApp, useNow } from '../lib/store'
import type { Session, StudyState } from '../lib/types'
import { SessionSheet } from '../sheets/SessionSheet'
import { SubjectSheet } from '../sheets/SubjectSheet'
import { WeekSheet } from '../sheets/WeekSheet'

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const SOURCE_WORDS: Record<string, string> = { notes: 'Notes', flashcards: 'GetFlashed' }
const UNKNOWN_NAME = 'Deleted subject'
const UNKNOWN_COLOR = '#8e8e93'

const pad = (n: number) => String(n).padStart(2, '0')
const days = (n: number) => (n === 1 ? '1 day' : `${n} days`)
const clock = (ms: number) => `${pad(new Date(ms).getHours())}:${pad(new Date(ms).getMinutes())}`

/** A subject by id, a deleted one under its own name; an id the state does not know is "Deleted subject". */
function subjectOf(study: StudyState, id: string): { name: string; color: string } {
  const subject = study.subjects.find((s) => s.id === id)
  return subject ? { name: subject.name, color: subject.color } : { name: UNKNOWN_NAME, color: UNKNOWN_COLOR }
}

/** Where a session came from, in words: by hand, Notes or GetFlashed (with what it says), else Tidal's own timer. */
function sourceWords(s: Session): string {
  if (s.source === 'manual') return 'Added by hand'
  const word = (s.source && SOURCE_WORDS[s.source]) || 'Tidal'
  return s.detail ? `${word} · ${s.detail}` : word
}

function Highlight({ Icon, tone, label, value }: { Icon: typeof Clock; tone: string; label: string; value: string }) {
  return (
    <Card className={`highlight ${tone}`}>
      <span className="highlight-icon" aria-hidden="true">
        <Icon size={18} />
      </span>
      <div>
        <div className="big-number">{value}</div>
        <div className="small-label">{label}</div>
      </div>
    </Card>
  )
}

/**
 * Stats, on the Summary's three-column grid: four highlights; the calendar (two columns) with the chosen day's detail, Subjects
 * for all time and By weekday beside it; and every week back to the first, each opening its week. Everything is worked out from
 * one `now` (see lib/stats.ts), so a running timer moves the numbers and midnight moves "today".
 */
export function Stats() {
  const { study } = useApp()
  const now = useNow()
  // `view` is the first of a month other than this one (null follows this month); `picked` is a day (YYYY-MM-DD) the person chose.
  const [view, setView] = useState<number | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [sheet, setSheet] = useState<{ kind: 'week'; weekStart: number } | { kind: 'session'; day: string } | { kind: 'subject' } | null>(null)
  const [deleting, setDeleting] = useState<Session | null>(null)
  if (!study) return null

  const goal = goalSecs(study)
  const map = dayMap(study, now)
  const hasSubjects = study.subjects.some((s) => !s.deletedAt)

  /* ---- The calendar ---- */
  const thisMonth = monthStart(now)
  const shown = view ?? thisMonth
  const firstDay = [...map.keys()].sort()[0]
  const firstMonth = firstDay ? monthStart(parseDayKey(firstDay)) : thisMonth
  const go = (by: number) => {
    const d = new Date(shown)
    const target = new Date(d.getFullYear(), d.getMonth() + by, 1).getTime()
    if (target < firstMonth || target > thisMonth) return
    setView(target === thisMonth ? null : target)
    setPicked(null)
  }
  const sum = month(study, shown, now)
  const first = new Date(shown)
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const today = dayKey(now)
  // A chosen day only counts while its month is the one shown: when this month rolls over the day goes, and today is chosen again.
  const pickedHere = picked !== null && monthStart(parseDayKey(picked)) === shown ? picked : null
  const selected = pickedHere ?? (view === null ? today : null)

  /* ---- The chosen day ---- */
  const dayStart = selected ? parseDayKey(selected) : 0
  const dayTotal = selected ? (map.get(selected)?.total ?? 0) : 0
  const daySubjects = selected ? subjectTotals(study, dayStart, addDays(dayStart, 1), now) : []
  const daySessions = selected
    ? study.sessions.filter((s) => Number.isFinite(s.duration) && Number.isFinite(s.startTime) && dayKey(s.startTime) === selected).sort((a, b) => a.startTime - b.startTime)
    : []

  /* ---- Subjects and weekdays, all time ---- */
  const everything = subjectTotals(study, -Infinity, Infinity, now)
  const total = totalSecs(study, now)
  const mostOnASubject = Math.max(1, ...everything.map((t) => t.secs))
  const weekdays = byWeekday(study, now)
  const mostOnADay = Math.max(...weekdays)
  const topDay = mostOnADay > 0 ? weekdays.indexOf(mostOnADay) : -1

  const weeks = allWeeks(study, now)
  const close = () => setSheet(null)

  return (
    <>
      <div className="summary-grid stats-grid">
        <PageHead eyebrow="All time" title="Stats" />

        <div className="stats-highlights">
          <Highlight Icon={Clock} tone="blue" label="Total time" value={fmtShort(total)} />
          <Highlight Icon={CalendarDays} tone="green" label="Days studied" value={days(daysStudied(study, now))} />
          <Highlight Icon={Flame} tone="orange" label="Best streak" value={days(bestStreak(study, now))} />
          <Highlight Icon={Timer} tone="indigo" label="Longest session" value={fmtShort(longestSession(study, now))} />
        </div>

        <Card className="stats-calendar span-2">
          <div className="cal-head">
            <h3>{fmtMonth(shown)}</h3>
            {view !== null && (
              <button type="button" className="link-button" onClick={() => { setView(null); setPicked(null) }}>
                Today
              </button>
            )}
            <div className="cal-nav">
              <button type="button" className="round-button" aria-label="Previous month" disabled={shown <= firstMonth} onClick={() => go(-1)}>
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button type="button" className="round-button" aria-label="Next month" disabled={shown >= thisMonth} onClick={() => go(1)}>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="cal-sub">
            {sum.days > 0 ? `${days(sum.days)} studied · ${fmtShort(sum.total)} · avg ${fmtShort(sum.average)} a day` : 'No study logged this month'}
          </div>
          <div className="cal-weekdays" aria-hidden="true">
            {LETTERS.map((letter, i) => (
              <span key={i}>{letter}</span>
            ))}
          </div>
          <div className="cal-grid">
            {Array.from({ length: (first.getDay() + 6) % 7 }, (_, i) => (
              <span key={`blank${i}`} className="cal-blank" />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const ms = new Date(first.getFullYear(), first.getMonth(), i + 1).getTime()
              const key = dayKey(ms)
              const secs = map.get(key)?.total ?? 0
              const future = key > today
              const classes = ['cal-day', goal > 0 && secs >= goal && 'met', secs > 0 && 'studied', key === today && 'today', future && 'future', key === selected && 'selected']
              return (
                <button
                  key={key}
                  type="button"
                  className={classes.filter(Boolean).join(' ')}
                  disabled={future}
                  aria-pressed={key === selected}
                  aria-label={`${fmtLongDate(ms)}: ${secs > 0 ? fmtShort(secs) : 'no study'}`}
                  title={secs > 0 ? fmtShort(secs) : undefined}
                  onClick={() => setPicked(key)}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          <div className="cal-legend">
            <span><i className="cal-key" />None</span>
            <span><i className="cal-key studied" />Studied</span>
            <span><i className="cal-key met" />Goal met</span>
          </div>

          <div className="day-detail">
            {selected === null ? (
              <p className="card-empty">Pick a day to see what you studied.</p>
            ) : (
              <>
                <div className="day-head">
                  <h4>{fmtLongDate(dayStart)}</h4>
                  <span className="day-total">{fmtShort(dayTotal)}</span>
                </div>
                {dayTotal > 0 ? (
                  daySubjects.map((t) => (
                    <div key={t.subjectId} className="day-subject">
                      <span className="dot" style={{ background: t.color }} aria-hidden="true" />
                      <span className="day-subject-name">{t.name}</span>
                      <span className="day-subject-time">{fmtShort(t.secs)}</span>
                    </div>
                  ))
                ) : (
                  <p className="card-empty">Nothing logged this day.</p>
                )}
                {daySessions.length > 0 && (
                  <div className="day-sessions">
                    <h5>{daySessions.length === 1 ? '1 session' : `${daySessions.length} sessions`}</h5>
                    {daySessions.map((s) => {
                      const subject = subjectOf(study, s.subjectId)
                      return (
                        <div key={s.id} className="day-session">
                          <span className="session-time">{clock(s.startTime)}</span>
                          <span className="dot" style={{ background: subject.color }} aria-hidden="true" />
                          <span className="session-text">
                            <span className="session-name">{subject.name}</span>
                            <span className="session-source">{sourceWords(s)}</span>
                          </span>
                          <span className="session-length">{fmtShort(s.duration)}</span>
                          {s.source === 'manual' ? (
                            <button type="button" className="session-delete" aria-label="Delete session" title="Delete session" onClick={() => setDeleting(s)}>
                              <X size={16} aria-hidden="true" />
                            </button>
                          ) : (
                            <span className="session-delete-space" />
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                <button
                  type="button"
                  className="link-button add-session"
                  onClick={() => setSheet(hasSubjects ? { kind: 'session', day: selected } : { kind: 'subject' })}
                >
                  <Plus size={14} aria-hidden="true" /> Add session
                </button>
              </>
            )}
          </div>
        </Card>

        <Card className="stats-subjects">
          <div className="card-title-row">
            <h3>Subjects</h3>
            <span className="card-aside">All time</span>
          </div>
          {everything.length === 0 ? (
            <p className="card-empty">No study time logged yet.</p>
          ) : (
            everything.map((t) => (
              <div key={t.subjectId} className="subject-row">
                <div className="subject-line">
                  <span className="subject-label">
                    <span className="dot" style={{ background: t.color }} aria-hidden="true" />
                    <span className="subject-name">{t.name}</span>
                  </span>
                  <span className="subject-figures">
                    <b className="subject-time">{fmtShort(t.secs)}</b>
                    <span className="subject-share">{Math.round((t.secs / total) * 100)}%</span>
                  </span>
                </div>
                <div className="subject-bar">
                  <div className="subject-fill" style={{ width: `${(t.secs / mostOnASubject) * 100}%`, background: t.color }} />
                </div>
              </div>
            ))
          )}
        </Card>

        <Card className="stats-weekday">
          <div className="card-title-row">
            <h3>By weekday</h3>
            {topDay >= 0 && <span className="card-aside">Most on {DAY_NAMES[topDay]}s</span>}
          </div>
          <div className="weekday-chart">
            {weekdays.map((secs, i) => (
              <div key={i} className="weekday-bar" title={`${DAY_NAMES[i]}: ${fmtShort(secs)}`}>
                <div className="weekday-fill" style={{ height: `${mostOnADay > 0 ? (secs / mostOnADay) * 100 : 0}%` }} />
              </div>
            ))}
          </div>
          <div className="weekday-letters">
            {LETTERS.map((letter, i) => (
              <span key={i} className={i === topDay ? 'top' : undefined}>
                {letter}
              </span>
            ))}
          </div>
        </Card>

        <Card className="stats-weeks">
          <div className="card-title-row">
            <h3>All weeks ({weeks.length})</h3>
          </div>
          <div className="week-rows">
            {weeks.map((ws) => {
              const { days: perDay, total: weekTotal } = week(study, ws, now)
              const goalDays = perDay.filter((secs) => goal > 0 && secs >= goal).length
              return (
                <button key={ws} type="button" className="week-row" onClick={() => setSheet({ kind: 'week', weekStart: ws })}>
                  <span className="week-row-text">
                    <span className="week-row-title">{fmtWeekRange(ws, now)}</span>
                    <span className="week-row-sub">
                      {ws === weekStart(now) ? 'This week · ' : ''}
                      {goalDays} of 7 goals met
                    </span>
                  </span>
                  <span className="week-row-strip" aria-hidden="true">
                    {perDay.map((secs, i) => (
                      <i key={i} className={goal > 0 && secs >= goal ? 'met' : secs > 0 ? 'studied' : undefined} />
                    ))}
                  </span>
                  <span className="week-row-total">{fmtShort(weekTotal)}</span>
                  <ChevronRight size={16} className="week-row-chevron" aria-hidden="true" />
                </button>
              )
            })}
          </div>
          <p className="card-foot">Tap a week to see its day-by-day breakdown.</p>
        </Card>
      </div>

      {sheet?.kind === 'week' && <WeekSheet weekStart={sheet.weekStart} onClose={close} />}
      {sheet?.kind === 'session' && <SessionSheet day={sheet.day} onClose={close} />}
      {sheet?.kind === 'subject' && <SubjectSheet onClose={close} />}
      {deleting && (
        <Alert
          title="Delete this session?"
          message={`${subjectOf(study, deleting.subjectId).name}, ${fmtShort(deleting.duration)} on ${fmtShortDate(deleting.startTime)}. It comes out of your totals.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            // The alert closes at once; the server's reply (the whole state) brings the new numbers.
            void mutate('DELETE', `/sessions/${encodeURIComponent(deleting.id)}`)
            setDeleting(null)
          }}
        />
      )}
    </>
  )
}
