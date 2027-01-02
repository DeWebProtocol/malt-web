import { clock, dayKey, layout, parseClock, shift } from './planner.mjs'
import { interpolate } from './interpolate.mjs'

export function endTime(slot) {
  return clock((slot.start + slot.duration) % 1440)
}

// A compact keyboard entry such as 930 is the local clock time 09:30.
export function clockInput(text) {
  const match = /^(\d{1,2})(?:[:：]?(\d{2}))?$/.exec(text.trim())
  if (!match || Number(match[1])>23 || Number(match[2])>59) return ''
  return clock(Number(match[1])*60 + Number(match[2] ?? 0))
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

const weekdays = ['一','二','三','四','五','六','日']
export function scheduleLabel(h, tr = interpolate) {
  const s = h.schedule
  if (!s) return tr('未设时间 · 点击安排')
  const days = s.days.length===7 ? tr('每天') : s.days.join()==='1,2,3,4,5' ? tr('工作日') :
    tr('每周{n}',s.days.map(d => tr(weekdays[d-1])).join(tr('、')))
  return days+' · '+clock(s.start)+'–'+endTime(s)
}

export function shiftMonth(day, delta) {
  const date = new Date(day+'T12:00')
  const target = date.getMonth()+delta
  date.setMonth(target,1)
  if (date.getFullYear()<1 || date.getFullYear()>9999) return day
  const {first,count} = calendarPeriod(dayKey(date),'month')
  return shift(first,Math.min(count,Number(day.slice(8)))-1)
}

export function calendarPeriod(day, period) {
  const date = new Date(day+'T12:00')
  const weekday = (date.getDay()+6)%7
  if (period==='month') {
    date.setDate(1)
    const first = dayKey(date)
    const offset = (date.getDay()+6)%7
    date.setMonth(date.getMonth()+1,0)
    return { first, offset, count:date.getDate() }
  }
  if (period==='week') return { first:shift(day,-weekday), count:7 }
  return { first:day, count:1 }
}

// All visible days share the same scale, including hit testing and drag offsets.
export function timeline(events, height, fullDay) {
  let start = 0, end = 1440
  if (!fullDay) {
    const first = events.reduce((min,s)=>Math.min(min,s.start),1440)
    const last = events.reduce((max,s)=>Math.max(max,s.start+s.duration),0)
    start = events.length ? Math.max(0,Math.floor((first-15)/60)*60) : 480
    end = events.length ? Math.min(1440,Math.ceil((last+15)/60)*60) : 1200
    // Give a single short event some context and room for nearby edits.
    if (end-start < 180) {
      start = Math.max(0,Math.min(1260,Math.floor((first+last-180)/120)*60))
      end = start+180
    }
  }
  const px = height/(end-start)
  const step = Math.ceil(24/(px*60))*60
  const ticks = []
  for (let m=start; m===start || (end-m)*px>=23; m+=step) ticks.push(m)
  const y = minute => (minute-start)*px
  const at = offset => Math.max(start,Math.min(end,Math.round((start+offset/px)/5)*5))
  return { start,end,px,height,ticks,y,at }
}

export function calendarBlocks(events, axis) {
  // Reserve two readable lines even for five-minute tasks. Pack collisions
  // using the actual painted bounds without changing the saved times.
  const boxes = events.map(slot=>{
    const height = Math.max(42,axis.px*slot.duration)
    return { slot, start:Math.min(axis.y(slot.start),axis.height-height), duration:height }
  }).sort((a,b)=>a.start-b.start)
  return layout(boxes).map(({slot,start,duration,col,width})=>({
    ...slot, top:start, height:duration-2, col, width
  }))
}
