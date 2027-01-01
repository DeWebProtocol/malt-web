export const maxDepth = 5
export const maxTasks = 500
export const maxLists = 50
export const priorities = ['未设', 'P1 高', 'P2 中', 'P3 低']
const uuid = () => crypto.randomUUID()

export function calendarDay(offset = 0) {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id)
}

function text(value, max) {
  return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max
}

export function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith('0000') &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day
}

// The app owns its schema. It computes inherited priorities and progress
// from one complete snapshot of records on each read and edit.
export function validateTodo(value) {
  if (!Array.isArray(value?.lists) || !value.lists.length || value.lists.length > maxLists ||
      !Array.isArray(value.tasks) || value.tasks.length > maxTasks) {
    throw new Error('含收集箱在内最多支持 50 个项目、500 个任务节点。')
  }
  const lists = value.lists.map(({ id, name }) => {
    if (!validId(id) || !text(name, 40)) throw new Error('项目数据无效。')
    return { id, name }
  })
  const ids = new Set(lists.map(l => l.id))
  if (ids.size !== lists.length || new Set(lists.map(l => l.name)).size !== lists.length) {
    throw new Error('项目重复。')
  }
  const tasks = value.tasks.map(task => {
    const { id, listId, parentId, title, description, priority, dueDate, completed, order } = task
    if (!validId(id) || !ids.has(listId) || !(parentId === null || validId(parentId)) ||
        !text(title, 140) || typeof description !== 'string' || description.length > 2000 ||
        ![0, 1, 2, 3, 'inherit'].includes(priority) || (!parentId && priority === 'inherit') ||
        !(dueDate === null || validDay(dueDate)) || typeof completed !== 'boolean' ||
        (task.doing !== undefined && typeof task.doing !== 'boolean') ||
        (task.onBoard !== undefined && typeof task.onBoard !== 'boolean') ||
        !Number.isSafeInteger(order) || order < 0) throw new Error('任务数据无效。')
    const { slots = [], dependsOn = [], minutes = 0, energy = 'auto', stage = 'ready',
      waitingFor = '', expected = '', followUp = '', today = '', deferred = '' } = task
    const timer = task.ticketFocus
    if (task.todayOrder !== undefined && (!Number.isSafeInteger(task.todayOrder) || task.todayOrder < 0) ||
        timer !== undefined && (!validDay(timer?.day) || !Number.isSafeInteger(timer.elapsed) || timer.elapsed < 0 ||
          !Number.isSafeInteger(timer.start) || timer.start < 0)) throw new Error('今日小票记录无效。')
    if (!Array.isArray(slots) || slots.length > 48 ||
        slots.some(s => !validId(s?.id) || !validDay(s.day) || !Number.isInteger(s.start) || s.start < 0 ||
          !Number.isInteger(s.duration) || s.duration < 1 || s.start + s.duration > 1440) ||
        new Set(slots.map(s => s.id)).size !== slots.length) throw new Error('时段无效。请在同一天内安排，单任务最多 48 段。')
    if (!Array.isArray(dependsOn) || dependsOn.length > 50 || !dependsOn.every(validId) ||
        new Set(dependsOn).size !== dependsOn.length) throw new Error('前置任务无效，最多 50 项。')
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440 ||
        !['auto','light','deep'].includes(energy) || !['ready','waiting','review'].includes(stage) ||
        typeof waitingFor !== 'string' || waitingFor.length > 140 ||
        [expected, followUp, deferred].some(v => v !== '' && (typeof v !== 'string' ||
          !validDay(v.slice(0,10)) || !/^.{10}T([01]\d|2[0-3]):[0-5]\d$/.test(v))) ||
        (task.completedOn !== undefined && !validDay(task.completedOn)) ||
        (today !== '' && !validDay(today))) throw new Error('请检查预计用时、状态和跟进时间。')
    return { ...task }
  }).sort((a,b) => a.order - b.order || a.id.localeCompare(b.id))
  buildTree(tasks)
  const { habits = [] } = value
  if (!Array.isArray(habits) || habits.some(h => !validId(h?.id) || !text(h.name,50) ||
      !Number.isInteger(h.goal) || h.goal < 1 || h.goal > 7 || !Array.isArray(h.dates) ||
      !h.dates.every(validDay) || new Set(h.dates).size !== h.dates.length) ||
      new Set(habits.map(h => h.id)).size !== habits.length) throw new Error('请检查习惯名称、每周目标及打卡日期。')
  if (new Set(habits.map(h => h.name)).size !== habits.length) throw new Error('习惯名称重复。')
  for (const { schedule:s, goal } of habits) {
    if (s === undefined) continue
    if (!validDay(s?.from) || !Array.isArray(s.days) || s.days.length!==goal || new Set(s.days).size!==goal ||
        !s.days.every(d=>Number.isInteger(d) && d>=1 && d<=7) ||
        !Number.isInteger(s.start) || s.start<0 || !Number.isInteger(s.duration) || s.duration<1 ||
        s.start+s.duration>1440) throw new Error('请检查习惯的重复日期和时间。')
  }
  if (new TextEncoder().encode(JSON.stringify(habits)).length > 65536) throw new Error('习惯记录已满，无法继续添加。')
  const { tickets = [] } = value
  const statuses = ['open','done','waiting','review','moved','extra','unknown']
  if (!Array.isArray(tickets) || tickets.some((t,i) => !validDay(t?.day) || (i && tickets[i-1].day >= t.day) ||
      (t.sealed !== undefined && typeof t.sealed !== 'boolean') ||
      (t.timeZone !== undefined && !text(t.timeZone,128)) ||
      (t.branches !== undefined && (!Array.isArray(t.branches) || t.branches.some(b =>
        !validId(b?.branch) || !(b.parentId===null || validId(b.parentId)) || !text(b.name,140) || typeof b.done!=='boolean'))) ||
      !Number.isFinite(t.focus) || t.focus < 0 || typeof t.interrupted !== 'boolean' || typeof t.partial !== 'boolean' ||
      !Array.isArray(t.rows) || t.rows.some(r => !validId(r?.id) || !text(r.title,140) || !text(r.project,40) ||
        (r.parentId!=null && !validId(r.parentId)) || !statuses.includes(r.status)) ||
      !Array.isArray(t.habits) || t.habits.some(h => !validId(h?.id) || !text(h.name,50) || typeof h.checked !== 'boolean'))) {
    throw new Error('历史小票记录无效。')
  }
  return { lists, tasks, habits, tickets }
}

export function buildTree(tasks) {
  const nodes = new Map(tasks.map(t => [t.id, { ...t, children: [] }]))
  if (nodes.size !== tasks.length) throw new Error('任务 ID 重复。')
  const roots = []
  for (const t of nodes.values()) {
    if (t.parentId === null) roots.push(t)
    else {
      const parent = nodes.get(t.parentId)
      if (!parent || parent.listId !== t.listId) throw new Error('找不到同一项目内的上级任务。')
      parent.children.push(t)
    }
  }
  let visited = 0
  const leaves = []
  function walk(t, ancestors, inherited) {
    if (ancestors.length >= maxDepth) throw new Error('任务最多支持五层。')
    visited++
    t.path = ancestors
    t.effective = t.priority === 'inherit' ? inherited : t.priority
    t.height = 1
    t.total = 0
    t.finished = 0
    t.urgent = 0
    if (!t.children.length) {
      leaves.push(t)
      t.total = 1
      t.finished = Number(t.completed)
      t.urgent = Number(!t.completed && t.effective === 1)
    }
    for (const child of t.children) {
      walk(child, [...ancestors, t.id], t.effective)
      t.total += child.total
      t.finished += child.finished
      t.urgent += child.urgent
      t.height = Math.max(t.height, 1 + child.height)
    }
    t.done = t.finished === t.total
    t.inProgress = t.children.length ? !t.done && (t.children.some(child => child.inProgress) ||
      (t.doing ?? (t.finished > 0)))
      : !t.done && !!t.doing && (t.stage ?? 'ready') === 'ready'
  }
  for (const root of roots) walk(root, [], 0)
  if (visited !== tasks.length) throw new Error('不能把任务移到自己的下级。')
  // A parent requires all its leaves. Each leaf inherits every ancestor's
  // prerequisites. Validate both kinds of edges together before projecting.
  const visiting = new Set(), checked = new Set()
  function check(t) {
    if (checked.has(t)) return
    if (visiting.has(t)) throw new Error('任务之间不能循环依赖。')
    visiting.add(t)
    t.children.forEach(check)
    for (const id of t.prerequisites) {
      if (!nodes.has(id)) throw new Error('找不到前置任务，请先解除依赖。')
      check(nodes.get(id))
    }
    visiting.delete(t)
    checked.add(t)
  }
  for (const t of nodes.values()) {
    t.prerequisites = [...new Set([...t.path, t.id].flatMap(id => nodes.get(id).dependsOn ?? []))]
    t.blockers = t.prerequisites.filter(id => !nodes.get(id)?.done)
    if (t.children.length && ['waiting','review'].includes(t.stage)) throw new Error('请先恢复执行，再拆分等待或待验收的任务。')
  }
  nodes.forEach(check)
  const next = leaves.filter(t => !t.done && !t.blockers.length && t.stage !== 'waiting').sort((a, b) =>
    (a.effective || 4) - (b.effective || 4) || (a.dueDate || 'z').localeCompare(b.dueDate || 'z'))
  return { roots, nodes, leaves, next }
}

export function eligibleParents(tree, t) {
  return [...tree.nodes.values()].filter(p =>
    p.listId === t.listId && p.id !== t.id && !p.path.includes(t.id) &&
    (!['waiting','review'].includes(p.stage) || p.id === t.parentId) &&
    p.path.length + 1 + t.height <= maxDepth)
}

export function addTasks(state, draft) {
  const { listId, parentId, priority, dueDate } = draft
  const lines = draft.title.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (!lines.length) throw new Error('请输入任务名称。')
  const order = Math.max(0, ...state.tasks.map(t => t.order)) + 1
  const tasks = lines.map((line, i) => {
    const suffix = line.match(/\s+p([123])$/i)
    const title = suffix ? line.slice(0, suffix.index).trim() : line
    if (title.length > 140) throw new Error('每项任务名称最多 140 字。')
    return { id: uuid(), title, listId, parentId, priority: suffix ? Number(suffix[1]) : priority,
      dueDate, description: '', completed: false, order: order + i }
  })
  return { ...state, tasks: [...state.tasks, ...tasks] }
}

export function editTask(state, id, patch) {
  return { ...state, tasks: state.tasks.map(t => t.id === id ? { ...t, ...patch } : t) }
}

export function moveTask(state, id, parentId, destination) {
  const tree = buildTree(state.tasks)
  const task = tree.nodes.get(id)
  const parent = tree.nodes.get(parentId)
  if (!task) throw new Error('找不到要移动的任务。')
  if (parentId === task.parentId && (!destination || destination === task.listId)) return state
  if (parentId !== null && !parent) throw new Error('找不到目标任务。')
  if (parent && (parent.id === id || parent.path.includes(id))) throw new Error('不能移到自己或自己的子任务下。')
  if (parent && parent.path.length + 1 + task.height > maxDepth) throw new Error('任务最多支持五层。')
  if (parent && destination && parent.listId !== destination) throw new Error('上级任务不在目标项目内。')
  const listId = parent?.listId ?? destination ?? task.listId
  const order = Math.max(0, ...state.tasks.map(node => node.order)) + 1
  return validateTodo({ ...state, tasks: state.tasks.map(node => {
    if (node.id === id) {
      const priority = !parent && node.priority === 'inherit' ? task.effective : node.priority
      return { ...node, parentId, listId, priority, order }
    }
    return listId !== task.listId && tree.nodes.get(node.id).path.includes(id) ? { ...node, listId } : node
  }) })
}

export function removeSubtree(state, id) {
  const { nodes } = buildTree(state.tasks)
  return { ...state, tasks: state.tasks.filter(t => t.id !== id && !nodes.get(t.id).path.includes(id)) }
}

export function addList(state, name) {
  return { ...state, lists: [...state.lists, { id: uuid(), name: name.trim() }] }
}
