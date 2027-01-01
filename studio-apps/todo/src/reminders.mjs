import { dayKey, minute, clock } from './planner.mjs'
import { navigation } from './navigation.mjs'

// Only a slot starting in this local minute is eligible. Focus, timer and
// visibility events may coincide. Never replay a missed minute after sleep.
export function createReminders(notify) {
  const attempted = new Set()
  let day
  return async function check({ events, now, locale, enabled, foreground }) {
    if (!enabled || !foreground) return
    const date = dayKey(now)
    if (day !== date) {
      day = date
      attempted.clear()
    }
    const time = minute(now)
    if (attempted.has(time)) return
    const due = events.filter(item => item.day === day && item.start === time && !item.task.done)
    if (!due.length) return
    attempted.add(time)
    const title = due[0].task.title.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/gu, ' ').trim()
    const short = title.length > 130 ? title.slice(0, 129).replace(/[\ud800-\udbff]$/, '') + '…' : title
    const count = due.length > 1 ? ' +' + (due.length - 1) : ''
    const message = navigation(locale).start + ' · ' + clock(time) + ' · ' + short + count
    try {
      return await notify(message) === true
    } catch {
      return false
    }
  }
}
