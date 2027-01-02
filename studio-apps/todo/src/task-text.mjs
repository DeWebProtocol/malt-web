import { inject, provide } from 'vue'
import { interpolate } from './interpolate.mjs'
import { scheduleText, ticketText, validationText, interactionText } from './workflow-text.mjs'
import { everyday, inboxOf, taskKind } from './daily.mjs'

export const translations = {
  ...scheduleText, ...ticketText, ...validationText, ...interactionText,
  '版本已变化。请先复制草稿，再取消编辑并放弃本页修改。': [
    'The version changed. Copy your draft, cancel editing, then discard the changes on this page.',
    'バージョンが変わりました。下書きをコピーして編集をキャンセルし、このページの変更を破棄してください。',
    '버전이 변경되었습니다. 초안을 복사하고 편집을 취소한 다음 이 페이지의 변경 사항을 버리세요.'
  ],
  '版本已变化。请先复制要保留的内容，再放弃本页修改。': [
    'The version changed. Copy anything you want to keep before discarding edits.',
    'バージョンが変わりました。必要な内容をコピーしてから変更を破棄してください。',
    '버전이 변경되었습니다. 변경 사항을 버리기 전에 보관할 내용을 복사하세요.'
  ],
  '习惯': ['habit', '習慣', '습관'],
  '验收': ['Review', '確認', '검토'],
  '待办': ['To do', '未着手', '할 일'],
  '进行中': ['In progress', '進行中', '진행 중'],
  '已完成': ['Done', '完了', '완료'],
  '任务详情': ['Task details', 'タスクの詳細', '작업 상세'],
  '任务树': ['Task tree', 'タスクツリー', '작업 트리'],
  '普通事项': ['Other tasks', 'その他のタスク', '일반 작업'],
  '任务名称': ['Task name', 'タスク名', '작업 이름'],
  '标记完成': ['Mark complete', '完了にする', '완료로 표시'],
  '移回待办': ['Move to To do', '未着手に戻す', '할 일로 이동'],
  '开始执行': ['Start task', '開始する', '작업 시작'],
  '✓ 已完成 · 重新打开': ['✓ Completed · Reopen', '✓ 完了済み · 再開', '✓ 완료됨 · 다시 열기'],
  '验收通过': ['Approve', '承認する', '승인'],
  '项完成': ['complete', '件完了', '개 완료'],
  '跟进': ['Follow up', 'フォローアップ', '후속 확인'],
  '收到结果': ['Result received', '結果を受領', '결과 받음'],
  '✓ 前置已完成': ['✓ Prerequisite complete', '✓ 前提タスク完了', '✓ 선행 작업 완료'],
  '等待前置任务': ['Blocked by prerequisite', '前提タスク待ち', '선행 작업 대기 중'],
  '等待结果': ['Waiting for results', '結果待ち', '결과 대기 중'],
  '待验收': ['In review', '確認待ち', '검토 중'],
  '截止': ['Due', '期限', '마감'],
  '暂无正文': ['No notes yet', 'メモはありません', '메모 없음'],
  '子任务': ['Subtasks', 'サブタスク', '하위 작업'],
  '拆出验收任务': ['Add review task', '確認タスクを追加', '검토 작업 추가'],
  '添加子任务': ['Add subtask', 'サブタスクを追加', '하위 작업 추가'],
  '删除': ['Delete', '削除', '삭제'],
  '收集箱事项': ['inbox item', '受信トレイの項目', '수신함 항목'],
  '任务': ['task', 'タスク', '작업'],
  '尚未保存的修改也会丢失。': ['Unsaved changes will also be lost.', '未保存の変更も失われます。', '저장하지 않은 변경 사항도 사라집니다.'],
  '删除后可在底部提示中恢复。': ['Use Undo at the bottom to restore it.', '削除後は下部の表示から元に戻せます。', '삭제 후 하단에서 실행 취소할 수 있습니다.'],
  '同时删除 {n} 个子任务。': ['This also deletes {n} subtasks.', 'サブタスクも {n} 件削除します。', '하위 작업 {n}개도 삭제됩니다.'],
  '删除{n}？': ['Delete this {n}?', '{n}を削除しますか？', '{n} 삭제할까요?'],
  '暂时无法删除': ['Cannot delete yet', 'まだ削除できません', '아직 삭제할 수 없음'],
  '以下任务依赖这项任务或它的子任务，请先解除依赖。': ['Remove the following dependencies on this task or its subtasks first.', 'このタスクまたはサブタスクへの以下の依存関係を先に解除してください。', '이 작업 또는 하위 작업에 대한 다음 의존 관계를 먼저 해제하세요.'],
  '返回编辑': ['Back to editing', '編集に戻る', '편집으로 돌아가기'],
  '确认删除': ['Confirm deletion', '削除を確定', '삭제 확인'],
  '每行一个任务': ['One task per line', '1 行に 1 タスク', '한 줄에 작업 하나'],
  '每行一项，可粘贴多行。例如「检查手机登录 p1」': ['Add or paste tasks, one per line. Example “Check mobile login p1”', '1 行に 1 件ずつ入力または貼り付けます。例「スマホのログイン確認 p1」', '한 줄에 하나씩 입력하거나 붙여 넣으세요. 예시 “모바일 로그인 확인 p1”'],
  'Markdown 正文': ['Markdown notes', 'Markdown メモ', 'Markdown 메모'],
  '继续编辑': ['Resume editing', '編集に戻る', '편집 계속'],
  '预览': ['Preview', 'プレビュー', '미리 보기'],
  '用 Markdown 记录目标、思路和进展…': ['Write your goals, ideas and progress in Markdown…', '目標やアイデア、進捗を Markdown で記録…', 'Markdown으로 목표, 아이디어, 진행 상황 기록…'],
  '拆分后归入项目': ['Project for subtasks', 'サブタスクのプロジェクト', '하위 작업 프로젝트'],
  '新建项目': ['New project', '新規プロジェクト', '새 프로젝트'],
  '项目名称': ['Project name', 'プロジェクト名', '프로젝트 이름'],
  '创建项目': ['Create project', 'プロジェクトを作成', '프로젝트 만들기'],
  '任务归属': ['Location', '保存先', '위치'],
  '归属项目': ['Project', 'プロジェクト', '프로젝트'],
  '未指定项目': ['No project', 'プロジェクト未指定', '프로젝트 없음'],
  '收集箱 · 待分类': ['Inbox · Unsorted', '受信トレイ · 未分類', '수신함 · 미분류'],
  '上级任务': ['Parent task', '親タスク', '상위 작업'],
  '选择上级（可选）': ['Choose a parent (optional)', '親タスクを選択（任意）', '상위 작업 선택(선택 사항)'],
  '顶层任务': ['Top-level task', '最上位のタスク', '최상위 작업'],
  '优先级': ['Priority', '優先度', '우선순위'],
  '跟随上级': ['Inherit', '親から継承', '상위 작업과 동일'],
  '未设': ['None', '未設定', '미설정'],
  'P1 高': ['P1 High', 'P1 高', 'P1 높음'],
  'P2 中': ['P2 Medium', 'P2 中', 'P2 보통'],
  'P3 低': ['P3 Low', 'P3 低', 'P3 낮음'],
  '执行日期': ['Scheduled for', '予定日', '예정일'],
  '截止日期': ['Due date', '期限日', '마감일'],
  '排期、等待或前置任务': ['Schedule, waiting and dependencies', '予定、待機、依存関係', '일정, 대기 및 선행 작업'],
  '取消修改': ['Cancel editing', '編集をキャンセル', '편집 취소'],
  '取消': ['Cancel', 'キャンセル', '취소'],
  '保存': ['Save', '保存', '저장'],
  '添加': ['Add', '追加', '추가'],
  '编辑任务': ['Edit task', 'タスクを編集', '작업 편집'],
  '拆分「{n}」': ['Split “{n}”', '「{n}」を分割', '“{n}” 나누기'],
  '添加任务': ['Add task', 'タスクを追加', '작업 추가'],
  '请填写任务名称。': ['Enter a task name.', 'タスク名を入力してください。', '작업 이름을 입력하세요.'],
  '请先完成前置任务。': ['Complete the prerequisites first.', '前提タスクを先に完了してください。', '선행 작업을 먼저 완료하세요.'],
  '今天': ['Today', '今日', '오늘'],
  '明天': ['Tomorrow', '明日', '내일'],
  '下周一': ['Next Monday', '次の月曜日', '다음 월요일'],
  '选择日期': ['Choose a date', '日付を選択', '날짜 선택'],
  '清除日期': ['Clear date', '日付をクリア', '날짜 지우기'],
  '上一年': ['Previous year', '前年', '이전 연도'],
  '下一年': ['Next year', '翌年', '다음 연도'],
  '上个月': ['Previous month', '前月', '이전 달'],
  '下个月': ['Next month', '翌月', '다음 달'],
  '整卡移动': ['Move the entire card', 'カード全体を移動', '카드 전체 이동'],
  '保留 {n} 项受限任务': ['Leave {n} restricted tasks in place', '制限のある {n} 件は移動しません', '제한된 작업 {n}개는 유지'],
  '请先处理前置、等待或验收任务': ['Resolve blocked, waiting or review tasks first', '前提、待機、確認待ちのタスクを先に処理してください', '선행, 대기 또는 검토 중인 작업을 먼저 처리하세요'],
  '完成': ['Complete', '完了', '완료'],
  '完成进度': ['Progress', '進捗', '진행률'],
  '移动': ['Move', '移動', '이동'],
  '重新打开': ['Reopen', '再開', '다시 열기'],
  '折叠': ['Collapse', '折りたたむ', '접기'],
  '展开': ['Expand', '展開', '펼치기'],
  '放到这里': ['Drop here', 'ここにドロップ', '여기에 놓기'],
  '暂无{n}任务': ['No tasks in “{n}” yet', '「{n}」にタスクはありません', '“{n}”에 작업이 없습니다'],
  '已移至{n}': ['Moved to {n}', '{n}に移動しました', '{n}로 이동함'],
  '跳过 {n} 项': ['Skipped {n}', '{n} 件をスキップ', '{n}개 건너뜀'],
  '拖到其他任务上可设为子任务': ['Drag a task onto another to make it a subtask', '別のタスクにドラッグしてサブタスクにします', '다른 작업으로 끌어 하위 작업을 만드세요'],
  '关闭拖动提示': ['Dismiss drag tip', 'ドラッグのヒントを閉じる', '끌기 도움말 닫기'],
  '拖到这里移至项目顶层': ['Drop here to move to the project root', 'ここにドロップして最上位に移動', '여기에 놓아 최상위로 이동'],
  '含 {n} 项 P1': ['{n} P1 tasks', 'P1 が {n} 件', 'P1 작업 {n}개'],
  '逾期': ['Overdue', '期限切れ', '기한 초과'],
  '拆分': ['Split', '分割', '나누기'],
  '5 层': ['5 levels', '5 階層', '5단계'],
  '暂无可推进的任务': ['No actionable tasks', '今すぐ進められるタスクはありません', '진행 가능한 작업 없음'],
  '项目是空的，添加第一项任务吧。': ['Add the first task to this project.', '最初のタスクを追加しましょう。', '프로젝트에 첫 작업을 추가하세요.'],
  '撤销': ['Undo', '元に戻す', '실행 취소'],
  '恢复删除': ['Restore', '復元', '복원'],
  '关闭操作提示': ['Dismiss action', '通知を閉じる', '알림 닫기'],
  '已更新「{n}」': ['Updated “{n}”', '「{n}」を更新しました', '“{n}” 업데이트됨'],
  '查看': ['View', '表示', '보기'],
  '本地预览': ['Local preview', 'ローカルプレビュー', '로컬 미리 보기'],
}

// Use only UI literals as keys. User titles are inserted after lookup.
export function taskLabel(locale, key, value) {
  const row = Object.hasOwn(translations,key) ? translations[key] : null
  const column = locale === 'ko' ? 2 : locale === 'ja' ? 1 : 0
  const label = locale === 'zh-CN' || !row ? key : row[column] || row[0] || key
  return interpolate(label,value)
}

// SDK messages may be in the gateway's language or include internal details.
// Retain known local validation keys, and render SDK failures by stable code.
export function errorKey(err, fallback) {
  if (Object.hasOwn(validationText,err?.message)) return err.message
  switch (err?.code) {
    case 'BUSY': return '当前无法保存，请稍后重试。'
    case 'DISCONNECTED': return 'Studio 已断开。请重新打开应用并检查保存的版本。'
    case 'INVALID_CHANGE': return '请检查任务格式后重试。'
    case 'LIMIT_EXCEEDED': return '内容超过限制，请减少单次修改的记录数。'
    case 'READ_ONLY': return '当前为只读，本页修改尚未保存。'
    case 'STALE_SNAPSHOT': return '任务版本已变化。'
    default: return fallback
  }
}

// Preserve project names even when they happen to match a translation key.
export function listName(list, tr) {
  if (list.id === everyday) return tr('普通事项')
  if (list.id === 'inbox') return tr('收集箱')
  return list.name
}

// Old tickets store the project caption, not the list ID. Translate an
// application category only when the rows still identify that category.
// Keep archived names verbatim if a record moved or can no longer be resolved.
export function ticketProjects(ticket, state, tree, tr) {
  const inbox = inboxOf(state).id
  const names = new Map()
  for (const { project, id } of ticket.rows) {
    if (project !== '普通事项' && project !== '项目任务') continue
    const task = tree.nodes.get(id)
    const category = task && (taskKind(task,inbox) === 'simple' ? '普通事项' :
      task.listId === inbox ? '项目任务' : null)
    if (project !== category) names.set(project,project)
    else if (!names.has(project)) names.set(project,tr(project))
  }
  return names
}

const current = Symbol('task language')
export function provideTaskText(language) {
  provide(current, language)
  return (key, value) => taskLabel(language(), key, value)
}

export function useTaskText() {
  const language = inject(current, () => 'zh-CN')
  return (key, value) => taskLabel(language(), key, value)
}

const formats = new Map()

// The model stores local calendar days and 24-hour wall times. Do not parse
// them as UTC instants or adjust the clock across daylight saving changes.
export function taskDate(locale, value, options = {year:'numeric',month:'short',day:'numeric'}) {
  if (!value) return ''
  const key = locale + JSON.stringify(options)
  if (!formats.has(key)) formats.set(key,new Intl.DateTimeFormat(locale,options))
  const [day, time] = value.split('T')
  const date = formats.get(key).format(new Date(day + 'T12:00:00'))
  return time ? date+' '+time : date
}

export function useTaskDate(language = inject(current, () => 'zh-CN')) {
  return (day, options) => taskDate(language(),day,options)
}
