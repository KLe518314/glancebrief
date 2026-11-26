import type { BriefData } from './types'

/**
 * Voice Q&A pipeline: glasses mic PCM -> transcription -> answer.
 *
 * Both stages are pluggable interfaces. The defaults are demo
 * implementations that need no backend and no API key, so the whole flow
 * works in the simulator. To go live, set VITE_STT_ENDPOINT (and optionally
 * VITE_LLM_ENDPOINT) — see .env.example — and the HTTP implementations
 * below are used instead. Nothing else in the app changes.
 */

/**
 * The G2 glasses microphone delivers processed mono PCM frames through
 * `bridge.onEvenHubEvent` (`event.audioEvent.audioPcm`, a Uint8Array).
 * Community/docs notes put it at 16 kHz int16 — confirm the exact rate
 * with whichever STT provider you wire up before going live.
 */
export const PCM_SAMPLE_RATE_HZ = 16000

export interface Transcriber {
  readonly name: string
  transcribe(pcm: Uint8Array, sampleRateHz: number): Promise<string>
}

export interface Answerer {
  readonly name: string
  answer(question: string, brief: BriefData): Promise<string>
}

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/* ------------------------------------------------------------------ */
/* Demo implementations (no backend, no keys)                          */
/* ------------------------------------------------------------------ */

const DEMO_QUESTIONS = [
  'What is my next meeting and where is it?',
  'Do I need an umbrella today?',
  'Anything urgent in my unread messages?',
  'What are my top priorities today?',
]

/**
 * Pretends to transcribe: cycles through canned questions so judges can
 * exercise the full ask -> answer -> glasses flow in the simulator,
 * where there is no real microphone audio to transcribe.
 */
export class DemoTranscriber implements Transcriber {
  readonly name = 'demo'
  private index = 0

  async transcribe(_pcm: Uint8Array, _sampleRateHz: number): Promise<string> {
    await delay(600)
    const question = DEMO_QUESTIONS[this.index % DEMO_QUESTIONS.length]
    this.index += 1
    return question
  }
}

/**
 * Rule-based answers computed from the brief itself. Deliberately simple
 * and fully offline: it demonstrates the answer-on-glasses UX and the
 * shape a real LLM answerer must return (short, glanceable plain text).
 */
export class DemoAnswerer implements Answerer {
  readonly name = 'demo'

  async answer(question: string, brief: BriefData): Promise<string> {
    await delay(300)
    const q = question.toLowerCase()

    if (q.includes('umbrella') || q.includes('rain') || q.includes('weather')) {
      const w = brief.weather
      return (
        `${w.summary}. ${w.lowC}-${w.highC}C, rain chance ${w.rainChancePct}%. ` +
        (w.rainChancePct >= 50 ? 'Take an umbrella.' : 'No umbrella needed.')
      )
    }

    if (q.includes('next') || q.includes('meeting') || q.includes('first')) {
      const next = brief.schedule[0]
      if (!next) return 'You have nothing scheduled. The day is yours.'
      const where = next.location ? ` in ${next.location}` : ''
      return `Next up: ${next.time} — ${next.title}${where}.`
    }

    if (q.includes('urgent') || q.includes('unread') || q.includes('message') || q.includes('mail')) {
      const urgent = brief.highlights.filter(h => h.urgent)
      if (!urgent.length) return 'Nothing urgent. Your unread items can wait.'
      return urgent.map(h => `[${h.source}] ${h.text}`).join('\n')
    }

    if (q.includes('priorit') || q.includes('todo') || q.includes('to do') || q.includes('focus')) {
      const open = brief.todos.filter(t => !t.done)
      if (!open.length) return 'All to-dos are done. Nothing open.'
      return ['Top open to-dos:', ...open.slice(0, 3).map(t => `- ${t.text}`)].join('\n')
    }

    if (q.includes('schedule') || q.includes('today') || q.includes('day')) {
      if (!brief.schedule.length) return 'Nothing scheduled today.'
      return brief.schedule.map(s => `${s.time} ${s.title}`).join('\n')
    }

    const open = brief.todos.filter(t => !t.done).length
    return (
      `Here is your day at a glance: ${brief.schedule.length} events, ` +
      `${brief.highlights.length} unread highlights, ${open} open to-dos. ` +
      `Weather: ${brief.weather.summary.toLowerCase()}.`
    )
  }
}

/* ------------------------------------------------------------------ */
/* HTTP implementations (used when endpoints are configured)           */
/* ------------------------------------------------------------------ */

/**
 * POSTs the raw PCM buffer to a transcription endpoint and expects a
 * JSON response of the form { "text": "..." }. Works with any provider
 * or self-hosted STT service that accepts raw audio/L16.
 */
export class HttpTranscriber implements Transcriber {
  readonly name = 'http'

  private readonly endpoint: string
  private readonly apiKey?: string

  constructor(endpoint: string, apiKey?: string) {
    this.endpoint = endpoint
    this.apiKey = apiKey
  }

  async transcribe(pcm: Uint8Array, sampleRateHz: number): Promise<string> {
    if (!this.endpoint) {
      throw new Error('VITE_STT_ENDPOINT is not set — cannot transcribe outside Demo Mode.')
    }
    const body = new Uint8Array(pcm) // copy: pcm may view a larger buffer
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': `audio/L16; rate=${sampleRateHz}; channels=1`,
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: body.buffer as ArrayBuffer,
    })
    if (!response.ok) throw new Error(`STT endpoint returned ${response.status}`)
    const json = (await response.json()) as { text?: string }
    return (json.text ?? '').trim()
  }
}

/**
 * POSTs { question, brief } as JSON to an LLM endpoint and expects
 * { "answer": "..." }. The endpoint is responsible for prompting; the
 * contract is just "short glanceable plain text back".
 */
export class HttpAnswerer implements Answerer {
  readonly name = 'http'

  private readonly endpoint: string
  private readonly apiKey?: string

  constructor(endpoint: string, apiKey?: string) {
    this.endpoint = endpoint
    this.apiKey = apiKey
  }

  async answer(question: string, brief: BriefData): Promise<string> {
    if (!this.endpoint) {
      throw new Error('VITE_LLM_ENDPOINT is not set — cannot answer outside Demo Mode.')
    }
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({ question, brief }),
    })
    if (!response.ok) throw new Error(`LLM endpoint returned ${response.status}`)
    const json = (await response.json()) as { answer?: string }
    return (json.answer ?? '').trim()
  }
}

/* ------------------------------------------------------------------ */
/* PCM accumulation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Accumulates mic PCM frames between audioControl(true) and
 * audioControl(false), and reports a crude level for a live meter.
 */
export class PcmBuffer {
  private chunks: Uint8Array[] = []
  private totalBytes = 0
  /** 0..1 level of the most recent frame (int16 RMS, loosely scaled). */
  lastLevel = 0

  push(frame: Uint8Array): void {
    this.chunks.push(frame)
    this.totalBytes += frame.length
    // RMS over int16 samples of this frame.
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength)
    const samples = Math.floor(frame.byteLength / 2)
    if (samples > 0) {
      let sum = 0
      for (let i = 0; i < samples; i++) {
        const s = view.getInt16(i * 2, true)
        sum += s * s
      }
      this.lastLevel = Math.min(1, Math.sqrt(sum / samples) / 12000)
    }
  }

  get seconds(): number {
    return this.totalBytes / 2 / PCM_SAMPLE_RATE_HZ
  }

  drain(): Uint8Array {
    const out = new Uint8Array(this.totalBytes)
    let offset = 0
    for (const chunk of this.chunks) {
      out.set(chunk, offset)
      offset += chunk.length
    }
    this.clear()
    return out
  }

  clear(): void {
    this.chunks = []
    this.totalBytes = 0
    this.lastLevel = 0
  }
}
