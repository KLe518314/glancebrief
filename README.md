# GlanceBrief

**Your day, at a glance.** GlanceBrief is a morning / pre-meeting briefing
assistant for Even Realities G2 glasses: it packs today's schedule, unread
highlights, weather, and to-dos into a stream of glanceable cards on the
glasses display — and answers spoken questions ("What's my next meeting?",
"Do I need an umbrella?") with a short summary rendered right on the lens.

- **Hackathon:** Heads Up: Even Realities Hackathon (Even Realities × TVM Ventures × Daos Hub), on DoraHacks
- **Track:** AI Assistants & Work
- **Form factor:** Even Hub web app — a Vite + TypeScript page running in the Even App WebView, talking to the G2 glasses through `@evenrealities/even_hub_sdk` (v0.0.16)
- **Cost to run the demo:** $0. No backend, no API keys, no glasses required (free simulator).

## What it does

1. **Brief cards on the glasses.** Overview, Weather, Next Up, Schedule,
   Unread, and To-dos — each rendered as SDK list + text containers on the
   576×288 canvas, paginated so every screen is readable in one glance.
2. **Glasses-native navigation.** Select cards in the list, tap to page,
   scroll to page, use the contextual menu (Next page / Ask a question /
   Restart brief), long-press to ask, double-tap to exit (system dialog,
   per Even Hub QA rules).
3. **Voice Q&A.** Long-press (or the menu) opens the glasses microphone
   via the SDK. Raw PCM frames stream back through `onEvenHubEvent`;
   the transcript and a short answer are rendered on the glasses, with a
   "Back to brief" menu action.
4. **Phone companion UI.** The WebView page is a full editor: tweak the
   brief, hit *Send to glasses*, watch a live mirror of the glasses
   canvas, ask questions by voice or by typing, and read the event log.
5. **Demo Mode (default).** Everything above runs end-to-end on built-in
   sample data with a demo transcriber and a rule-based answerer — in the
   simulator, in a plain browser, with zero setup. See below.

## Architecture

```
┌──────────────────────────── Even App WebView (phone) ───────────────────────────┐
│                                                                                  │
│  src/ui.ts        Companion UI: brief editor, glasses-preview mirror, ask panel  │
│  src/main.ts      Boot (waitForEvenAppBridge), event routing, persistence        │
│  src/brief.ts     BriefData -> glanceable BriefCard[] + pagination               │
│  src/glasses.ts   GlassesDisplay: create/rebuild containers, text upgrades, menu │
│  src/voice.ts     Transcriber / Answerer interfaces + demo & HTTP impls, PCM buf │
│  src/demo-data.ts Built-in sample brief (Demo Mode)                              │
│                                                                                  │
└──────────────┬──────────────────────────────────────────────┬───────────────────┘
               │ @evenrealities/even_hub_sdk bridge            │ fetch (optional,
               │ (containers, events, mic PCM, storage)        │  Demo Mode: none)
        ┌──────▼───────┐                                ┌──────▼────────┐
        │  Even G2     │                                │ STT / LLM     │
        │  glasses     │                                │ endpoints     │
        └──────────────┘                                └───────────────┘
```

### SDK APIs actually used (v0.0.16)

| Purpose | API |
| --- | --- |
| Bridge boot | `waitForEvenAppBridge()` (always awaited first) |
| First glasses render | `bridge.createStartUpPageContainer(new CreateStartUpPageContainer({...}))` → `StartUpPageCreateResult` |
| Layout changes | `bridge.rebuildPageContainer(new RebuildPageContainer({...}))` |
| Flicker-free text updates | `bridge.textContainerUpgrade(new TextContainerUpgrade({...}))` |
| Containers | `TextContainerProperty`, `ListContainerProperty` + `ListItemContainerProperty`, `MenuContainerProperty` + `MenuItemProperty` |
| All glasses input | `bridge.onEvenHubEvent(...)` — `listEvent`, `textEvent`, `sysEvent`, `audioEvent`, `menuItemClickEvent` |
| Microphone | `bridge.audioControl(true, AudioInputSource.Glasses)` / `audioControl(false)`; PCM arrives as `event.audioEvent.audioPcm` |
| Exit | `bridge.shutDownPageContainer(1)` (system confirmation dialog) |
| Host info | `bridge.getUserInfo()`, `bridge.getDeviceInfo()`, `bridge.onDeviceStatusChanged(...)`, `bridge.onLaunchSource(...)` |
| Persistence | `bridge.setLocalStorage` / `bridge.getLocalStorage` (falls back to WebView `localStorage`) |

Event-routing follows the official templates' hard-won lessons: a tap is
`OsEventTypeList.CLICK_EVENT` **or `undefined`** (protobuf omits the zero
value), resolved inside each envelope; audio frames are handled before
any tap logic; double-tap exit is checked before click, at root level.

## Run it in the simulator (no glasses needed)

Requirements: Node.js ≥ 20. Everything (SDK, CLI, simulator) is already in
`package.json` as npm dependencies — no global installs needed.

```bash
npm install

# Terminal 1 — Vite dev server (http://localhost:5173)
npm run dev

# Terminal 2 — Even Hub simulator pointed at the dev server
npm run simulate
# (equivalent to: evenhub-simulator http://localhost:5173 —
#  with a global install: npm i -g @evenrealities/evenhub-simulator)
```

The simulator opens a 576×288 glasses window. You should see the
GlanceBrief card stream; click / scroll / long-press in the simulator to
navigate and to trigger the voice-ask flow. The phone companion UI is at
http://localhost:5173 in any browser — it also works standalone there
("Browser preview" mode mirrors the glasses output on the page).

> Note: the simulator is a desktop GUI app. It runs on Windows/macOS/Linux
> desktops; it cannot open a window inside a headless CI/VM shell.

### Try the demo flow (2 minutes)

1. Simulator: the **Overview** card is showing. Tap to page through cards,
   pick **Unread** in the list.
2. Long-press → "Listening…" → tap once to send. In Demo Mode the
   transcriber cycles sample questions ("What is my next meeting…?",
   "Do I need an umbrella today?"…); the answer appears on the glasses.
3. Menu → **Back to brief**. Double-tap → system exit dialog.
4. In the companion UI, edit the schedule, hit **Send to glasses**, and
   watch the cards update. Type a question in the ask panel for the
   typed-input path.

## Demo Mode

Demo Mode is **on by default** and needs nothing external:

- **Data:** `src/demo-data.ts` sample brief (editable in the companion UI,
  persisted via SDK local storage).
- **Transcription:** `DemoTranscriber` cycles canned questions so the
  full ask → answer → glasses loop is exercisable without a microphone.
- **Answers:** `DemoAnswerer` answers from the brief itself (next
  meeting, weather/umbrella, urgent unread, top to-dos, day overview).

To wire real providers, copy `.env.example` to `.env.local` and set:

- `VITE_STT_ENDPOINT` — POST endpoint receiving raw PCM (`audio/L16`),
  returning `{ "text": "..." }` → switches to `HttpTranscriber`.
- `VITE_LLM_ENDPOINT` — POST endpoint receiving `{ question, brief }`,
  returning `{ "answer": "..." }` → switches to `HttpAnswerer`.
- Optional `VITE_STT_API_KEY` / `VITE_LLM_API_KEY` bearer keys.

If you add endpoints, also add their origins to the `network` permission
whitelist in `app.json` (currently only `https://api.open-meteo.com` is
listed, as a placeholder for a future live-weather fetch).

## Package

```bash
npm run pack
# = npm run build && evenhub pack app.json dist -o glancebrief.ehpk
```

Produces `glancebrief.ehpk` (manifest validated by `@evenrealities/evenhub-cli`;
the CLI stamps `min_app_version` from the SDK version — 2.2.10 for SDK
0.0.16). A pre-built `glancebrief.ehpk` from the current source is already
in this folder for reference.

`app.json` notes: `package_id` is `com.suncoke.glancebrief` (reverse-DNS,
lowercase/digits only, must be globally unique — verify availability
before the real submission, see checklist); permissions are
`g2-microphone` (voice questions) and `network` (optional live data).

## Submission checklist

Development week: **Nov 23–29, 2026**. Submission deadline:
**Nov 29, 2026, 23:59 Dubai time (GST, UTC+4)**. Demo Day: Dec 3, 2026.

### Done in this repo

- [x] Vite + TypeScript project, `@evenrealities/even_hub_sdk` 0.0.16
- [x] Glasses card stream + navigation + contextual menu
- [x] Voice Q&A pipeline (demo transcriber/answerer + HTTP providers)
- [x] Demo Mode: full flow with no backend / keys / glasses
- [x] `app.json` manifest; `npm run build` passes; `.ehpk` packs cleanly
- [x] 24×24 greyscale `public/icon.png` (placeholder artwork)

### Still to do before submitting

- [ ] Run the full flow in the simulator on a desktop and fix any
      layout overflow (body pages are capped at ~200 chars; verify on
      the real 576×288 canvas).
- [ ] Record the ≤3-minute demo video (simulator is fine; show the
      voice-ask flow and an edited brief being pushed to the glasses).
- [ ] Replace the placeholder icon art if time permits.
- [ ] Decide the final `package_id` and check availability
      (`evenhub pack app.json dist -c`, or during `evenhub create`).
- [ ] Optional: sanity-check on real G2 hardware via
      `evenhub qr --url "http://<LAN-IP>:5173"` (needs the Even App with
      Developer Mode enabled).

### Must be done by the project owner in person (accounts / browser)

These steps need the owner's own accounts and cannot be automated:

- [ ] **DoraHacks:** log in with the owner's account, open the
      "Heads Up: Even Realities Hackathon" page, register/join if not
      already done, and submit the project (title, track
      *AI Assistants & Work*, description, repo/demo links, demo video)
      before Nov 29, 23:59 Dubai time.
- [ ] **Even Hub:** `evenhub login` with the owner's Even Realities
      account, then `evenhub create glancebrief.ehpk --name GlanceBrief
      --tagline "..."` (or upload the `.ehpk` in the Even Hub developer
      portal) so the app exists under the owner's namespace.
- [ ] Upload the demo video (YouTube/Bilibili/etc.) under the owner's
      account and paste the link into the DoraHacks submission.
- [ ] Final review of the submission form and pressing **Submit**.

## Known TODOs / verify before submission

- The G2 mic PCM format is treated as 16 kHz mono int16 (per current
  docs/community notes); confirm against the chosen STT provider when
  leaving Demo Mode.
- `min_app_version` in `app.json` is 2.2.10 (the floor for SDK 0.0.16);
  the pack CLI re-derives it at pack time.
- Live calendar/mail/weather providers are intentionally out of scope for
  the skeleton — the brief is edited on the phone UI or fed by Demo Mode.
  The `BriefData` shape in `src/types.ts` is the integration point.
