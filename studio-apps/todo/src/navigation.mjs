// Keep route names, project names and task data independent of display text.
const languages = {
  'zh-CN': {
    tabs: { today:'今日', calendar:'日程', habits:'习惯', inbox:'收集箱', review:'回顾', tree:'任务树', board:'看板' },
    graph:'依赖图', views:'待办视图', projectViews:'项目视图', projects:'项目', newProject:'新建项目',
    all:'全部', ordinary:'普通事项', filter:'按一级任务筛选', back:'返回', newTask:'新任务', newHabit:'新建习惯',
    ticket:'今日小票', openTicket:'打开今日小票', closeTicket:'关闭今日小票', running:'专注计时中',
    ready:'只看无阻塞任务', completed:'项完成', sort:'按优先级、截止日期排序',
    readOnly:'只读', saving:'正在保存…', returning:'正在保存，完成后返回…', failed:'未保存', retry:'重试保存', discard:'放弃本页修改',
    dismiss:'关闭提醒', remind:'日程提醒', permission:'请先点击 Studio 顶栏的铃铛，允许本次会话提醒。', preview:'预览模式不发送提醒。',
    focus:'仅在本页获得焦点时提醒。', missed:'Studio 未显示提醒，请查看日程。', start:'现在开始',
    periods:{ day:'今天', week:'本周', month:'本月' }, previous:'上一个时段', next:'下一个时段', range:'日程范围', allDay:'全天'
  },
  en: {
    tabs: { today:'Today', calendar:'Schedule', habits:'Habits', inbox:'Inbox', review:'Review', tree:'Task tree', board:'Board' },
    graph:'Dependencies', views:'Todo views', projectViews:'Project views', projects:'Projects', newProject:'New project',
    all:'All', ordinary:'Other tasks', filter:'Filter by top-level task', back:'Back to ', newTask:'New task', newHabit:'New habit',
    ticket:'Today’s ticket', openTicket:'Open today’s ticket', closeTicket:'Close today’s ticket', running:'Focus timer running',
    ready:'Unblocked only', completed:'complete', sort:'By priority and due date',
    readOnly:'Read only', saving:'Saving…', returning:'Saving before returning…', failed:'Unsaved', retry:'Retry save', discard:'Discard edits',
    dismiss:'Dismiss reminder', remind:'Schedule reminders', permission:'Use the Studio bell to allow reminders for this session.', preview:'Reminders are off in previews.',
    focus:'Only while this page has focus.', missed:'Studio could not show a reminder. Check your schedule.', start:'Starting now',
    periods:{ day:'Today', week:'This week', month:'This month' }, previous:'Previous period', next:'Next period', range:'Date range', allDay:'All day'
  },
  ja: {
    tabs: { today:'今日', calendar:'予定', habits:'習慣', inbox:'受信箱', review:'振り返り', tree:'タスクツリー', board:'ボード' },
    graph:'依存関係', views:'Todo ビュー', projectViews:'プロジェクト表示', projects:'プロジェクト', newProject:'プロジェクトを追加',
    all:'すべて', ordinary:'その他のタスク', filter:'親タスクで絞り込む', back:'戻る · ', newTask:'タスクを追加', newHabit:'習慣を追加',
    ticket:'今日のチケット', openTicket:'今日のチケットを開く', closeTicket:'今日のチケットを閉じる', running:'集中タイマー作動中',
    ready:'着手可能のみ', completed:'件完了', sort:'優先度と期限順',
    readOnly:'読み取り専用', saving:'保存中…', returning:'保存して戻ります…', failed:'未保存', retry:'保存を再試行', discard:'編集を破棄',
    dismiss:'通知を閉じる', remind:'予定の通知', permission:'Studio のベルでこのセッションの通知を許可してください。', preview:'プレビューでは通知されません。',
    focus:'このページにフォーカスがある間だけ通知します。', missed:'通知を表示できませんでした。予定を確認してください。', start:'開始時刻です',
    periods:{ day:'今日', week:'今週', month:'今月' }, previous:'前の期間', next:'次の期間', range:'表示期間', allDay:'終日'
  },
  ko: {
    tabs: { today:'오늘', calendar:'일정', habits:'습관', inbox:'받은 편지함', review:'회고', tree:'작업 트리', board:'보드' },
    graph:'의존 관계', views:'할 일 보기', projectViews:'프로젝트 보기', projects:'프로젝트', newProject:'새 프로젝트',
    all:'전체', ordinary:'기타 작업', filter:'최상위 작업으로 필터링', back:'돌아가기 · ', newTask:'새 작업', newHabit:'새 습관',
    ticket:'오늘의 티켓', openTicket:'오늘의 티켓 열기', closeTicket:'오늘의 티켓 닫기', running:'집중 타이머 실행 중',
    ready:'시작 가능한 작업만', completed:'완료', sort:'우선순위 및 마감일순',
    readOnly:'읽기 전용', saving:'저장 중…', returning:'저장 후 돌아가는 중…', failed:'저장되지 않음', retry:'저장 재시도', discard:'편집 취소',
    dismiss:'알림 닫기', remind:'일정 알림', permission:'Studio 상단의 종을 눌러 이번 세션의 알림을 허용하세요.', preview:'미리보기에서는 알림이 꺼져 있습니다.',
    focus:'이 페이지에 포커스가 있을 때만 알립니다.', missed:'알림을 표시하지 못했습니다. 일정을 확인하세요.', start:'지금 시작',
    periods:{ day:'오늘', week:'이번 주', month:'이번 달' }, previous:'이전 기간', next:'다음 기간', range:'표시 기간', allDay:'종일'
  }
}

export function navigation(locale) {
  const lang = Object.hasOwn(languages, locale) ? locale : 'en'
  const copy = languages[lang]
  return { ...copy, lang, labels: { ...copy.tabs, graph:copy.graph, next:copy.tabs.tree } }
}

export function dateHeading(date, locale) {
  return new Intl.DateTimeFormat(navigation(locale).lang, {
    month:'short', day:'numeric', weekday:'long'
  }).format(date)
}
