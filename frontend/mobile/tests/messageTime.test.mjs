import assert from 'node:assert/strict'
import test from 'node:test'
import { chatTimeLabels, formatMessageTime, messageTimeMs } from '../src/utils/messageTime.ts'

const today = new Date(2026, 10, 23)
const stamp = (y,m,d,h,n) => new Date(y,m-1,d,h,n).getTime()

test('chat and list use local calendar days and distinct older date formats', () => {
  for (const [at, chat, list] of [
    [stamp(2026,11,23,0,3), '00:03', '00:03'],
    [stamp(2026,11,22,14,8), '昨天 14:08', '昨天 14:08'],
    [stamp(2026,3,6,6,5), '2026年3月6日 06:05', '06/03'],
    [stamp(2025,12,31,23,59), '2025年12月31日 23:59', '2025/12/31'],
    [0, '', ''], [NaN, '', ''],
  ]) {
    assert.equal(formatMessageTime(at,today,'chat'),chat)
    assert.equal(formatMessageTime(at,today,'list'),list)
  }
  const lastNight = stamp(2025,12,31,23,58)
  for (const view of ['chat','list'])
    assert.equal(formatMessageTime(lastNight, new Date(2026,0,1), view), '昨天 23:58')
})

test('separators use adjacent sends, five-minute gaps, and midnight even if only seconds passed', () => {
  const times = ['2026-11-22T23:59:58','2026-11-23T00:00:01','invalid','2026-11-23T00:05:00','2026-11-23T00:10:00']
  const messages = times.map(createdAt => ({ createdAt }))
  assert.deepEqual(chatTimeLabels(messages, today), ['昨天 23:59','00:00','','','00:10'])
  assert.deepEqual(chatTimeLabels(messages.slice(3), today), ['00:05','00:10'])
  assert.deepEqual(chatTimeLabels([{createdAt:'invalid'}, ...messages], today).slice(0,2), ['', '昨天 23:59'])
})

test('live timestamps are recovered from valid ISO and millisecond fields', () => {
  const at = stamp(2026,11,22,9,53), iso = new Date(at).toISOString()
  for (const fields of [{createdAt:iso},{sendTime:String(at)},{send_time:at},{createdAt:'bad',sendTime:at}])
    assert.equal(messageTimeMs(fields),at)
  assert.equal(messageTimeMs({createdAt:iso,sendTime:at+10000}),at)
  assert.equal(messageTimeMs({}),0)
})
