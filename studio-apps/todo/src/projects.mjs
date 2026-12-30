// Root IDs, not list IDs, identify the same branch on every surface.
// Keep the full node map so the graph can still follow external dependencies.
export const ordinary = ':simple'

export function projectOptions(roots, lists) {
  const names = new Map(lists.map(l=>[l.id,l.name]))
  const count = new Map()
  for (const t of roots) count.set(t.title,(count.get(t.title) || 0)+1)
  return roots.map(t=>{
    const list = names.get(t.listId)
    const label = count.get(t.title)>1 ? t.title+' · '+list : t.title
    return { id:t.id, title:t.title, label, list, listId:t.listId, done:t.done,
      available:!['waiting','review'].includes(t.stage) }
  })
}

export function projectScope(work, id) {
  const { board, simple, projects } = work
  if (!id) return board
  const roots = id===ordinary ? board.roots.filter(t=>simple.includes(t)) : projects.roots.filter(t=>t.id===id)
  const selected = new Set(roots.map(t=>t.id))
  const leaves = board.leaves.filter(t=>selected.has(t.path[0] ?? t.id))
  return { ...board, roots, leaves }
}

export const commands = [
  { key:'n', kind:'simple', label:'普通事项', icon:'todo' },
  { key:'p', kind:'project', label:'选择项目任务', icon:'tasks' },
  { key:'c', kind:'inbox', label:'放入收集箱', icon:'inbox' },
  { key:'t', kind:'time', label:'设置起止时间', icon:'now' },
  { key:'d', kind:'date', label:'选择日期', icon:'calendar' },
  { key:'h', kind:'habit', label:'新建习惯', icon:'habits' }
]

export function shortcut(value) {
  const match = /^\/([a-z])(?:\s+|$)/i.exec(value)
  const command = match && commands.find(c=>c.key===match[1].toLowerCase())
  return command ? { kind:command.kind, title:value.slice(match[0].length) } : null
}
