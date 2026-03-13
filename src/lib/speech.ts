export type TextPreset = {
  id: string
  label: string
  description: string
  text: string
}

export type SystemVoice = {
  name: string
  culture: string
  gender: string
  age: string
  description?: string
}

export type RankedSystemVoice = {
  voice: SystemVoice
  score: number
  recommended: boolean
}

export const SAMPLE_PRESETS: TextPreset[] = [
  {
    id: 'focus',
    label: 'Focus',
    description: 'A calm work-session script for everyday listening.',
    text: `Good morning. Here is the plan for today.

First, clear the two most important tasks before lunch. Keep your messages closed for the first hour so your attention stays on the work that matters.

Second, take small pauses instead of waiting until you are drained. A short walk, a glass of water, or five deep breaths can reset your energy better than pushing through.

Third, finish the day by writing down what moved forward, what is blocked, and what needs the first slot tomorrow morning.

Steady work beats noisy work. Keep the pace clean, and let progress stack.`,
  },
  {
    id: 'article',
    label: 'Article',
    description: 'A longer passage to test long-form listening and seeking.',
    text: `Text-to-speech is most useful when it feels less like a demo and more like a reading instrument. That means the controls need to disappear into the background. The reader should be able to paste a long block of text, choose a voice that sounds trustworthy, hit play, and move through the material without friction.

The best listening tools also respect the different ways people read. Sometimes you want a gentle pace for editing and proofreading. Sometimes you want a faster pace for scanning notes before a meeting. Sometimes you want to stop, jump back, and replay a paragraph because one sentence matters more than the rest.

Good software does not force a single reading style. It gives you enough control to shape the session around your own rhythm. That is what makes a text-to-speech app feel personal instead of generic.`,
  },
  {
    id: 'open-source',
    label: 'README',
    description: 'A short project intro for sharing the app publicly later.',
    text: `Open Reader is a Windows-first text-to-speech app built for people who want reliable playback controls and straightforward voice selection without depending on an unreliable embedded browser speech engine.

It prepares real audio from installed system voices, which means pause, resume, replay, and progress scrubbing are handled by the audio player instead of by a fragile speech API session.

The project is designed to work well as a personal reading tool today and as a clean open-source project tomorrow.`,
  },
]

export const DEFAULT_TEXT = SAMPLE_PRESETS[0].text

export function countWords(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length
}

export function estimateMinutes(text: string, rate: number) {
  const words = countWords(text)
  if (!words) {
    return 0
  }

  const baselineWpm = 165
  return words / (baselineWpm * Math.max(rate, 0.2))
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

export function snapToWordBoundary(text: string, index: number) {
  if (!text.length) {
    return 0
  }

  if (index >= text.length) {
    return text.length
  }

  let cursor = clamp(Math.round(index), 0, text.length - 1)

  while (
    cursor > 0 &&
    !/[\s.,!?;:\n]/.test(text[cursor - 1] ?? '') &&
    !/[\s.,!?;:\n]/.test(text[cursor] ?? '')
  ) {
    cursor -= 1
  }

  while (cursor < text.length && /\s/.test(text[cursor] ?? '')) {
    cursor += 1
  }

  return cursor
}

export function rankSystemVoices(voices: SystemVoice[], preferredLocale: string) {
  const normalizedLocale = preferredLocale.toLowerCase()
  const localeBase = normalizedLocale.split('-')[0]

  return [...voices]
    .map((voice) => {
      let score = 0
      const culture = voice.culture.toLowerCase()
      const loweredName = voice.name.toLowerCase()

      if (culture === normalizedLocale) {
        score += 18
      } else if (culture.startsWith(`${localeBase}-`)) {
        score += 11
      } else if (culture.startsWith('en-')) {
        score += 6
      }

      if (loweredName.includes('zira') || loweredName.includes('hazel')) {
        score += 4
      }

      if (loweredName.includes('desktop')) {
        score += 2
      }

      return {
        voice,
        score,
        recommended: score >= 12,
      }
    })
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score
      }

      return left.voice.name.localeCompare(right.voice.name)
    })
}

export function buildExcerpt(text: string, index: number) {
  if (!text.length) {
    return { before: '', focus: '', after: '' }
  }

  const safeIndex = snapToWordBoundary(text, clamp(index, 0, text.length))
  const baseIndex = safeIndex === text.length ? Math.max(text.length - 1, 0) : safeIndex

  let start = baseIndex
  let end = baseIndex

  while (start > 0 && !/[\s\n]/.test(text[start - 1] ?? '')) {
    start -= 1
  }

  while (end < text.length && !/[\s\n]/.test(text[end] ?? '')) {
    end += 1
  }

  const beforeStart = Math.max(0, start - 90)
  const afterEnd = Math.min(text.length, end + 140)

  return {
    before: `${beforeStart > 0 ? '...' : ''}${text.slice(beforeStart, start)}`,
    focus: text.slice(start, end) || text.slice(baseIndex, Math.min(baseIndex + 1, text.length)),
    after: `${text.slice(end, afterEnd)}${afterEnd < text.length ? '...' : ''}`,
  }
}

export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00'
  }

  const whole = Math.floor(seconds)
  const minutes = Math.floor(whole / 60)
  const remainingSeconds = whole % 60

  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`
}
