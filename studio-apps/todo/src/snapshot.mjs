import { readTodo } from './records.mjs'

export const hintPath = 'ui/tree-drag.json'

// Keep every model input, including all history pages. A filtered task tree
// does not contain enough information to compute safe deletions on save.
export async function readSnapshot(data, root) {
  const result = await data.query({
    root,
    paths: ['lists.json', 'habits.json', hintPath],
    subtrees: [
      { prefix: 'tasks/', depth: 3 },
      { prefix: 'tickets/', depth: 3 }
    ]
  })
  if (result.root !== root) throw new Error('任务版本已变化。')
  const records = Object.fromEntries(result.items.map(({ path, value }) => [path, value]))
  return { state: readTodo(records), hint: Object.hasOwn(records, hintPath) }
}
