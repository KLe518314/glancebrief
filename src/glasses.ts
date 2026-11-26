import {
  CreateStartUpPageContainer,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'
import type { BriefCard } from './types'
import { paginate } from './brief'

/**
 * Glasses rendering for GlanceBrief, built on the real Even Hub SDK API:
 *
 *   bridge.createStartUpPageContainer(...)  — first render (required first)
 *   bridge.rebuildPageContainer(...)        — layout changes (mode switches)
 *   bridge.textContainerUpgrade(...)        — flicker-free text updates
 *
 * Canvas is 576x288. Brief mode layout:
 *
 *   +--------------------------------------------------------------+
 *   | header text (id 1)                                           |
 *   +-----------+------------------+-------------------------------+
 *   | card list | body text (id 3)                                 |
 *   | (id 2)    |  current card, paginated                         |
 *   +-----------+------------------+-------------------------------+
 *
 * Ask/answer modes rebuild to a single full-canvas text container.
 *
 * When constructed with a null bridge (plain browser, no Even App /
 * simulator), every call becomes a no-op but state and snapshots still
 * update, so the phone-side preview mirrors exactly what the glasses
 * would show.
 */

export type GlassesMode = 'brief' | 'listening' | 'answer'

export interface GlassesSnapshot {
  mode: GlassesMode
  header: string
  listTitles: string[]
  selected: number
  body: string
}

/** Contextual-menu item IDs (must be non-zero and unique, max 10 items). */
export const MENU_NEXT_PAGE = 1
export const MENU_ASK = 2
export const MENU_RESTART = 3
export const MENU_BACK = 10

const HEADER_ID = 1
const LIST_ID = 2
const BODY_ID = 3
const STAGE_ID = 1

const briefMenu = () =>
  new MenuContainerProperty({
    menuItems: [
      new MenuItemProperty({ itemName: 'Next page', itemID: MENU_NEXT_PAGE }),
      new MenuItemProperty({ itemName: 'Ask a question', itemID: MENU_ASK }),
      new MenuItemProperty({ itemName: 'Restart brief', itemID: MENU_RESTART }),
    ],
  })

const backMenu = () =>
  new MenuContainerProperty({
    menuItems: [new MenuItemProperty({ itemName: 'Back to brief', itemID: MENU_BACK })],
  })

export class GlassesDisplay {
  private cards: BriefCard[] = []
  private pages: string[] = ['']
  private cardIndex = 0
  private pageIndex = 0
  private mode: GlassesMode = 'brief'
  private started = false
  private stageText = ''

  /** Called after every state change so the phone UI can mirror the glasses. */
  onSnapshot: ((snapshot: GlassesSnapshot) => void) | null = null
  /** Called when a native bridge call fails (e.g. glasses disconnected). */
  onError: ((message: string) => void) | null = null

  private readonly bridge: EvenAppBridge | null

  constructor(bridge: EvenAppBridge | null) {
    this.bridge = bridge
  }

  get currentMode(): GlassesMode {
    return this.mode
  }

  get currentCardIndex(): number {
    return this.cardIndex
  }

  /* ---------------- brief mode ---------------- */

  async showBrief(cards: BriefCard[]): Promise<void> {
    this.cards = cards
    this.mode = 'brief'
    this.cardIndex = 0
    this.pageIndex = 0
    this.resetPages()
    await this.renderBriefLayout()
    this.emit()
  }

  async selectCard(index: number): Promise<void> {
    if (this.mode !== 'brief') return
    if (index < 0 || index >= this.cards.length || index === this.cardIndex) return
    this.cardIndex = index
    this.pageIndex = 0
    this.resetPages()
    await this.upgrade(HEADER_ID, 'header', this.headerText())
    await this.upgrade(BODY_ID, 'body', this.bodyText())
    this.emit()
  }

  async nextPage(): Promise<void> {
    if (this.pageIndex < this.pages.length - 1) {
      this.pageIndex += 1
    } else if (this.mode === 'brief' && this.cardIndex < this.cards.length - 1) {
      this.cardIndex += 1
      this.pageIndex = 0
      this.resetPages()
      await this.upgrade(HEADER_ID, 'header', this.headerText())
    } else {
      this.pageIndex = 0
    }
    if (this.mode === 'brief') {
      await this.upgrade(BODY_ID, 'body', this.bodyText())
    } else {
      await this.upgrade(STAGE_ID, 'stage', this.bodyText())
    }
    this.emit()
  }

  async prevPage(): Promise<void> {
    if (this.pageIndex > 0) this.pageIndex -= 1
    if (this.mode === 'brief') {
      await this.upgrade(BODY_ID, 'body', this.bodyText())
    } else {
      await this.upgrade(STAGE_ID, 'stage', this.bodyText())
    }
    this.emit()
  }

  /* ---------------- ask / answer modes ---------------- */

  async showListening(): Promise<void> {
    this.mode = 'listening'
    this.stageText =
      'Listening...\n\nSpeak your question now.\n\nTap once to send it.\nUse the menu to cancel.'
    await this.renderStage(this.stageText, null)
    this.emit()
  }

  async showThinking(question: string): Promise<void> {
    this.stageText = `You asked:\n${question}\n\nThinking...`
    await this.upgrade(STAGE_ID, 'stage', this.stageText)
    this.emit()
  }

  async showAnswer(question: string, answer: string): Promise<void> {
    this.mode = 'answer'
    this.pages = paginate(`Q: ${question}\n\n${answer}`)
    this.pageIndex = 0
    await this.renderStage(this.bodyText(), backMenu())
    this.emit()
  }

  async backToBrief(): Promise<void> {
    this.mode = 'brief'
    this.pageIndex = 0
    this.resetPages()
    await this.renderBriefLayout()
    this.emit()
  }

  /* ---------------- internals ---------------- */

  private resetPages(): void {
    const card = this.cards[this.cardIndex]
    this.pages = paginate(card ? card.body : '')
  }

  private headerText(): string {
    const card = this.cards[this.cardIndex]
    return `GlanceBrief — ${card ? card.title : ''} (${this.cardIndex + 1}/${this.cards.length})`
  }

  private bodyText(): string {
    const page = this.pages[this.pageIndex] ?? ''
    const indicator =
      this.pages.length > 1 ? `\n\n[${this.pageIndex + 1}/${this.pages.length}]` : ''
    return page + indicator
  }

  private briefContainers() {
    const header = new TextContainerProperty({
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 36,
      borderWidth: 0,
      paddingLength: 4,
      containerID: HEADER_ID,
      containerName: 'header',
      content: this.headerText(),
      isEventCapture: 0,
      zOrderIndex: 1,
    })
    const list = new ListContainerProperty({
      xPosition: 0,
      yPosition: 40,
      width: 168,
      height: 248,
      borderWidth: 0,
      paddingLength: 4,
      containerID: LIST_ID,
      containerName: 'cards',
      itemContainer: new ListItemContainerProperty({
        itemCount: this.cards.length,
        itemName: this.cards.map(c => c.title),
        isItemSelectBorderEn: 1,
      }),
      isEventCapture: 1,
      zOrderIndex: 2,
    })
    const body = new TextContainerProperty({
      xPosition: 172,
      yPosition: 40,
      width: 404,
      height: 248,
      borderWidth: 0,
      paddingLength: 4,
      containerID: BODY_ID,
      containerName: 'body',
      content: this.bodyText(),
      isEventCapture: 0,
      zOrderIndex: 3,
    })
    return { header, list, body }
  }

  private async renderBriefLayout(): Promise<void> {
    if (!this.bridge) return
    const { header, list, body } = this.briefContainers()
    try {
      if (!this.started) {
        const result = await this.bridge.createStartUpPageContainer(
          new CreateStartUpPageContainer({
            containerTotalNum: 3,
            listObject: [list],
            textObject: [header, body],
            menuObject: briefMenu(),
          }),
        )
        if (result !== StartUpPageCreateResult.success) {
          this.onError?.(`createStartUpPageContainer failed: ${result}`)
          return
        }
        this.started = true
      } else {
        const ok = await this.bridge.rebuildPageContainer(
          new RebuildPageContainer({
            containerTotalNum: 3,
            listObject: [list],
            textObject: [header, body],
            menuObject: briefMenu(),
          }),
        )
        if (!ok) this.onError?.('rebuildPageContainer (brief) returned false')
      }
    } catch (err) {
      this.onError?.(`Glasses render failed: ${(err as Error)?.message ?? err}`)
    }
  }

  private async renderStage(
    content: string,
    menu: MenuContainerProperty | null,
  ): Promise<void> {
    if (!this.bridge) {
      this.stageText = content
      return
    }
    const stage = new TextContainerProperty({
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 288,
      borderWidth: 0,
      paddingLength: 4,
      containerID: STAGE_ID,
      containerName: 'stage',
      content,
      isEventCapture: 1,
      zOrderIndex: 1,
    })
    try {
      const ok = await this.bridge.rebuildPageContainer(
        new RebuildPageContainer({
          containerTotalNum: 1,
          textObject: [stage],
          ...(menu ? { menuObject: menu } : {}),
        }),
      )
      if (!ok) this.onError?.('rebuildPageContainer (stage) returned false')
    } catch (err) {
      this.onError?.(`Glasses render failed: ${(err as Error)?.message ?? err}`)
    }
  }

  private async upgrade(containerID: number, containerName: string, content: string): Promise<void> {
    if (!this.bridge) return
    try {
      await this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID, containerName, content }),
      )
    } catch (err) {
      this.onError?.(`Text update failed: ${(err as Error)?.message ?? err}`)
    }
  }

  private emit(): void {
    if (!this.onSnapshot) return
    if (this.mode === 'brief') {
      this.onSnapshot({
        mode: this.mode,
        header: this.headerText(),
        listTitles: this.cards.map(c => c.title),
        selected: this.cardIndex,
        body: this.bodyText(),
      })
    } else {
      this.onSnapshot({
        mode: this.mode,
        header: this.mode === 'listening' ? 'GlanceBrief — Ask' : 'GlanceBrief — Answer',
        listTitles: [],
        selected: -1,
        body: this.mode === 'answer' ? this.bodyText() : this.stageText,
      })
    }
  }
}
