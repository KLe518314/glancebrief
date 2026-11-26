import type { BriefCard, BriefData } from './types'

/**
 * Turns BriefData into the glanceable card stream shown on the glasses.
 *
 * Cards are plain text on purpose: the G2 canvas is 576x288 monochrome, so
 * every card is written to be understood in one glance — a headline fact,
 * then the detail, nothing else.
 */
export function buildCards(data: BriefData, dateLabel: string): BriefCard[] {
  const cards: BriefCard[] = []

  const openTodos = data.todos.filter(t => !t.done)
  const urgent = data.highlights.filter(h => h.urgent)
  const next = data.schedule[0]

  cards.push({
    id: 'overview',
    title: 'Overview',
    body: [
      `${data.greeting} — ${dateLabel}`,
      '',
      `Weather: ${data.weather.summary}`,
      `${data.weather.lowC}-${data.weather.highC}C, rain ${data.weather.rainChancePct}%`,
      '',
      next ? `Next: ${next.time} ${next.title}` : 'No meetings scheduled.',
      '',
      `${data.schedule.length} events · ${data.highlights.length} unread · ${openTodos.length} open todos`,
      urgent.length ? `${urgent.length} urgent unread item(s)` : 'Nothing urgent unread',
    ].join('\n'),
  })

  cards.push({
    id: 'weather',
    title: 'Weather',
    body: [
      data.weather.summary,
      '',
      `High ${data.weather.highC}C · Low ${data.weather.lowC}C`,
      `Rain chance ${data.weather.rainChancePct}%`,
      '',
      data.weather.advice,
    ].join('\n'),
  })

  if (next) {
    cards.push({
      id: 'next-up',
      title: 'Next up',
      body: [
        `${next.time} — ${next.title}`,
        next.location ? `Where: ${next.location}` : '',
        '',
        next.note ?? 'No prep notes for this one.',
      ]
        .filter(line => line !== '')
        .join('\n'),
    })
  }

  cards.push({
    id: 'schedule',
    title: 'Schedule',
    body: data.schedule.length
      ? data.schedule.map(s => `${s.time}  ${s.title}`).join('\n')
      : 'Nothing scheduled today.',
  })

  cards.push({
    id: 'unread',
    title: 'Unread',
    body: data.highlights.length
      ? data.highlights
          .map(h => `${h.urgent ? '! ' : ''}[${h.source}] ${h.text}`)
          .join('\n')
      : 'Inbox zero. Nothing unread.',
  })

  cards.push({
    id: 'todos',
    title: 'To-dos',
    body: data.todos.length
      ? data.todos.map(t => `${t.done ? '[x]' : '[ ]'} ${t.text}`).join('\n')
      : 'No to-dos on the list.',
  })

  return cards
}

/**
 * Splits card text into pages that fit the glasses body container.
 *
 * ~200 chars per page is a comfortable fit for the body area of the
 * 576x288 canvas at the default font (the official ASR template uses
 * ~240 chars for a full-canvas container; our body shares the canvas
 * with a list, so we stay below that). Splits on line boundaries first,
 * hard-wraps single over-long lines.
 */
export function paginate(text: string, maxChars = 200): string[] {
  const pages: string[] = []
  let current = ''

  const flush = () => {
    if (current) pages.push(current)
    current = ''
  }

  for (const rawLine of text.split('\n')) {
    let line = rawLine
    // Hard-wrap lines that can never fit on one page.
    while (line.length > maxChars) {
      flush()
      pages.push(line.slice(0, maxChars))
      line = line.slice(maxChars)
    }
    const candidate = current ? `${current}\n${line}` : line
    if (candidate.length > maxChars) {
      flush()
      current = line
    } else {
      current = candidate
    }
  }
  flush()
  return pages.length ? pages : ['']
}
