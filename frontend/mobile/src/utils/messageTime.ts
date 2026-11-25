const GROUP_INTERVAL = 5 * 60_000

/** Live messages and saved history can use either epoch milliseconds or ISO dates. */
export function messageTimeMs(message: Record<string, unknown>): number {
  for (const raw of [message.createdAt, message.created_at, message.sendTime, message.send_time]) {
    if (typeof raw !== 'string' && typeof raw !== 'number') continue
    const time = typeof raw === 'number' || /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw)
    if (Number.isFinite(time) && time > 0 && time <= 8.64e15) return time
  }
  return 0
}

function sameDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

const twoDigits = (value: number) => String(value).padStart(2, '0')

export function formatMessageTime(time: number | undefined, today: Date, view: 'chat' | 'list'): string {
  if (!time) return ''
  const date = new Date(time)
  if (!Number.isFinite(date.getTime())) return ''
  const clock = twoDigits(date.getHours()) + ':' + twoDigits(date.getMinutes())
  if (sameDay(date, today)) return clock
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (sameDay(date, yesterday)) return '昨天 ' + clock

  const year = date.getFullYear(), month = date.getMonth() + 1, day = date.getDate()
  if (view === 'chat') return `${year}年${month}月${day}日 ${clock}`
  if (year === today.getFullYear()) return twoDigits(day) + '/' + twoDigits(month)
  return year + '/' + twoDigits(month) + '/' + twoDigits(day)
}

export function chatTimeLabels(messages: ReadonlyArray<{ createdAt?: string }>, today: Date): string[] {
  let previous: Date | undefined
  return messages.map(message => {
    if (!message.createdAt) return ''
    const current = new Date(message.createdAt)
    const time = current.getTime()
    if (!Number.isFinite(time)) return ''
    const startsGroup = !previous || !sameDay(current, previous) || time - previous.getTime() >= GROUP_INTERVAL
    previous = current
    return startsGroup ? formatMessageTime(time, today, 'chat') : ''
  })
}
