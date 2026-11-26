import type { BriefData } from './types'
import type { GlassesSnapshot } from './glasses'

/**
 * Phone-side companion UI (this is what renders in the Even App WebView —
 * and in a plain browser / the simulator host window during development).
 *
 * Sections:
 *  - status bar: bridge environment, device, provider mode
 *  - glasses preview: live mirror of the 576x288 glasses canvas
 *  - brief editor: edit the brief, push it to the glasses
 *  - ask panel: voice Q&A controls + typed-question fallback + event log
 */

export interface UiCallbacks {
  onBriefEdited(data: BriefData): void
  onSendToGlasses(): void
  onResetDemo(): void
  onAskVoice(): void
  onAskText(question: string): void
}

const $ = <T extends HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector(sel)
  if (!el) throw new Error(`UI element missing: ${sel}`)
  return el as T
}

/* -------- editor (de)serialization -------- */

function scheduleToText(data: BriefData): string {
  return data.schedule
    .map(s => [s.time, s.title, s.location ?? '', s.note ?? ''].join(' | ').trimEnd())
    .join('\n')
}

function highlightsToText(data: BriefData): string {
  return data.highlights
    .map(h => `${h.source} | ${h.text}${h.urgent ? ' | urgent' : ''}`)
    .join('\n')
}

function todosToText(data: BriefData): string {
  return data.todos.map(t => `${t.done ? '[x]' : '[ ]'} ${t.text}`).join('\n')
}

export class CompanionUi {
  private readonly greetingInput: HTMLInputElement
  private readonly weatherSummaryInput: HTMLInputElement
  private readonly weatherAdviceInput: HTMLInputElement
  private readonly weatherHighInput: HTMLInputElement
  private readonly weatherLowInput: HTMLInputElement
  private readonly weatherRainInput: HTMLInputElement
  private readonly scheduleInput: HTMLTextAreaElement
  private readonly highlightsInput: HTMLTextAreaElement
  private readonly todosInput: HTMLTextAreaElement
  private readonly questionInput: HTMLInputElement
  private readonly statusChip: HTMLElement
  private readonly deviceLine: HTMLElement
  private readonly providerLine: HTMLElement
  private readonly previewHeader: HTMLElement
  private readonly previewList: HTMLElement
  private readonly previewBody: HTMLElement
  private readonly voiceStatus: HTMLElement
  private readonly voiceMeter: HTMLElement
  private readonly answerBox: HTMLElement
  private readonly logBox: HTMLElement

  private readonly cb: UiCallbacks

  constructor(root: HTMLElement, initial: BriefData, cb: UiCallbacks) {
    this.cb = cb
    root.innerHTML = `
      <header class="topbar">
        <div>
          <h1>GlanceBrief</h1>
          <p class="tagline">Your day, at a glance — on Even G2 glasses.</p>
        </div>
        <span id="status-chip" class="chip">Starting…</span>
      </header>
      <p id="device-line" class="muted"></p>
      <p id="provider-line" class="muted"></p>

      <section class="panel">
        <h2>Glasses preview</h2>
        <div class="glasses-frame">
          <div class="glasses-header" id="preview-header">—</div>
          <div class="glasses-main">
            <div class="glasses-list" id="preview-list"></div>
            <pre class="glasses-body" id="preview-body"></pre>
          </div>
        </div>
        <p class="muted small">On the glasses: select a card in the list, tap to page,
        long-press to ask a question, double-tap to exit.</p>
      </section>

      <section class="panel">
        <h2>Ask GlanceBrief</h2>
        <div class="row">
          <button id="ask-voice" type="button">Ask by voice (demo)</button>
          <span id="voice-status" class="muted">Mic idle</span>
        </div>
        <div class="meter"><div id="voice-meter"></div></div>
        <div class="row">
          <input id="question" type="text" placeholder="…or type a question, e.g. Do I need an umbrella today?" />
          <button id="ask-text" type="button">Ask</button>
        </div>
        <pre id="answer" class="answer" hidden></pre>
      </section>

      <section class="panel">
        <h2>Today's brief</h2>
        <label>Greeting <input id="f-greeting" type="text" /></label>
        <label>Weather summary <input id="f-w-summary" type="text" /></label>
        <div class="row three">
          <label>High °C <input id="f-w-high" type="number" /></label>
          <label>Low °C <input id="f-w-low" type="number" /></label>
          <label>Rain % <input id="f-w-rain" type="number" /></label>
        </div>
        <label>Weather advice <input id="f-w-advice" type="text" /></label>
        <label>Schedule — one per line: <code>09:30 | Title | Location | Prep note</code>
          <textarea id="f-schedule" rows="6"></textarea></label>
        <label>Unread highlights — one per line: <code>Source | text | urgent</code>
          <textarea id="f-highlights" rows="5"></textarea></label>
        <label>To-dos — one per line, prefix done items with <code>[x]</code>
          <textarea id="f-todos" rows="5"></textarea></label>
        <div class="row">
          <button id="send" type="button">Send to glasses</button>
          <button id="reset" type="button" class="secondary">Reset demo data</button>
        </div>
      </section>

      <section class="panel">
        <h2>Event log</h2>
        <pre id="log" class="log"></pre>
      </section>
    `

    this.statusChip = $(root, '#status-chip')
    this.deviceLine = $(root, '#device-line')
    this.providerLine = $(root, '#provider-line')
    this.previewHeader = $(root, '#preview-header')
    this.previewList = $(root, '#preview-list')
    this.previewBody = $(root, '#preview-body')
    this.voiceStatus = $(root, '#voice-status')
    this.voiceMeter = $(root, '#voice-meter')
    this.answerBox = $(root, '#answer')
    this.logBox = $(root, '#log')
    this.questionInput = $(root, '#question')

    this.greetingInput = $(root, '#f-greeting')
    this.weatherSummaryInput = $(root, '#f-w-summary')
    this.weatherAdviceInput = $(root, '#f-w-advice')
    this.weatherHighInput = $(root, '#f-w-high')
    this.weatherLowInput = $(root, '#f-w-low')
    this.weatherRainInput = $(root, '#f-w-rain')
    this.scheduleInput = $(root, '#f-schedule')
    this.highlightsInput = $(root, '#f-highlights')
    this.todosInput = $(root, '#f-todos')

    this.fillEditor(initial)

    $(root, '#send').addEventListener('click', () => {
      this.cb.onBriefEdited(this.readEditor())
      this.cb.onSendToGlasses()
    })
    $(root, '#reset').addEventListener('click', () => this.cb.onResetDemo())
    $(root, '#ask-voice').addEventListener('click', () => this.cb.onAskVoice())
    $(root, '#ask-text').addEventListener('click', () => {
      const q = this.questionInput.value.trim()
      if (q) this.cb.onAskText(q)
    })
    this.questionInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const q = this.questionInput.value.trim()
        if (q) this.cb.onAskText(q)
      }
    })
  }

  fillEditor(data: BriefData): void {
    this.greetingInput.value = data.greeting
    this.weatherSummaryInput.value = data.weather.summary
    this.weatherAdviceInput.value = data.weather.advice
    this.weatherHighInput.value = String(data.weather.highC)
    this.weatherLowInput.value = String(data.weather.lowC)
    this.weatherRainInput.value = String(data.weather.rainChancePct)
    this.scheduleInput.value = scheduleToText(data)
    this.highlightsInput.value = highlightsToText(data)
    this.todosInput.value = todosToText(data)
  }

  readEditor(): BriefData {
    const num = (el: HTMLInputElement, fallback: number) => {
      const v = Number.parseInt(el.value, 10)
      return Number.isFinite(v) ? v : fallback
    }
    return {
      greeting: this.greetingInput.value.trim() || 'Good morning',
      weather: {
        summary: this.weatherSummaryInput.value.trim(),
        advice: this.weatherAdviceInput.value.trim(),
        highC: num(this.weatherHighInput, 0),
        lowC: num(this.weatherLowInput, 0),
        rainChancePct: num(this.weatherRainInput, 0),
      },
      schedule: this.scheduleInput.value
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
          const [time = '', title = '', location = '', note = ''] = line
            .split('|')
            .map(p => p.trim())
          return {
            time,
            title,
            ...(location ? { location } : {}),
            ...(note ? { note } : {}),
          }
        }),
      highlights: this.highlightsInput.value
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
          const parts = line.split('|').map(p => p.trim())
          const urgent = parts.some(p => p.toLowerCase() === 'urgent')
          return {
            source: parts[0] ?? 'App',
            text: parts[1] ?? '',
            ...(urgent ? { urgent: true } : {}),
          }
        }),
      todos: this.todosInput.value
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
          const done = line.startsWith('[x]')
          return { text: line.replace(/^\[(x| )\]\s*/, ''), done }
        }),
    }
  }

  setStatus(text: string, live: boolean): void {
    this.statusChip.textContent = text
    this.statusChip.classList.toggle('live', live)
  }

  setDeviceLine(text: string): void {
    this.deviceLine.textContent = text
  }

  setProviderLine(text: string): void {
    this.providerLine.textContent = text
  }

  renderSnapshot(snapshot: GlassesSnapshot): void {
    this.previewHeader.textContent = snapshot.header
    this.previewBody.textContent = snapshot.body
    this.previewList.innerHTML = snapshot.listTitles
      .map(
        (title, i) =>
          `<div class="glasses-list-item${i === snapshot.selected ? ' selected' : ''}">${title}</div>`,
      )
      .join('')
  }

  setVoiceStatus(text: string): void {
    this.voiceStatus.textContent = text
  }

  setVoiceLevel(level: number): void {
    this.voiceMeter.style.width = `${Math.round(level * 100)}%`
  }

  showAnswer(question: string, answer: string): void {
    this.answerBox.hidden = false
    this.answerBox.textContent = `Q: ${question}\n\n${answer}`
  }

  log(message: string): void {
    const time = new Date().toLocaleTimeString()
    this.logBox.textContent = `[${time}] ${message}\n${this.logBox.textContent}`.slice(0, 4000)
  }
}
