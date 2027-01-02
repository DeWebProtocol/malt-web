// Translate only known first-party strings. Reviewers of submissions always
// see the publisher's original text. Neither the lock nor its digest changes.
const description = [
  'Break goals into tasks, follow dependencies, arrange your schedule and review work that needs a decision.',
  '打开就知道现在做什么。用任务树与依赖图拆解目标，拖动日程，跟进等待与验收。',
  '目標をタスクに分け、依存関係を確認。予定をドラッグして調整し、返答待ちや確認待ちの作業を追跡できます。',
  '목표를 작업으로 나누고 의존 관계를 확인하세요. 일정을 끌어서 조정하고 응답과 검토가 필요한 작업을 추적할 수 있습니다.'
]
const notes = [[
  'Habits, daily tickets, scheduling and search now follow your language. Review a proposed task completion on a separate Studio device.',
  '习惯、小票、排期和搜索现已支持四种语言。可在独立的 Studio 设备上审批单项任务完成提案。',
  '習慣、日次チケット、日程、検索を4言語で利用できます。別の端末の Studio でタスク1件の完了提案を承認できます。',
  '습관, 일일 티켓, 일정 및 검색이 네 가지 언어를 지원합니다. 별도의 Studio 기기에서 작업 하나의 완료 제안을 승인할 수 있습니다.'
],[
  'Schedule tasks directly from Today. Choose a day across months and select or enter times and durations. Press the backtick or · for quick capture, / for commands and /p to select a project and keep typing.',
  '今日任务可直接排期。日期支持快捷选日和跨月选择，时间可点选时段、时长或直接输入。按反引号或中文间隔号（·）打开快速记录，输入 / 选择命令。用 /p 选完项目后可继续输入。',
  '今日のタスクから直接日程を設定できます。月をまたぐ日付、時間帯、所要時間を選択または入力できます。バッククォートか「·」でクイック入力、/ でコマンドを選択。/p でプロジェクトを選んで入力を続けられます。',
  '오늘의 작업에서 바로 일정을 설정하세요. 다른 달의 날짜를 고르고 시간대와 소요 시간을 선택하거나 입력할 수 있습니다. 백틱이나 · 키로 빠른 기록을 열고 / 로 명령을 선택하세요. /p 로 프로젝트를 선택한 후 계속 입력할 수 있습니다.'
]]
const tags = {
  planning:['Planning','规划','計画','계획'],
  productivity:['Productivity','效率','仕事効率化','생산성']
}
const local = (row,language) => row[['en','zh-CN','ja','ko'].indexOf(language)] || row[0]
export const tagLabel = (key,language) => Object.hasOwn(tags,key) ? local(tags[key],language) : key
export const searchTerms = (manifest,publisher,tagIds) => [
  ...(manifest.id === 'studio.todo' && publisher === 'studio' && manifest.description === description[1]
    ? description : []),
  ...tagIds.flatMap(tag=>Object.hasOwn(tags,tag) ? tags[tag] : [])
]
export function listingText(release,language) {
  const manifest = release.pkg?.manifest ?? release.manifest
  const firstParty = release.publisherId === 'studio' && manifest.id === 'studio.todo'
  const change = firstParty && notes.find(n=>n[1] === release.releaseNotes)
  return {
    description:firstParty && manifest.description === description[1] ? local(description,language) : manifest.description,
    releaseNotes:change ? local(change,language) : release.releaseNotes
  }
}
