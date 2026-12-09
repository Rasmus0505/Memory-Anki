function hasExplicitTimezone(value: string) {
  return /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
}

export function parseApiDateTime(value: string | null | undefined): Date {
  if (!value) return new Date(Number.NaN)
  const raw = String(value).trim()
  if (!raw) return new Date(Number.NaN)
  if (hasExplicitTimezone(raw)) return new Date(raw)

  // API datetimes without an offset are UTC (backend stores utc_now_naive).
  // Treating them as local wall time inflated "距今" by ~+8h in China.
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/)
  if (!match) return new Date(raw)

  const [, year, month, day, hour, minute, second = '0', fraction = '0'] = match
  const milliseconds = Number(fraction.slice(0, 3).padEnd(3, '0'))
  return new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), milliseconds),
  )
}

export function formatUtcApiDateTime(value: Date): string {
  if (Number.isNaN(value.getTime())) return new Date().toISOString()
  return value.toISOString()
}

const BEIJING_TIME_ZONE = 'Asia/Shanghai'

/** Calendar day the learner lives, even if this Windows install is left on UTC. */
export function beijingCalendarDay(value: Date = new Date()): string {
  if (Number.isNaN(value.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BEIJING_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value)
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  const year = read('year')
  const month = read('month')
  const day = read('day')
  if (!year || !month || !day) return ''
  return `${year}-${month}-${day}`
}

/**
 * Hour a new study day starts in Beijing time. Must match the backend's
 * `MEMORY_ANKI_DAY_START_HOUR` default (03:00): studying at 00:30 still belongs
 * to the evening that just ended, so the queue must not roll over at midnight.
 */
export const STUDY_DAY_START_HOUR = 3

/** Study day of an instant — the Beijing calendar date at the 03:00 rollover. */
export function beijingStudyDay(value: Date = new Date()): string {
  if (Number.isNaN(value.getTime())) return ''
  return beijingCalendarDay(new Date(value.getTime() - STUDY_DAY_START_HOUR * 3_600_000))
}
/** Format a Date into local `YYYY-MM-DDTHH:mm:ss` for datetime-local inputs. */
export function formatLocalDateTimeInputFromDate(value: Date): string {
  if (Number.isNaN(value.getTime())) return ''
  const year = value.getFullYear()
  const month = `${value.getMonth() + 1}`.padStart(2, '0')
  const day = `${value.getDate()}`.padStart(2, '0')
  const hour = `${value.getHours()}`.padStart(2, '0')
  const minute = `${value.getMinutes()}`.padStart(2, '0')
  const second = `${value.getSeconds()}`.padStart(2, '0')
  return `${year}-${month}-${day}T${hour}:${minute}:${second}`
}
/**
 * Parse a datetime-local input (`YYYY-MM-DDTHH:mm` or with seconds) as local wall time.
 */
export function parseLocalDateTimeInputValue(value: string): Date {
  const raw = String(value || '').trim()
  if (!raw) return new Date(Number.NaN)
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/)
  if (!match) return new Date(raw)
  const [, year, month, day, hour, minute, second = '0', fraction = '0'] = match
  const milliseconds = Number(fraction.slice(0, 3).padEnd(3, '0'))
  return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), milliseconds)
}
