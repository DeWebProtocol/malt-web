import { clock, parseClock } from './planner.mjs'

export function endTime(slot) {
  return clock((slot.start + slot.duration) % 1440)
}

export function timeRange(start, end) {
  if (!start || !end) throw new Error('请选择开始和结束时间。')
  const first = parseClock(start)
  const last = end === '00:00' ? 1440 : parseClock(end)
  if (!(first >= 0 && first < last && last <= 1440)) throw new Error('结束时间应晚于开始时间，最晚可选次日零点。')
  return { start:first, duration:last-first }
}

export function rangeBetween(day, anchor, cursor) {
  const start = Math.min(anchor,cursor,1435)
  const duration = Math.abs(anchor-cursor) || Math.min(30,1440-start)
  return {day,start,duration}
}

export function repeats(habit, day) {
  const rule = habit.schedule
  return !!rule && day >= rule.from && rule.days.includes(new Date(day+'T12:00').getDay() || 7)
}

export function habitEvents(habits, day) {
  return habits.filter(h=>repeats(h,day)).map(h => ({
    day, id:'habit:'+h.id, habit:h, start:h.schedule.start, duration:h.schedule.duration,
    task:{ id:'habit:'+h.id, title:h.name, done:h.dates.includes(day) }
  }))
}

export function scheduleLabel(h) {
  const s = h.schedule
  if (!s) return '未设时间 · 点击安排'
  const days = s.days.length===7 ? '每天' : s.days.join()==='1,2,3,4,5' ? '工作日' :
    '每周'+s.days.map(d=>' 一二三四五六日'[d]).join('、')
  return days+' · '+clock(s.start)+'–'+endTime(s)
}
