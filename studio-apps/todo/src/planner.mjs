// All times are floating local calendar times, like dueDate. No clock or SDK
// access in the projections so clients can replay them against a fixed snapshot.
export function dayKey(date) {
  return [String(date.getFullYear()).padStart(4,'0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}
const pad = n => String(n).padStart(2, '0')
export const clock = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60)
export const minute = date => date.getHours() * 60 + date.getMinutes()
export const stamp = date => dayKey(date) + 'T' + clock(minute(date))
export const parseClock = time => Number(time.slice(0,2)) * 60 + Number(time.slice(3))
export function shift(day, n) {
  const date = new Date(day + 'T12:00')
  date.setDate(date.getDate() + n)
  return dayKey(date)
}
export function dateLabel(date, today, format) {
  if (date === today) return '今天'
  if (date === shift(today,1)) return '明天'
  const sameYear = date.slice(0,4) === today.slice(0,4)
  if (format) return format(date, {year:sameYear ? undefined : 'numeric',month:'numeric',day:'numeric'})
  return sameYear ? date.slice(5).replace('-', '/') : date
}
export function addMinutes(now, n) {
  return stamp(new Date(+now + n * 60000))
}

export function agenda(tree, day) {
  return [...tree.nodes.values()].flatMap(task =>
    (task.slots ?? []).filter(slot => slot.day === day).map(slot => ({ ...slot, task })))
    .sort((a,b) => a.start - b.start || b.duration - a.duration)
}

// Group overlapping intervals, then reuse lanes that have already ended.
export function layout(events, minHeight = 0) {
  const result = []
  let group = [], ends = []
  for (const e of events) {
    if (ends.every(end => end <= e.start)) {
      group = []
      ends = []
    }
    let col = ends.findIndex(end => end <= e.start)
    if (col < 0) col = ends.length
    ends[col] = e.start + Math.max(e.duration, minHeight)
    const item = { ...e, col }
    group.push(item)
    result.push(item)
    item.width = ends.length
    if (col === ends.length - 1 && group[0].width !== ends.length) {
      for (const row of group) row.width = ends.length
    }
  }
  return result
}

export function checkAt(t) {
  return t.followUp || t.expected || ''
}

export function estimate(t) {
  if (t.stage === 'waiting') return 5
  if (t.stage === 'review') return 15
  if (t.minutes) return t.minutes
  if (t.energy === 'deep' || /撰写|编写|论文|设计|重构|调研|架构|分析/.test(t.title)) return 60
  return /回复|确认|预约|提交|发送|缴费|打电话/.test(t.title) ? 10 : 25
}

export function project(tree, now, energy = 'normal', simple = null) {
  const day = dayKey(now), time = minute(now), at = stamp(now)
  const events = agenda(tree, day)
  const open = tree.leaves.filter(t => !t.done)
  const waiting = open.filter(t => t.stage === 'review' || t.stage === 'waiting')
    .sort((a,b) => (a.stage === 'review' ? '' : checkAt(a) || 'z').localeCompare(b.stage === 'review' ? '' : checkAt(b) || 'z'))
  const active = events.filter(e => !e.task.done && e.start <= time && e.start + e.duration > time)
  const nextEvent = events.find(e => !e.task.done && e.start > time)
  const gap = (nextEvent?.start ?? 1440) - time
  const picks = []
  for (const t of open) {
    if (t.blockers.length || (t.stage !== 'review' && t.deferred > at)) continue
    const follow = t.stage === 'waiting'
    if (follow && (!checkAt(t) || checkAt(t) > at)) continue
    const review = t.stage === 'review'
    const chain = [...t.path, t.id]
    const current = active.some(e => chain.includes(e.task.id))
    const scheduled = events.some(e => chain.includes(e.task.id))
    const due = chain.map(id => tree.nodes.get(id).dueDate).filter(Boolean).sort()[0]
    const urgent = due && due <= day
    const selected = (t.today || [...t.path].reverse().map(id=>tree.nodes.get(id).today).find(Boolean)) === day
    if (!review && !follow && t.today > day && !t.slots?.some(s=>s.day===day)) continue
    if (!current && !urgent && !review && !follow && !selected && !t.inProgress && chain.some(id =>
      tree.nodes.get(id).slots?.some(s => s.day > day || (s.day === day && s.start > time)))) continue
    const duration = estimate(t)
    const deep = !follow && !review && (t.energy === 'deep' || (t.energy !== 'light' && duration >= 50))
    const reason = []
    let score = 0
    function boost(points, label) { score += points; reason.push(label) }
    if (t.ticketFocus?.day === day && t.ticketFocus.start) boost(4000,'正在专注')
    if (simple && !simple.includes(t) && !current && !scheduled && !urgent &&
        !selected && !t.inProgress && !follow && !review) continue
    if (current) boost(2000, '正在排期内')
    if (follow) boost(400, '到了跟进时间')
    if (review) boost(350, '结果待验收')
    if (urgent) boost(260, due < day ? '已逾期' : '今天截止')
    if (t.inProgress) boost(180, '进行中，可继续')
    if (selected) boost(130, '今日重点')
    if (scheduled && !current) boost(70, '今日有安排')
    if (t.effective === 1) boost(120, '高优先级')
    if (t.effective === 2) score += 45
    if (duration > gap && !current) boost(-520, '空档不足，可先做一小步')
    if (deep && energy === 'low') boost(-250, '需要专注')
    else if (deep && gap >= duration && !current) boost(80, '有连续专注时间')
    if (!reason.length) reason.push(duration <= 15 ? '可快速处理' : '前置条件已满足')
    picks.push({ task: t, score, duration, current, reason: reason.join(' · '), action: follow ? '跟进' : review ? '验收' : '执行' })
  }
  picks.sort((a,b) => b.score - a.score || (a.task.dueDate || 'z').localeCompare(b.task.dueDate || 'z') || a.task.order - b.task.order)
  const today = tree.leaves.filter(t => {
    if (t.done) return t.completedOn === day
    if (t.today===day || t.dueDate===day || t.slots?.some(s=>s.day===day) || t.stage==='review' ||
        (t.stage==='waiting' && checkAt(t) && checkAt(t)<=at)) return true
    if (t.today>day) return false
    return t.inProgress || t.path.some(id=>{
      const parent = tree.nodes.get(id)
      return parent.today===day || parent.dueDate===day || parent.slots?.some(s=>s.day===day)
    })
  })
  return { events, today, waiting, picks, gap, nextEvent, day }
}
