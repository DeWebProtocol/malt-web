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

function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith('0000') &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day
}

// The app owns its schema. It computes inherited priorities and progress
// from one complete snapshot of records on each read and edit.
export function validateTodo(value) {
  if (!Array.isArray(value?.lists) || !value.lists.length || value.lists.length > maxLists ||
      !Array.isArray(value.tasks) || value.tasks.length > maxTasks) {
    throw new Error('每个应用支持 1–50 个清单，最多 500 个任务节点。')
  }
  const lists = value.lists.map(({ id, name }) => {
    if (!validId(id) || !text(name, 40)) throw new Error('清单数据无效。')
    return { id, name }
  })
  const ids = new Set(lists.map(l => l.id))
  if (ids.size !== lists.length || new Set(lists.map(l => l.name)).size !== lists.length) {
    throw new Error('清单重复。')
  }
  const tasks = value.tasks.map(({ id, listId, parentId, title, description, priority, dueDate, completed, order }) => {
    if (!validId(id) || !ids.has(listId) || !(parentId === null || validId(parentId)) ||
        !text(title, 140) || typeof description !== 'string' || description.length > 2000 ||
        ![0, 1, 2, 3, 'inherit'].includes(priority) || (!parentId && priority === 'inherit') ||
        !(dueDate === null || validDay(dueDate)) || typeof completed !== 'boolean' ||
        !Number.isSafeInteger(order) || order < 0) throw new Error('任务数据无效。')
    return { id, listId, parentId, title, description, priority, dueDate, completed, order }
  }).sort((a,b) => a.order - b.order || a.id.localeCompare(b.id))
  buildTree(tasks)
  return { lists, tasks }
}

export function buildTree(tasks) {
  const nodes = new Map(tasks.map(t => [t.id, { ...t, children: [] }]))
  if (nodes.size !== tasks.length) throw new Error('任务 ID 重复。')
  const roots = []
  for (const t of nodes.values()) {
    if (t.parentId === null) roots.push(t)
    else {
      const parent = nodes.get(t.parentId)
      if (!parent || parent.listId !== t.listId) throw new Error('找不到同一清单内的上级任务。')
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
  }
  for (const root of roots) walk(root, [], 0)
  if (visited !== tasks.length) throw new Error('不能把任务移到自己的下级。')
  const next = leaves.filter(t => !t.done).sort((a, b) =>
    (a.effective || 4) - (b.effective || 4) || (a.dueDate || 'z').localeCompare(b.dueDate || 'z'))
  return { roots, nodes, leaves, next }
}

export function eligibleParents(tree, t) {
  return [...tree.nodes.values()].filter(p =>
    p.listId === t.listId && p.id !== t.id && !p.path.includes(t.id) &&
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

export function moveTask(state, id, parentId) {
  const tree = buildTree(state.tasks)
  const task = tree.nodes.get(id)
  const parent = tree.nodes.get(parentId)
  if (!task) throw new Error('找不到要移动的任务。')
  if (parentId === task.parentId) return state
  if (parentId !== null && !parent) throw new Error('找不到目标任务。')
  if (parent && (parent.id === id || parent.path.includes(id))) throw new Error('不能移到自己或自己的子任务下。')
  if (parent && parent.path.length + 1 + task.height > maxDepth) throw new Error('任务最多支持五层。')
  const listId = parent?.listId ?? task.listId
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
