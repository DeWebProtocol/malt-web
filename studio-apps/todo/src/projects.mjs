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

export function shortcut(value) {
  const match = /^\/([np])(?:\s+|$)/i.exec(value)
  return match && { kind:match[1].toLowerCase()==='n' ? 'simple' : 'project', title:value.slice(match[0].length) }
}
