import type { BriefData } from './types'

/**
 * Built-in sample brief used in Demo Mode.
 *
 * Demo Mode is the default: no backend, no API keys, no network. Judges can
 * run the full flow — card stream on the glasses, voice Q&A — against this
 * data in the Even Hub simulator. Times are illustrative; the date line is
 * generated at runtime.
 */
export function sampleBrief(): BriefData {
  return {
    greeting: 'Good morning',
    weather: {
      summary: 'Sunny intervals, clearing by noon',
      highC: 24,
      lowC: 17,
      rainChancePct: 20,
      advice: 'Light jacket for the morning. No umbrella needed.',
    },
    schedule: [
      {
        time: '09:30',
        title: 'Design review — GlanceBrief demo',
        location: 'Room 4B',
        note: 'Bring the latest mockups. Decision needed: card layout v2.',
      },
      {
        time: '11:00',
        title: 'Call with TVM Ventures',
        location: 'Video call',
        note: 'They asked for the 3-minute demo script and prize-track fit.',
      },
      {
        time: '13:15',
        title: 'Lunch with Sara',
        location: 'Cafe Luna',
      },
      {
        time: '15:00',
        title: 'Deep work block',
        note: 'Draft the submission video storyboard.',
      },
      {
        time: '17:30',
        title: 'Team standup',
        location: 'Video call',
      },
    ],
    highlights: [
      {
        source: 'Slack',
        text: 'Sara: the simulator build is green, ready for your pass.',
      },
      {
        source: 'Gmail',
        text: 'DoraHacks: your hackathon registration is confirmed.',
        urgent: true,
      },
      {
        source: 'GitHub',
        text: 'PR #12 approved — "glasses: paginate long cards".',
      },
      {
        source: 'Gmail',
        text: 'Building manager: elevator maintenance Fri 10:00–12:00.',
      },
    ],
    todos: [
      { text: 'Record the 3-minute demo video', done: false },
      { text: 'Finalize app.json and package the .ehpk', done: false },
      { text: 'Reply to Sara about card layout v2', done: false },
      { text: 'Book train tickets for Demo Day', done: true },
    ],
  }
}
