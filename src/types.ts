/**
 * GlanceBrief data model.
 *
 * A BriefData is everything the morning / pre-meeting brief is built from.
 * In Demo Mode it comes from `demo-data.ts`; in a production build the same
 * shape would be filled by calendar / mail / weather providers behind the
 * phone-side WebView (the glasses only ever see rendered BriefCards).
 */

export interface ScheduleItem {
  /** "09:30" 24h local time. */
  time: string
  title: string
  location?: string
  /** Prep note shown on the "Next up" card. */
  note?: string
}

export interface Highlight {
  /** Where the unread item lives, e.g. "Slack", "Gmail", "GitHub". */
  source: string
  text: string
  urgent?: boolean
}

export interface WeatherInfo {
  summary: string
  highC: number
  lowC: number
  rainChancePct: number
  advice: string
}

export interface TodoItem {
  text: string
  done: boolean
}

export interface BriefData {
  greeting: string
  weather: WeatherInfo
  schedule: ScheduleItem[]
  highlights: Highlight[]
  todos: TodoItem[]
}

/** One glanceable unit in the glasses card stream. */
export interface BriefCard {
  id: string
  /** Short label shown in the glasses list container (keep it short). */
  title: string
  /** Plain-text body; paginated for the 576x288 canvas before display. */
  body: string
}
