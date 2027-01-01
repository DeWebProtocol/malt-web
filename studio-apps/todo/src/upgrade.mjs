import { readTodo } from './records.mjs'

globalThis.migrate = (draft, from, to) => {
  if (from !== 1 || to !== 2) throw new Error('不支持此版本。')
  readTodo(draft)
}
