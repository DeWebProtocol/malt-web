// A parent can be completed by many actions. It is shown once as context,
// never counted as one more action. Archived receipts need no live tree.
export function completedGroups(ticket) {
  const branches = new Map(ticket.branches?.map(b => [b.branch,b]))
  const groups = new Map()
  let count = 0
  for (const row of ticket.rows) {
    if (!['done','extra'].includes(row.status)) continue
    if (!groups.has(row.project)) groups.set(row.project,new Map())
    let children = groups.get(row.project)
    const path = []
    const seen = new Set()
    for (let id = row.parentId; branches.has(id) && !seen.has(id); id = branches.get(id).parentId) {
      seen.add(id)
      path.unshift(branches.get(id))
    }
    for (const b of path) {
      if (!children.has(b.branch)) children.set(b.branch,{...b,children:new Map()})
      children = children.get(b.branch).children
    }
    children.set('task:'+row.id,row)
    count++
  }
  const lines = []
  function visit(nodes, depth) {
    for (const node of nodes.values()) {
      const { children, ...item } = node
      lines.push({ ...item, depth })
      if (children) visit(children,depth+1)
    }
  }
  for (const [name,children] of groups) {
    if (children.size!==1 || children.values().next().value.name!==name) lines.push({ group:name })
    visit(children,0)
  }
  return { count, lines }
}
