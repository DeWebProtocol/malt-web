import { test } from 'node:test'
import assert from 'node:assert/strict'
import { navigation, dateHeading } from '../src/navigation.mjs'
import { createReminders } from '../src/reminders.mjs'

const now = new Date(2027, 0, 1, 9, 30)
const event = (title, start = 570, done = false) => ({ day:'2027-01-01', start, task:{ title, done } })
const request = { now, locale:'en', enabled:true, foreground:true,
  events:[event('Done', 570, true),event('Past', 569),event('Meet\nSam'),event('Plan'),event('Future', 571)] }

test('one focused reminder per minute, grouping unfinished tasks without replay', async () => {
  const messages = []
  const check = createReminders(async text => { messages.push(text); return true })
  await check({ ...request, enabled:false })
  await check({ ...request, foreground:false })
  assert.deepEqual(messages, [])
  await Promise.all([check(request), check(request)])
  assert.deepEqual(messages, ['Starting now · 09:30 · Meet Sam +1'])
  await check({ ...request, locale:'ja' })
  await check({ ...request, now:new Date(2027, 0, 1, 9, 32) })
  assert.equal(messages.length, 1)
  await check({ ...request, now:new Date(2027, 0, 2, 9, 30), events:[{ ...event('Next day'), day:'2027-01-02' }] })
  assert.equal(messages.at(-1), 'Starting now · 09:30 · Next day')
})

test('a refused or interrupted notification is reported once with no leaked adapter error', async () => {
  for (const behavior of [() => false, () => { throw new Error('disconnected') }]) {
    const check = createReminders(behavior)
    assert.equal(await check(request), false)
    assert.equal(await check(request), undefined)
  }
})

test('navigation and reminder copy follow the selected language without changing task content', async () => {
  const events = [event('🌲'.repeat(120))]
  const original = structuredClone(events)
  for (const [locale, tab] of [['en','Task tree'], ['zh-CN','任务树'], ['ja','タスクツリー'], ['ko','작업 트리']]) {
    const text = navigation(locale)
    assert.equal(text.tabs.tree, tab)
    assert.equal(text.labels.next, tab)
    assert.deepEqual(Object.keys(text.tabs), ['today','calendar','habits','inbox','review','tree','board'])
    assert.equal(dateHeading(now,locale), new Intl.DateTimeFormat(locale, { month:'short', day:'numeric', weekday:'long' }).format(now))
    let notice
    await createReminders(message => { notice = message; return true })({ ...request, events, locale })
    assert.ok(notice.startsWith(text.start))
    assert.ok(notice.length <= 180 && notice.isWellFormed())
    assert.deepEqual(events, original)
  }
  assert.equal(navigation('unsupported').lang, 'en')
})
