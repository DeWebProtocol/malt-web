import { calendarDay, validateTodo } from './model.mjs'

export function sampleTodo(tr = key => key) {
  const task = (id, title, listId, parentId, priority, day, completed = false) => ({
    id, title:tr(title), listId, parentId, priority, completed,
    order: Number(id), description: '', dueDate: day == null ? null : calendarDay(day)
  })
  return validateTodo({
    lists: [{ id: 'inbox', name: '收集箱' }, { id: 'release', name: tr('版本发布') }, { id: 'web', name: tr('官网') }],
    tasks: [
      task('1', '发布 Studio 新版本', 'release', null, 2, 4),
      task('2', '完善登录流程', 'release', '1', 'inherit', 1),
      task('3', '更新登录页文案', 'release', '2', 'inherit', null, true),
      task('4', '验证手机登录', 'release', '2', 1, 0),
      task('5', '测试窄屏布局', 'release', '1', 'inherit', 1),
      task('6', '整理发布说明', 'release', '1', 3, 2),
      task('7', '更新官网', 'web', null, 3, 3),
      task('8', '修正下载链接', 'web', '7', 1, 1),
      task('9', '替换首页截图', 'web', '7', 'inherit', 2),
      task('10', '收集团队反馈', 'inbox', null, 0)
    ]
  })
}
