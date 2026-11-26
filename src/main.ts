import './style.css'
import {
  AudioInputSource,
  OsEventTypeList,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import type { EvenAppBridge, EvenHubEvent } from '@evenrealities/even_hub_sdk'
import type { BriefData } from './types'
import { buildCards } from './brief'
import { sampleBrief } from './demo-data'
import {
  GlassesDisplay,
  MENU_ASK,
  MENU_BACK,
  MENU_NEXT_PAGE,
  MENU_RESTART,
} from './glasses'
import { CompanionUi } from './ui'
import {
  DemoAnswerer,
  DemoTranscriber,
  HttpAnswerer,
  HttpTranscriber,
  PCM_SAMPLE_RATE_HZ,
  PcmBuffer,
} from './voice'
import type { Answerer, Transcriber } from './voice'

/**
 * GlanceBrief entry point.
 *
 * Boot order (per Even Hub docs): mount the phone UI, await
 * waitForEvenAppBridge() before any other SDK call, then create the
 * glasses startup page. If no Even App host answers (plain browser),
 * the app runs in preview mode: the glasses layer mirrors into the
 * phone UI and everything else — cards, voice Q&A — works unchanged.
 */

const STORAGE_KEY = 'glancebrief.brief.v1'

/* ---------------- providers (Demo Mode by default) ---------------- */

const sttEndpoint = (import.meta.env.VITE_STT_ENDPOINT as string | undefined) || ''
const llmEndpoint = (import.meta.env.VITE_LLM_ENDPOINT as string | undefined) || ''

const transcriber: Transcriber = sttEndpoint
  ? new HttpTranscriber(sttEndpoint, import.meta.env.VITE_STT_API_KEY as string | undefined)
  : new DemoTranscriber()
const answerer: Answerer = llmEndpoint
  ? new HttpAnswerer(llmEndpoint, import.meta.env.VITE_LLM_API_KEY as string | undefined)
  : new DemoAnswerer()
const demoMode = transcriber.name === 'demo' && answerer.name === 'demo'

/* ---------------- state ---------------- */

let brief: BriefData = sampleBrief()
let bridge: EvenAppBridge | null = null
let glasses: GlassesDisplay | null = null
let listening = false
const pcmBuffer = new PcmBuffer()

const dateLabel = () =>
  new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })

/* ---------------- UI ---------------- */

const ui = new CompanionUi(document.querySelector<HTMLDivElement>('#app')!, brief, {
  onBriefEdited(data) {
    brief = data
    void persistBrief()
  },
  onSendToGlasses() {
    void glasses?.showBrief(buildCards(brief, dateLabel()))
    ui.log('Brief sent to glasses.')
  },
  onResetDemo() {
    brief = sampleBrief()
    ui.fillEditor(brief)
    void persistBrief()
    void glasses?.showBrief(buildCards(brief, dateLabel()))
    ui.log('Demo data restored.')
  },
  onAskVoice() {
    if (listening) void finishAsk()
    else void startAsk()
  },
  onAskText(question) {
    void answerQuestion(question)
  },
})

/* ---------------- persistence ---------------- */

async function persistBrief(): Promise<void> {
  const json = JSON.stringify(brief)
  try {
    if (bridge) await bridge.setLocalStorage(STORAGE_KEY, json)
    else localStorage.setItem(STORAGE_KEY, json)
  } catch {
    try {
      localStorage.setItem(STORAGE_KEY, json)
    } catch {
      /* storage unavailable — non-fatal */
    }
  }
}

async function loadBrief(): Promise<void> {
  try {
    const raw = bridge
      ? await bridge.getLocalStorage(STORAGE_KEY)
      : localStorage.getItem(STORAGE_KEY)
    if (raw) {
      brief = JSON.parse(raw) as BriefData
      ui.fillEditor(brief)
      ui.log('Loaded your saved brief.')
    }
  } catch {
    /* fall through to demo data */
  }
}

/* ---------------- voice Q&A ---------------- */

async function startAsk(): Promise<void> {
  if (listening || !glasses) return
  await glasses.showListening()
  pcmBuffer.clear()
  listening = true
  ui.setVoiceStatus(
    demoMode
      ? 'Listening (demo)… tap "Ask by voice" again to send'
      : 'Listening… speak now, tap again to send',
  )
  ui.log('Voice ask started.')
  if (bridge) {
    try {
      // Glasses MIC requires the startup page to exist first — it does:
      // the brief page was created at boot and showListening() rebuilt it.
      const ok = await bridge.audioControl(true, AudioInputSource.Glasses)
      if (!ok) ui.log('audioControl(true) returned false — mic unavailable.')
    } catch (err) {
      ui.log(`Mic start failed: ${(err as Error)?.message ?? err}`)
    }
  }
}

async function finishAsk(): Promise<void> {
  if (!listening || !glasses) return
  listening = false
  if (bridge) {
    try {
      await bridge.audioControl(false)
    } catch {
      /* ignore */
    }
  }
  const pcm = pcmBuffer.drain()
  ui.setVoiceStatus('Transcribing…')
  ui.setVoiceLevel(0)
  try {
    const question = await transcriber.transcribe(pcm, PCM_SAMPLE_RATE_HZ)
    if (!question) throw new Error('Transcription came back empty.')
    ui.log(`Heard: "${question}"`)
    await glasses.showThinking(question)
    await answerQuestion(question)
  } catch (err) {
    ui.setVoiceStatus('Mic idle')
    ui.log(`Voice ask failed: ${(err as Error)?.message ?? err}`)
    await glasses.backToBrief()
  }
}

async function answerQuestion(question: string): Promise<void> {
  if (!glasses) return
  ui.setVoiceStatus('Thinking…')
  try {
    const answer = await answerer.answer(question, brief)
    await glasses.showAnswer(question, answer)
    ui.showAnswer(question, answer)
    ui.setVoiceStatus('Mic idle')
  } catch (err) {
    ui.setVoiceStatus('Mic idle')
    ui.log(`Answer failed: ${(err as Error)?.message ?? err}`)
  }
}

/* ---------------- glasses event routing ---------------- */

// CLICK_EVENT is 0 and protobuf omits zero-value fields, so a tap arrives
// with eventType === undefined. Resolve the default INSIDE the envelope
// check (pattern from the official templates) — otherwise envelopes that
// carry no sysEvent at all (audio frames!) would read as clicks.
function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

function handleGlassesEvent(event: EvenHubEvent): void {
  if (!glasses) return

  // 1) Audio frames first — they are not taps.
  if (event.audioEvent) {
    if (listening) {
      pcmBuffer.push(event.audioEvent.audioPcm)
      ui.setVoiceLevel(pcmBuffer.lastLevel)
    }
    return
  }

  // 2) Contextual menu.
  if (event.menuItemClickEvent) {
    const id = event.menuItemClickEvent.itemID
    if (id === MENU_NEXT_PAGE) void glasses.nextPage()
    else if (id === MENU_ASK) void startAsk()
    else if (id === MENU_RESTART) void glasses.showBrief(buildCards(brief, dateLabel()))
    else if (id === MENU_BACK) void glasses.backToBrief()
    return
  }

  // 3) Card list selection.
  if (event.listEvent) {
    const index = event.listEvent.currentSelectItemIndex
    if (typeof index === 'number') void glasses.selectCard(index)
    return
  }

  const sysType = eventTypeOf(event.sysEvent)
  const textType = eventTypeOf(event.textEvent)

  // 4) Double-tap exits via the system dialog — root-level rule, checked
  //    before click, in every mode (required by Even Hub QA).
  if (
    sysType === OsEventTypeList.DOUBLE_CLICK_EVENT ||
    textType === OsEventTypeList.DOUBLE_CLICK_EVENT
  ) {
    void bridge?.shutDownPageContainer(1)
    return
  }

  // 5) Lifecycle cleanup.
  if (
    sysType === OsEventTypeList.SYSTEM_EXIT_EVENT ||
    sysType === OsEventTypeList.ABNORMAL_EXIT_EVENT
  ) {
    if (bridge) void bridge.audioControl(false).catch(() => undefined)
    return
  }

  // 6) Long-press starts a voice question from the brief.
  if (sysType === OsEventTypeList.LONG_PRESS_EVENT) {
    if (glasses.currentMode === 'brief') void startAsk()
    return
  }

  // 7) Scroll paging.
  if (
    textType === OsEventTypeList.SCROLL_BOTTOM_EVENT ||
    sysType === OsEventTypeList.SCROLL_BOTTOM_EVENT
  ) {
    void glasses.nextPage()
    return
  }
  if (
    textType === OsEventTypeList.SCROLL_TOP_EVENT ||
    sysType === OsEventTypeList.SCROLL_TOP_EVENT
  ) {
    void glasses.prevPage()
    return
  }

  // 8) Plain tap: advance a page, or send the voice question.
  if (sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT) {
    if (glasses.currentMode === 'listening') void finishAsk()
    else void glasses.nextPage()
  }
}

/* ---------------- boot ---------------- */

async function boot(): Promise<void> {
  ui.setProviderLine(
    demoMode
      ? 'Demo Mode: sample data + built-in transcription/answers. No backend, no API keys.'
      : `Live providers: STT=${transcriber.name}, answers=${answerer.name}.`,
  )

  // Always await the bridge before any other SDK call.
  const candidate = await waitForEvenAppBridge()

  // Probe the host: inside the Even App / simulator getDeviceInfo()
  // resolves (device or null); in a plain browser it rejects or hangs.
  let live = false
  try {
    const device = await Promise.race([
      candidate.getDeviceInfo(),
      new Promise<null>((_, reject) =>
        setTimeout(() => reject(new Error('host probe timeout')), 1500),
      ),
    ])
    live = true
    ui.setDeviceLine(
      device
        ? `Glasses: ${device.model} · SN ${device.sn}`
        : 'Even App host detected — no glasses connected right now.',
    )
  } catch {
    live = false
  }

  bridge = live ? candidate : null
  glasses = new GlassesDisplay(bridge)
  glasses.onSnapshot = snapshot => ui.renderSnapshot(snapshot)
  glasses.onError = message => ui.log(message)

  ui.setStatus(live ? 'Even App connected' : 'Browser preview', live)
  if (!live) {
    ui.setDeviceLine('No Even App host — glasses output is mirrored in the preview above.')
  }

  if (bridge) {
    bridge.onLaunchSource(source => ui.log(`Launched from: ${source}`))
    bridge.onDeviceStatusChanged(status => {
      ui.log(
        `Device status: ${status.connectType}` +
          (typeof status.batteryLevel === 'number' ? ` · battery ${status.batteryLevel}%` : ''),
      )
    })
    bridge.onEvenHubEvent(handleGlassesEvent)
    try {
      const user = await bridge.getUserInfo()
      if (user?.name) ui.log(`Signed in as ${user.name}.`)
    } catch {
      /* user info is cosmetic */
    }
  }

  await loadBrief()
  await glasses.showBrief(buildCards(brief, dateLabel()))
  ui.log('GlanceBrief ready.')
}

void boot()
