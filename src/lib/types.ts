/**
 * What the server sends and what the page keeps. The shapes follow server/study.mjs (publicState), server/accounts.mjs (toUser),
 * server/stats.mjs (previewSummary) and server/server.mjs (the replies). Times are milliseconds since 1970; a session's
 * `duration` is in seconds.
 */
import type { ConnectAppId } from './connect'

export interface Subject {
  id: string
  name: string
  color: string
  createdAt?: number
  updatedAt?: number
  /** Set (a time) once the subject is deleted; it stays in the list so its sessions keep their name. null while it is kept. */
  deletedAt?: number | null
}

export interface Exam {
  id: string
  kind: 'exam' | 'coursework'
  name: string
  /** When the exam starts or the coursework is due. */
  at: number
  subjectId: string | null
  location: string
  durationMin: number | null
  notes: string
  /** When the coursework was marked done; null (or missing in an old file) when it is not. Only coursework is ever done. */
  doneAt?: number | null
  createdAt?: number
  updatedAt?: number
}

export interface Session {
  id: string
  subjectId: string
  startTime: number
  endTime: number
  /** Seconds studied. */
  duration: number
  /** 'manual' for one added by hand, 'notes', 'flashcards' or 'blank' from those apps, anything else (null, or missing in an old file) from Tidal's own timer. */
  source?: string | null
  detail?: string | null
  /** Seconds. Set once a timed session's times are changed: islands count at most this much of it. Never set on one added by hand. */
  originalDuration?: number
  /** Seconds. Set when a timer stops: how much of it counts towards the islands (its checked point plus the check interval, at most its length). Missing on older and hand-added ones. */
  countedMax?: number
}

/**
 * The all-time numbers behind each island's living feature (server/journey.mjs). Subject hours are sizes only, with no names, so
 * the front page can show them.
 */
export interface FeatureFigures {
  totalHours: number
  /** The longest run of days in a row at or over today's goal. */
  bestStreak: number
  goalDays: number
  /** Weeks with a session, this week counted even when it has none. */
  weeksActive: number
  /** Hours per subject that has any, most first. */
  subjectHours: number[]
  longestSessionMins: number
  sessions: number
  months20h: number
  examsPassed: number
}

/**
 * Where an account is on the ten islands (server/journey.mjs, journeyOf), sent inside GET /api/state and beside the preview
 * in GET /api/preview. Seconds are progress seconds; `island` is 0 (Sandbar) to 9 (the Grand Isle).
 */
export interface Journey {
  /** When the journey started (the first goal history entry), in ms. */
  start: number
  /** The day (YYYY-MM-DD, server time zone) it was worked out on, which boostsToday is for. */
  day: string
  /** Counted study, not including a timer that is running. */
  countedSecs: number
  boostSecs: number
  island: number
  upgrades: number
  /** How many upgrades the island has, or null for the Grand Isle. */
  upgradesTotal: number | null
  /** Progress still needed for the next upgrade. */
  nextInSecs: number | null
  /** Each finished island, oldest first: when (ms) it was finished and the counted study done while it was the one being built. */
  finished: { island: number; at: number; studySecs: number }[]
  boostsToday: { daily: boolean; weekly: boolean }
  features: FeatureFigures
  /** When the account last saw its journey (ms), or null. */
  seenAt: number | null
}

export interface Settings {
  dailyGoalMins: number
  appearance: 'light' | 'dark' | 'auto'
  autoPauseMins: number
  promptEnabled: boolean
  promptAfterMins: number
  /** How many hours of a running timer count towards the islands past its last sign of study, and so how often Tidal asks whether you are still studying: 1, 2, 3 or 4. */
  longSessionHours: number
}

export interface Timer {
  active: boolean
  paused: boolean
  subjectId: string | null
  /** When it started (ms), the start time the session it becomes will have; null when no timer is running. */
  startedAt: number | null
  /** How long it had run when the server sent it. */
  elapsedMs: number
  source: string | null
  detail: string | null
  /** Paused because nobody was active in any app. */
  idle: boolean
  /** How much of the running timer has been confirmed (ms of its time): by activity in Tidal, Notes or GetFlashed (or in a Blank sitting on that subject), or an answer to "Still studying?". 0 when no timer runs. */
  checkedMs: number
  /** How far past the checked point the timer's time still counts towards the islands (ms), which is the Check long sessions setting. */
  checkEveryMs: number
}

/** The reply of GET /state, and of every change to the study data. */
export interface StudyState {
  rev: number
  /** Every subject, including deleted ones (they have deletedAt). */
  subjects: Subject[]
  /** Only the entries that have not been deleted. */
  exams: Exam[]
  sessions: Session[]
  timer: Timer
  settings: Settings
  journey: Journey
  /**
   * Added by the page, not the server: when (Date.now()) this reply arrived. The running timer's elapsed time counts on from
   * here (see liveSecs in stats.ts). Without it the elapsed time is taken as of "now".
   */
  receivedAt?: number
}

/** What GET /state?rev= answers when nothing has changed since that rev. */
export interface UnchangedState {
  rev: number
  unchanged: true
}

export type StateReply = StudyState | UnchangedState

export interface User {
  id: string
  username: string
  displayName: string
  email: string | null
  role: 'admin' | 'user'
  status: 'pending' | 'approved' | 'declined'
  createdAt: number
  approvedAt: number | null
  lastSeenAt: number | null
  hasPassword: boolean
  hasGoogle: boolean
  /** Whether an AI key is saved that Tidal can use. */
  aiKey: boolean
}

/** GET /api/me (also what PATCH /api/me answers). Sign-in and sign-up answer { status, user }. */
/** Another study app that signs in through Tidal, with its address, for the links in the header. */
export interface AppLinkInfo {
  id: 'notes' | 'flashcards' | 'blank'
  name: string
  url: string
}

export interface MeReply {
  user: User
  /** The other study apps that have an address (missing from an older server). */
  apps?: AppLinkInfo[]
}

/** The numbers on the public front page. `week.start` is the Monday as YYYY-MM-DD in the server's time zone. */
export interface Preview {
  totalSecs: number
  todaySecs: number
  goalSecs: number
  week: { start: string; days: number[]; goalDays: number }
  streakDays: number
  weeksActive: number
  /**
   * Added by the page, not in the server's `preview` object: GET /api/preview sends the journey beside it, and the page puts it
   * here when it loads the preview (see usePreview), so everything it draws from the preview reaches it in one value.
   */
  journey: Journey
}

/** GET /api/preview. The journey is a sibling of `preview`, not inside it. */
export interface PreviewReply {
  preview: Omit<Preview, 'journey'>
  journey: Journey
  generatedAt: number
}

export type AdminAccount = Omit<User, 'aiKey'> & { totalSecs: number; apps: ConnectAppId[] }

/** GET /api/admin/accounts. */
export interface AdminAccountsReply {
  accounts: AdminAccount[]
  accountLimit: number
}

/** What a session stopped with End earned, for the pop-up after it: the island it ended on, from and to which upgrade, its time and subject. */
export interface SessionMoment {
  userId: string
  island: number
  from: number
  to: number
  /** Seconds studied in the sessions it covers; 0 when they are not known (then no time line). */
  secs: number
  /** Seconds of it that counted towards the islands (the journey's counted study grew by this); missing when all of it did. */
  counted?: number
  /** Their subject, or null when they were on more than one. */
  subjectId: string | null
}
