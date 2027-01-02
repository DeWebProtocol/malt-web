import assert from 'node:assert/strict'
import test from 'node:test'
import { taskLabel } from '../src/task-text.mjs'
import { columns } from '../src/board.mjs'

test('board and detail actions follow the host language without changing the model', () => {
  for (const [locale, labels, complete] of [
    ['en', ['To do','In progress','Done'], 'Mark complete'],
    ['zh-CN', ['待办','进行中','已完成'], '标记完成'],
    ['ja', ['未着手','進行中','完了'], '完了にする'],
    ['ko', ['할 일','진행 중','완료'], '완료로 표시']
  ]) {
    assert.deepEqual(columns.map(c => taskLabel(locale, c.name)), labels)
    assert.equal(taskLabel(locale, '标记完成'), complete)
    assert.equal(taskLabel(locale, '未翻译'), '未翻译')
  }
  assert.equal(taskLabel('en', '已更新「{n}」', '标记完成 $&'), 'Updated “标记完成 $&”')
})
