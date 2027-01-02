import { stamp } from './planner.mjs'
import { boardTasks } from './board.mjs'
import { inboxOf, workViews } from './daily.mjs'
import { buildTree } from './model.mjs'
import { projectScope } from './projects.mjs'

function select(state, project) {
  const work = workViews(buildTree(state.tasks), inboxOf(state).id)
  if (!work.projects.roots.some(t => t.id === project)) throw new Error('请选择一个有效的根任务。')
  return projectScope(work, project)
}

function eligible(tree, id) {
  const task = tree.leaves.find(t => t.id === id)
  if (!task || task.done || task.blockers.length || task.ticketFocus?.start ||
      task.deferred > stamp(new Date()) || ['waiting', 'review'].includes(task.stage)) throw new Error('该任务当前不可完成。')
  return task
}

// Only the local adapter sees the installation lock and raw records. Titles
// are untrusted display data. Never include notes, tickets or other projects.
export function projectReport(state, project, complete) {
  const tree = select(state, project)
  const groups = boardTasks(tree)
  const tasks = []
  function visit(t) {
    tasks.push({ id:t.id, parentId:t.parentId, title:t.title, priority:t.effective,
      completed:t.done, inProgress:t.inProgress, finished:t.finished, total:t.total,
      blockers:t.blockers, stage:t.stage ?? 'ready' })
    t.children.forEach(visit)
  }
  tree.roots.forEach(visit)
  const local = new Set(tasks.map(t => t.id))
  for (const task of tasks) {
    task.externalBlockers = task.blockers.filter(id => !local.has(id)).length
    task.blockers = task.blockers.filter(id => local.has(id))
  }
  const total = tree.leaves.length
  const completed = tree.leaves.filter(t => t.done).length
  const inProgress = tree.leaves.filter(t => t.inProgress).length
  const cards = Object.fromEntries(['todo','doing','done'].map(k => [k, groups[k].map(t => t.id)]))
  const report = { project, leaves:{ total, completed, inProgress, pending:total-completed-inProgress },
    cards, tasks, blocked:tasks.filter(t => t.blockers.length || t.externalBlockers).map(t => ({id:t.id, by:t.blockers,
      ...(t.externalBlockers ? {external:t.externalBlockers} : {})})) }
  if (complete !== undefined) eligible(tree, complete)
  return report
}

// A proposal is a navigation aid. It never calls save or toggles completion.
// The user checks the task in Studio and uses its normal completion action.
export function reviewTask(state, root, proposal) {
  const fields = ['action','app','bucket_id','expected','project','request','root','task']
  if (!root || !proposal || Object.keys(proposal).sort().join('|') !== fields.join('|') ||
      proposal.action !== 'complete' || proposal.app !== 'studio.todo' || proposal.expected !== false ||
      proposal.root !== root || typeof proposal.bucket_id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(proposal.bucket_id) ||
      typeof proposal.request !== 'string' || !/^[a-f0-9-]{36}$/.test(proposal.request)) {
    throw new Error('提案格式有误，或数据已更新。请重新生成提案。')
  }
  return eligible(select(state, proposal.project), proposal.task)
}
