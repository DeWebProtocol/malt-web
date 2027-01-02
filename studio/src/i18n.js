import { useSyncExternalStore } from 'react'
import administration from './i18n/administration.js'
import branches from './i18n/branches.js'
import files from './i18n/files.js'
import issues from './i18n/issues.js'
import obsidian from './i18n/obsidian.js'
import progress from './i18n/progress.js'

export const languages = { en: 'English', 'zh-CN': '简体中文', ja: '日本語', ko: '한국어' }
const columns = ['zh-CN', 'ja', 'ko']
const preference = 'studio.language'
const changed = 'studio-language'
let temporary

export function resolveLocale(selection, system = globalThis.navigator?.language) {
  if (Object.hasOwn(languages, selection)) return selection
  const primary = typeof system === 'string' ? system.toLowerCase().split(/[-_]/)[0] : ''
  if (primary === 'zh') return 'zh-CN'
  return primary === 'ja' || primary === 'ko' ? primary : 'en'
}

function readPreference() {
  if (temporary !== undefined) return temporary
  try {
    const saved = localStorage.getItem(preference)
    if (Object.hasOwn(languages, saved)) return saved
  } catch { /* Browser storage is optional. */ }
  return ''
}

export function setLanguage(value) {
  if (value !== '' && !Object.hasOwn(languages, value)) return
  try {
    if (value) localStorage.setItem(preference, value)
    else localStorage.removeItem(preference)
    temporary = undefined
  } catch { temporary = value }
  window.dispatchEvent(new Event(changed))
}

function subscribe(listener) {
  window.addEventListener(changed, listener)
  window.addEventListener('storage', listener)
  window.addEventListener('languagechange', listener)
  return () => {
    window.removeEventListener(changed, listener)
    window.removeEventListener('storage', listener)
    window.removeEventListener('languagechange', listener)
  }
}

export function locale() {
  return resolveLocale(readPreference())
}

export function usePreference() {
  return useSyncExternalStore(subscribe, readPreference)
}

export function useLocale() {
  return useSyncExternalStore(subscribe, locale)
}

export function translate(key, language = locale()) {
  const index = columns.indexOf(language)
  return index >= 0 && Object.hasOwn(messages, key) ? messages[key][index] || key : key
}

// Keep progress and confirmation messages as data until rendering. A language
// change must not restart a request, alter its parameters or translate a file name.
export function formatText(language, key, values) {
  if (Array.isArray(key)) return key.filter(Boolean).map(part => formatText(language, part)).join(' · ')
  if (key && typeof key === 'object') return formatText(language, key.key, key.values)
  const message = translate(key, language)
  // Interpolate once so a user-supplied name remains literal, including $ and braces.
  return values ? message.replace(/\{(\w+)\}/g, (token, name) =>
    Object.hasOwn(values, name) ? values[name] : token
  ) : message
}

export function useText() {
  const language = useLocale()
  return (key, values) => formatText(language, key, values)
}

// The English source string is the fallback. Columns follow the order above.
export const messages = {
  ...administration,
  ...branches,
  ...files,
  ...issues,
  ...obsidian,
  ...progress,
  "Manage your account, signing devices and sign-in methods.": ["管理账户、签名设备和登录方式。", "アカウント、署名デバイス、ログイン方法を管理します。", "계정, 서명 기기, 로그인 방법을 관리하세요."],
  "Close": ["关闭", "閉じる", "닫기"],
  "Account details": ["账户信息", "アカウント情報", "계정 정보"],
  "IPA writer performance": ["IPA 写入性能", "IPA 書き込み性能", "IPA 쓰기 성능"],
  "Auto (recommended)": ["自动（推荐）", "自動（推奨）", "자동(권장)"],
  "Direct · lowest memory": ["直接计算 · 内存占用最低", "直接計算 · メモリ使用量最小", "직접 계산 · 메모리 최소 사용"],
  "Compact · balanced": ["紧凑 · 平衡速度与内存", "コンパクト · バランス重視", "압축 · 성능과 메모리 균형"],
  "Fast · high-memory opt-in": ["快速 · 允许更高内存占用", "高速 · 大容量メモリを使用", "고속 · 메모리 추가 사용 허용"],
  "Fast is used only when the browser reports at least 8 GiB memory and 8 logical processors. IPA failures fall back to smaller IPA profiles, never to KZG.": ["仅当浏览器报告内存至少为 8 GiB 且有 8 个以上逻辑处理器时才启用快速模式。IPA 计算失败时会改用更省内存的 IPA 模式，不会切换到 KZG。", "ブラウザーが 8 GiB 以上のメモリと 8 個以上の論理プロセッサを検出した場合のみ高速モードを使います。IPA の計算が失敗すると、より省メモリの IPA 設定で再試行します。KZG には切り替えません。", "브라우저에서 메모리 8 GiB 이상과 논리 프로세서 8개 이상을 감지한 경우에만 고속 모드를 사용합니다. IPA 계산에 실패하면 메모리를 더 적게 쓰는 IPA 설정으로 다시 시도하며 KZG로 전환하지 않습니다."],
  "Plan": ["套餐", "プラン", "요금제"],
  "Change plan": ["更改套餐", "プランを変更", "요금제 변경"],
  "Storage used": ["已用存储空间", "使用済み容量", "사용 중인 저장 공간"],
  "Storage quota": ["存储配额", "ストレージ上限", "저장 공간 한도"],
  "Save profile": ["保存个人资料", "プロフィールを保存", "프로필 저장"],
  "Passkeys": ["通行密钥", "パスキー", "패스키"],
  "Keep another working sign-in method before removing a passkey. This does not remove keys used to sign commits or decrypt files.": ["移除通行密钥前，请确保仍能用其他方式登录。用于签署提交或解密文件的密钥会保留。", "パスキーを削除する前に、他の方法でログインできることを確認してください。コミットの署名やファイルの復号に使う鍵は残ります。", "패스키를 삭제하기 전에 다른 방법으로 로그인할 수 있는지 확인하세요. 커밋 서명이나 파일 복호화에 쓰는 키는 유지됩니다."],
  "Use your device screen lock, fingerprint, or security key for phishing-resistant sign-in.": ["使用设备锁屏验证、指纹或安全密钥登录，降低钓鱼风险。", "端末の画面ロック、指紋認証、セキュリティキーを使って、フィッシングに強いログインを実現できます。", "기기 화면 잠금, 지문 또는 보안 키로 로그인해 피싱 위험을 줄이세요."],
  "This device": ["此设备", "このデバイス", "이 기기"],
  "Passkey name": ["通行密钥名称", "パスキー名", "패스키 이름"],
  "Add passkey": ["添加通行密钥", "パスキーを追加", "패스키 추가"],
  "Passkeys require HTTPS and a browser with WebAuthn support.": ["通行密钥需要 HTTPS 和支持 WebAuthn 的浏览器。", "パスキーには HTTPS と WebAuthn 対応ブラウザーが必要です。", "패스키를 사용하려면 HTTPS와 WebAuthn을 지원하는 브라우저가 필요합니다."],
  "No passkeys registered yet.": ["尚未注册通行密钥。", "登録済みのパスキーはありません。", "등록된 패스키가 없습니다."],
  "Added": ["已添加", "追加", "추가됨"],
  "Last used": ["上次使用", "最終使用日時", "마지막 사용일"],
  "Passkey sign-in was cancelled": ["已取消通行密钥登录。", "パスキーでのログインをキャンセルしました。", "패스키 로그인을 취소했습니다."],
  "Passkey creation was cancelled": ["已取消创建通行密钥。", "パスキーの作成をキャンセルしました。", "패스키 생성을 취소했습니다."],
  "Passkeys require a secure browser and WebAuthn support": ["请在安全环境中使用支持 WebAuthn 的浏览器。", "安全な環境で WebAuthn 対応ブラウザーを使用してください。", "안전한 환경에서 WebAuthn 지원 브라우저를 사용하세요."],
  "Email or username and password are required": ["请输入邮箱或用户名及密码。", "メールアドレスまたはユーザー名と、パスワードを入力してください。", "이메일 또는 사용자 이름과 비밀번호를 입력하세요."],
  "Email, username, and password are required": ["请输入邮箱、用户名和密码。", "メールアドレス、ユーザー名、パスワードを入力してください。", "이메일, 사용자 이름, 비밀번호를 입력하세요."],
  "Google sign-in was cancelled.": ["已取消 Google 登录。", "Google ログインをキャンセルしました。", "Google 로그인을 취소했습니다."],
  "Google sign-in expired. Please try again.": ["Google 登录已过期，请重试。", "Google ログインの有効期限が切れました。もう一度お試しください。", "Google 로그인이 만료되었습니다. 다시 시도하세요."],
  "Sign in with your password or passkey first. Then choose Link Google account in Profile.": ["请先用密码或通行密钥登录，再到个人资料中选择关联 Google 账户。", "まずパスワードまたはパスキーでログインし、プロフィールで Google アカウントの連携を選んでください。", "먼저 비밀번호나 패스키로 로그인한 후 프로필에서 Google 계정 연결을 선택하세요."],
  "This Google account cannot be linked. Check the email in your MALT profile.": ["无法关联此 Google 账户。请检查 MALT 个人资料中的邮箱。", "この Google アカウントは連携できません。MALT のプロフィールでメールアドレスを確認してください。", "이 Google 계정을 연결할 수 없습니다. MALT 프로필의 이메일을 확인하세요."],
  "Too many sign-in attempts. Please try again later.": ["登录尝试次数过多，请稍后再试。", "ログイン試行回数が多すぎます。しばらくしてからお試しください。", "로그인 시도 횟수를 초과했습니다. 잠시 후 다시 시도하세요."],
  "Google sign-in failed. Please try again.": ["Google 登录失败，请重试。", "Google ログインに失敗しました。もう一度お試しください。", "Google 로그인에 실패했습니다. 다시 시도하세요."],

  "Key provider": ["密钥提供方", "鍵プロバイダー", "키 공급자"],
  "Your host manages signing with": ["宿主使用以下提供方管理签名", "ホストが管理する署名プロバイダー", "호스트에서 관리하는 서명 공급자"],
  "a custom provider": ["自定义提供方", "カスタムプロバイダー", "맞춤 공급자"],
  "Choose where this browser keeps your signing keys.": ["选择此浏览器保存签名密钥的位置。", "このブラウザーで署名鍵を保管する場所を選んでください。", "이 브라우저가 서명 키를 보관할 위치를 선택하세요."],
  "Recommended": ["推荐", "推奨", "권장"],
  "Keep keys separate from the Console.": ["将密钥与控制台分开保存。", "コンソールとは別に鍵を保管します。", "콘솔과 별도로 키를 보관합니다."],
  "Installation guide": ["安装指南", "インストール手順", "설치 안내"],
  "Developer preview": ["开发者预览版", "開発者向けプレビュー", "개발자 미리보기"],
  "Load unpacked": ["加载已解压的扩展程序", "パッケージ化されていない拡張機能を読み込む", "압축해제된 확장 프로그램 로드"],
  "Use MALT Extension": ["使用 MALT Extension", "MALT Extension を使用", "MALT Extension 사용"],
  "Selected": ["已选择", "選択中", "선택됨"],
  "Use extension": ["使用扩展", "拡張機能を使用", "확장 프로그램 사용"],
  "Built-in provider": ["内置提供方", "内蔵プロバイダー", "내장 공급자"],
  "Store keys in this browser. No installation needed.": ["密钥保存在此浏览器中，无需安装。", "このブラウザーに鍵を保存します。インストールは不要です。", "이 브라우저에 키를 저장합니다. 별도 설치가 필요 없습니다."],
  "Use built-in provider": ["使用内置提供方", "内蔵プロバイダーを使用", "내장 공급자 사용"],
  "Use built-in": ["使用内置", "内蔵を使用", "내장 기능 사용"],
  "Checking for MALT Extension…": ["正在检测 MALT Extension…", "MALT Extension を確認中…", "MALT Extension 확인 중…"],
  "MALT Extension detected.": ["已检测到 MALT Extension。", "MALT Extension を検出しました。", "MALT Extension을 찾았습니다."],
  "Could not reach MALT Extension.": ["无法连接 MALT Extension。", "MALT Extension に接続できません。", "MALT Extension에 연결할 수 없습니다."],
  "MALT Extension not detected.": ["未检测到 MALT Extension。", "MALT Extension が見つかりません。", "MALT Extension을 찾을 수 없습니다."],
  "Check again": ["重新检测", "再確認", "다시 확인"],
  "Finish pending writes before switching. Each provider has its own keys and app permissions. Encrypted Buckets always open in MALT Extension, regardless of this choice.": ["请等所有写入完成后再切换。各提供方的密钥和应用权限彼此独立。加密 Bucket 始终通过 MALT Extension 打开。", "書き込みが完了してから切り替えてください。鍵とアプリの権限はプロバイダーごとに異なります。暗号化された Bucket は常に MALT Extension で開きます。", "대기 중인 쓰기를 완료한 후 전환하세요. 각 공급자는 별도의 키와 앱 권한을 관리합니다. 암호화된 Bucket은 항상 MALT Extension에서 열립니다."],
  "Signing devices": ["签名设备", "署名デバイス", "서명 기기"],
  "Removing a label only hides its name. Revoke a login below to stop device access. Earlier signatures stay verifiable.": ["移除标签只会隐藏名称。要停用设备的登录凭据，请在下方撤销相应登录。已有签名仍可验证。", "ラベルを削除しても名前が非表示になるだけです。デバイスのアクセスを停止するには、下のログインを取り消してください。過去の署名は引き続き検証できます。", "라벨을 삭제하면 이름만 숨겨집니다. 기기 접근을 차단하려면 아래에서 해당 로그인을 취소하세요. 이전 서명은 계속 검증할 수 있습니다."],
  "This browser": ["此浏览器", "このブラウザー", "이 브라우저"],
  "Unnamed key": ["未命名密钥", "名前のない鍵", "이름 없는 키"],
  "Browser session": ["浏览器会话", "ブラウザーセッション", "브라우저 세션"],
  "API key": ["API 密钥", "API キー", "API 키"],
  "Device login": ["设备登录", "デバイスログイン", "기기 로그인"],
  "Bucket": ["存储桶", "バケット", "버킷"],
  "Gateway": ["网关", "ゲートウェイ", "게이트웨이"],
  "Labeled": ["已添加标签", "ラベルあり", "라벨 있음"],
  "No label": ["无标签", "ラベルなし", "라벨 없음"],
  "Last device": ["上次使用的设备", "直近のデバイス", "최근 사용 기기"],
  "Rename": ["重命名", "名前を変更", "이름 변경"],
  "Remove label": ["移除标签", "ラベルを削除", "라벨 삭제"],
  "Keys appear here when you push a commit.": ["推送提交后，签名密钥会显示在这里。", "コミットをプッシュすると、ここに署名鍵が表示されます。", "커밋을 푸시하면 여기에 서명 키가 표시됩니다."],
  "Public key": ["公钥", "公開鍵", "공개 키"],
  "Paste malt signing-key output or an Ed25519 public key": ["粘贴 malt signing-key 的输出或 Ed25519 公钥", "malt signing-key の出力または Ed25519 公開鍵を貼り付ける", "malt signing-key 출력 또는 Ed25519 공개 키 붙여넣기"],
  "Device label": ["设备标签", "デバイスのラベル", "기기 라벨"],
  "Work laptop": ["办公笔记本", "仕事用ノート PC", "업무용 노트북"],
  "Save label": ["保存标签", "ラベルを保存", "라벨 저장"],
  "Label a public key": ["为公钥添加标签", "公開鍵にラベルを付ける", "공개 키에 라벨 추가"],
  "Label this browser": ["为此浏览器添加标签", "このブラウザーにラベルを付ける", "이 브라우저에 라벨 추가"],
  "Device logins": ["设备登录", "デバイスのログイン", "기기 로그인"],
  "Revoking a login disables that credential. Earlier signed commits stay verifiable.": ["撤销登录会停用相应凭据，之前签署的提交仍可验证。", "ログインを取り消すと、その認証情報は無効になります。署名済みのコミットは引き続き検証できます。", "로그인을 취소하면 해당 인증 정보가 비활성화됩니다. 이전에 서명한 커밋은 계속 검증할 수 있습니다."],
  "Login ID": ["登录 ID", "ログイン ID", "로그인 ID"],
  "Revoked": ["撤销时间", "取り消し日時", "취소일"],
  "Confirm revocation": ["确认撤销", "取り消しを確定", "로그인 취소 확인"],
  "Revoke login": ["撤销登录", "ログインを取り消す", "로그인 취소"],
  "No device logins.": ["暂无设备登录记录。", "デバイスのログインはありません。", "기기 로그인 기록이 없습니다."],
  "Refresh devices": ["刷新设备列表", "デバイス一覧を更新", "기기 목록 새로고침"],
  "Device request timed out.": ["设备请求超时。", "デバイスへの要求がタイムアウトしました。", "기기 요청 시간이 초과되었습니다."],
  "The key fingerprint does not match the public key.": ["密钥指纹与公钥不匹配。", "鍵のフィンガープリントが公開鍵と一致しません。", "키 지문과 공개 키가 일치하지 않습니다."],
  "Paste an ssh-ed25519 or ed25519 public key.": ["请粘贴 ssh-ed25519 或 ed25519 公钥。", "ssh-ed25519 または ed25519 の公開鍵を貼り付けてください。", "ssh-ed25519 또는 ed25519 공개 키를 붙여넣으세요."],

  "Add label": ["添加标签", "ラベルを追加", "라벨 추가"],
  "Buckets": ["存储桶", "バケット", "버킷"],
  "Sort Buckets": ["Bucket 排序", "Bucket の並べ替え", "Bucket 정렬"],
  "Bucket view": ["Bucket 视图", "Bucket の表示方法", "Bucket 보기"],
  "Default": ["默认", "既定", "기본"],
  "Updated": ["最近更新", "更新日", "최근 업데이트"],
  "Name A–Z": ["名称升序", "名前順", "이름순"],
  "Most used": ["用量最多", "使用量順", "사용량순"],
  "List view": ["列表视图", "リスト表示", "목록 보기"],
  "Grid view": ["网格视图", "グリッド表示", "격자 보기"],
  "Name": ["名称", "名前", "이름"],
  "Access": ["权限", "権限", "권한"],
  "Storage": ["存储空间", "ストレージ", "저장 공간"],
  "Account quota only": ["仅受账户配额限制", "アカウント上限のみ", "계정 한도만 적용"],
  "Open in MALT Extension": ["用 MALT Extension 打开", "MALT Extension で開く", "MALT Extension에서 열기"],
  "Shared": ["共享", "共有", "공유"],
  "reader": ["只读", "閲覧者", "읽기"],
  "writer": ["读写", "編集者", "읽기 및 쓰기"],
  "owner": ["所有者", "所有者", "소유자"],
  "admin": ["管理员", "管理者", "관리자"],
  "Read only": ["只读", "読み取り専用", "읽기 전용"],
  "Archived": ["已归档", "アーカイブ済み", "보관됨"],
  "{used} of {limit}": ["{used} / {limit}", "{used} / {limit}", "{used} / {limit}"],
  "{used} used": ["已用 {used}", "{used} 使用中", "{used} 사용 중"],
  "{used} of {limit} used": ["已用 {used}，共 {limit}", "{limit} 中 {used} 使用中", "{limit} 중 {used} 사용 중"],
  "Open {name} in Files": ["在文件中打开 {name}", "ファイルで {name} を開く", "파일에서 {name} 열기"],
  "Open in Files": ["在文件中打开", "ファイルで開く", "파일에서 열기"],
  "Settings for {name}": ["{name} 的设置", "{name} の設定", "{name} 설정"],
  "Bucket settings": ["Bucket 设置", "Bucket 設定", "Bucket 설정"],
  "Settings": ["设置", "設定", "설정"],
  "No matching Buckets.": ["未找到匹配的 Bucket。", "一致する Bucket がありません。", "일치하는 Bucket이 없습니다."],
  "Clear search": ["清除搜索", "検索をクリア", "검색 지우기"],
  "Account storage summary": ["账户存储概览", "アカウントのストレージ概要", "계정 저장 공간 요약"],
  "Account storage": ["账户存储空间", "アカウントのストレージ", "계정 저장 공간"],
  "Buckets share your account storage by default. You can set a separate limit now or later.": ["所有 Bucket 默认共用账户存储空间。你可以现在或稍后单独设置上限。", "各 Bucket は既定でアカウントのストレージを共有します。個別の上限は後からでも設定できます。", "모든 Bucket은 기본적으로 계정 저장 공간을 공유합니다. 별도 한도는 지금 또는 나중에 설정할 수 있습니다."],
  "Bucket name": ["Bucket 名称", "Bucket 名", "Bucket 이름"],
  "Storage limit": ["存储上限", "容量上限", "저장 공간 한도"],
  "The account quota remains the overall storage limit across all Buckets.": ["所有 Bucket 的存储总量仍受账户配额限制。", "すべての Bucket の合計使用量にはアカウントの容量上限が適用されます。", "모든 Bucket의 총사용량에는 계정 저장 공간 한도가 적용됩니다."],
  "Layout": ["存储布局", "レイアウト", "저장 구조"],
  "Hierarchical": ["分层", "階層型", "계층형"],
  "Flat": ["扁平", "フラット", "평면형"],
  "Layout is locked. Only unused Buckets with no uploads or history can change layouts.": ["布局已锁定。只有从未上传文件且没有历史记录的空 Bucket 才能更改布局。", "レイアウトは固定されています。アップロードや履歴のない未使用の Bucket のみ変更できます。", "저장 구조가 잠겨 있습니다. 업로드나 기록이 없는 미사용 Bucket만 구조를 변경할 수 있습니다."],
  "Each folder stores its own files and subfolders.": ["每个文件夹分别存储其中的文件和子文件夹。", "各フォルダーにその中のファイルとサブフォルダーを格納します。", "각 폴더에 해당 파일과 하위 폴더를 저장합니다."],
  "One index stores the full path of every file and folder.": ["用一个索引保存所有文件和文件夹的完整路径。", "すべてのファイルとフォルダーのフルパスを 1 つの索引に格納します。", "하나의 색인에 모든 파일과 폴더의 전체 경로를 저장합니다."],
  "Create": ["创建", "作成", "만들기"],
  "Save settings": ["保存设置", "設定を保存", "설정 저장"],
  "Delete Bucket": ["删除 Bucket", "Bucket を削除", "Bucket 삭제"],
  "Delete Bucket?": ["删除此 Bucket？", "Bucket を削除しますか？", "Bucket을 삭제할까요?"],
  "Deleting…": ["正在删除…", "削除中…", "삭제 중…"],
  "Access ends immediately. Immutable history and account storage charges are retained.": ["访问权限将立即终止。不可变历史仍会保留并继续计入账户存储用量。", "直ちにアクセスできなくなります。変更できない履歴は保持され、アカウントの使用量に引き続き加算されます。", "접근 권한이 즉시 종료됩니다. 변경할 수 없는 기록은 보존되며 계속 계정 저장 공간에 포함됩니다."],
  "This cannot be restored in Studio.": ["无法通过 Studio 恢复。", "Studio では復元できません。", "Studio에서는 복원할 수 없습니다."],
  "Close delete Bucket confirmation": ["关闭删除 Bucket 确认框", "Bucket 削除の確認画面を閉じる", "Bucket 삭제 확인 창 닫기"],
  "The Bucket will disappear from your list and become inaccessible. Immutable history remains retained, so account storage is not reclaimed automatically.": ["此 Bucket 将从列表中移除，之后将无法访问。不可变历史会保留，账户存储空间不会自动释放。", "この Bucket は一覧から消え、アクセスできなくなります。変更できない履歴は保持されるため、アカウントの空き容量は自動的には増えません。", "이 Bucket은 목록에서 사라지고 접근할 수 없게 됩니다. 변경할 수 없는 기록이 보존되므로 계정 저장 공간은 자동으로 확보되지 않습니다."],
  "Enter the Bucket name to confirm": ["输入 Bucket 名称以确认", "確認のため Bucket 名を入力", "확인하려면 Bucket 이름을 입력하세요"],
  "No Buckets yet": ["还没有 Bucket", "Bucket がありません", "아직 Bucket이 없습니다"],
  "Install an app from the App Store or create a Bucket for files.": ["从应用商店安装应用，或创建一个 Bucket 保存文件。", "アプリストアからアプリをインストールするか、ファイル用の Bucket を作成してください。", "앱 스토어에서 앱을 설치하거나 파일을 저장할 Bucket을 만드세요."],
  "Shared access changed. Refresh the list before opening.": ["共享权限已变化，请刷新列表后再打开。", "共有権限が変更されました。一覧を更新してから開いてください。", "공유 권한이 변경되었습니다. 목록을 새로고침한 후 여세요."],
  "Shared access could not be confirmed. Refresh the list before reopening.": ["无法确认共享权限，请刷新列表后再打开。", "共有権限を確認できませんでした。一覧を更新してから開き直してください。", "공유 권한을 확인할 수 없습니다. 목록을 새로고침한 후 다시 여세요."],
  "The previously selected Bucket is archived and can no longer be opened.": ["此前选择的 Bucket 已归档，无法再打开。", "選択していた Bucket はアーカイブされているため、開けません。", "이전에 선택한 Bucket은 보관되어 더 이상 열 수 없습니다."],
  "The previously selected Bucket is no longer available.": ["此前选择的 Bucket 已不可用。", "選択していた Bucket は利用できなくなりました。", "이전에 선택한 Bucket을 더 이상 사용할 수 없습니다."],
  "Open encrypted Buckets in MALT Extension.": ["请在 MALT Extension 中打开加密 Bucket。", "暗号化された Bucket は MALT Extension で開いてください。", "암호화된 Bucket은 MALT Extension에서 여세요."],
  "This Bucket can no longer change layouts. Refresh the Bucket list and try again.": ["此 Bucket 已无法更改布局。请刷新列表后重试。", "この Bucket のレイアウトは変更できなくなりました。一覧を更新してから再試行してください。", "이 Bucket의 저장 구조를 더 이상 변경할 수 없습니다. 목록을 새로고침한 후 다시 시도하세요."],

  "Your session changed. Sign in again.": ["登录账户已变化，请重新登录。","アカウントが変わりました。再度ログインしてください。","계정이 변경되었습니다. 다시 로그인하세요."],
  "This account does not have permission.": ["当前账户没有操作权限。","このアカウントには権限がありません。","이 계정에는 권한이 없습니다."],
  "This feature or resource is unavailable on this Gateway.": ["此网关上无法使用该功能或资源。","このゲートウェイでは機能またはリソースを利用できません。","이 게이트웨이에서 기능이나 리소스를 사용할 수 없습니다."],
  "The request conflicts with the current account or Bucket. Refresh before trying again.": ["账户或桶的状态与请求冲突。请刷新后重试。","アカウントまたは Bucket の状態が変わりました。更新して再試行してください。","계정 또는 버킷 상태가 변경되었습니다. 새로 고친 후 다시 시도하세요."],
  "Check the details and try again.": ["请检查填写的内容并重试。","入力を確認して再試行してください。","입력 내용을 확인한 후 다시 시도하세요."],
  "Could not confirm the result. Refresh before trying again.": ["未能确认操作结果。请先刷新再重试。","結果を確認できませんでした。更新後に再試行してください。","결과를 확인할 수 없습니다. 새로 고친 후 다시 시도하세요."],
  "No invitations or members yet.": ["尚未邀请任何成员。","招待もメンバーもありません。","초대나 멤버가 없습니다."],
  "No pending invitations.": ["没有待处理邀请。","保留中の招待はありません。","대기 중인 초대가 없습니다."],
  "Confirm removal": ["确认移除","削除を確定","삭제 확인"],
  "Confirm withdrawal": ["确认撤回","招待の撤回を確定","초대 철회 확인"],
  "Make reader": ["改为只读","閲覧者に変更","읽기로 변경"],
  "Make writer": ["允许读写","編集者に変更","읽기 및 쓰기 허용"],
  "Confirm reader": ["确认改为只读","閲覧者に確定","읽기 확인"],
  "Confirm writer": ["确认允许读写","編集者に確定","읽기 및 쓰기 확인"],
  "Member": ["成员","メンバー","멤버"],
  "Expires": ["到期","期限","만료"],
  "From their Profile": ["在对方个人资料中查看","相手のプロフィールから取得","상대방의 프로필에서 확인"],
  "Weekly status report": ["每周进度报告","週次レポート","주간 보고서"],
  "A new handle belongs to your tenant. Retiring a name permanently prevents reuse.": ["新前缀将归你的租户所有。名称停用后永久不可复用。","新しいハンドルはテナントに属します。廃止した名前は永久に再利用できません。","새 핸들은 테넌트에 속합니다. 폐기한 이름은 영구적으로 재사용할 수 없습니다."],
  "Use handle/slug with lowercase letters, digits and interior hyphens.": ["请使用“前缀/短名”格式，仅限小写字母、数字和中间短横线。","小文字、数字、途中のハイフンで handle/slug を入力してください。","소문자, 숫자, 내부 하이픈을 사용하여 handle/slug 형식으로 입력하세요."],
  "No matching accessible Bucket. Refresh the list and check the name.": ["未找到可访问的桶。请刷新列表并核对名称。","該当する Bucket がありません。一覧を更新し、名前を確認してください。","접근 가능한 버킷이 없습니다. 목록을 새로 고치고 이름을 확인하세요."],
  "Check this ID before opening": ["打开前请核对 ID","開く前に ID を確認","열기 전 ID 확인"],
  "Unable to confirm removal. Check your other sign-in methods and refresh.": ["无法确认解绑结果。请检查其他登录方式后刷新。","解除を確認できません。他のログイン方法を確認してから再読み込みしてください。","연결 해제를 확인할 수 없습니다. 다른 로그인 방법을 확인한 후 새로 고치세요."],
  "Choose the Google account with your MALT email address.": ["请选择与 MALT 邮箱一致的 Google 账户。","MALT と同じメールアドレスの Google アカウントを選択してください。","MALT와 이메일이 같은 Google 계정을 선택하세요."],
  "Read access": ["只读访问", "読み取りアクセス", "읽기 권한"],
  "Manage tokens": ["管理令牌", "トークンの管理", "토큰 관리"],
  "Refresh": ["刷新", "再読み込み", "새로 고침"],
  "Give a tool read access to one Bucket, including its history. Revoking a token stops future requests. Copies already downloaded stay with the reader.": ["工具可读取一个桶内的全部记录和历史。撤销令牌会阻止后续请求，无法收回已下载的副本。", "ツールに履歴を含む一つの Bucket の読み取りを許可します。トークンを取り消しても、取得済みのコピーは残ります。", "도구가 한 버킷의 기록과 이력을 읽을 수 있습니다. 토큰을 취소해도 이미 받은 사본은 남습니다."],
  "Save this credential now": ["请立即保存此凭据", "今すぐ認証情報を保存", "지금 자격 증명 저장"],
  "The file contains a secret. Keep it private and move it out of Downloads. It cannot be shown again.": ["文件内含秘密令牌。请移出下载目录并妥善保管，关闭后无法再次查看。", "秘密のトークンが含まれます。ダウンロード先から安全な場所に移してください。再表示はできません。", "파일에 비밀 토큰이 포함되어 있습니다. 다운로드 폴더에서 안전한 곳으로 옮기세요. 다시 표시할 수 없습니다."],
  "Download JSON": ["下载 JSON", "JSON を保存", "JSON 다운로드"],
  "Dismiss": ["关闭", "閉じる", "닫기"],
  "Label": ["用途", "ラベル", "이름"],
  "Expires in": ["有效期", "有効期間", "유효 기간"],
  "1 hour": ["1 小时", "1 時間", "1시간"],
  "1 day": ["1 天", "1 日", "1일"],
  "7 days": ["7 天", "7 日", "7일"],
  "Create read token": ["创建只读令牌", "読み取りトークンを発行", "읽기 토큰 만들기"],
  "Create an unencrypted Bucket you own to issue tokens.": ["请先创建一个归你所有的非加密桶。", "所有する暗号化されていない Bucket が必要です。", "소유한 비암호화 버킷이 필요합니다."],
  "No active tokens.": ["没有有效令牌。", "有効なトークンはありません。", "활성 토큰이 없습니다."],
  "Revoke now": ["立即撤销", "今すぐ取り消す", "지금 취소"],
  "Revoke": ["撤销", "取り消す", "취소"],
  "Sharing": ["共享", "共有", "공유"],
  "Share your account ID to receive invitations on this Gateway.": ["将账户 ID 告诉同一网关的协作者，以便对方邀请你。", "このゲートウェイで招待を受け取るには、アカウント ID を相手に伝えてください。", "이 게이트웨이에서 초대를 받으려면 계정 ID를 공유하세요."],
  "Manage": ["管理", "管理", "관리"],
  "Manage access": ["管理访问权限", "アクセス管理", "권한 관리"],
  "Check invitations": ["查看邀请", "招待を確認", "초대 확인"],
  "Invitations to me": ["收到的邀请", "届いた招待", "받은 초대"],
  "Members can read all files and history. Accepted access continues until you remove it. Writers can also publish changes.": ["成员能读取全部文件和历史。接受邀请后，权限持续至移除为止。写者还可发布修改。", "メンバーは全ファイルと履歴を閲覧でき、削除されるまで権限が続きます。編集者は変更も公開できます。", "멤버는 삭제될 때까지 모든 파일과 이력을 읽을 수 있습니다. 편집자는 변경 사항도 게시할 수 있습니다."],
  "Recipient account ID": ["对方的账户 ID", "招待先のアカウント ID", "상대방 계정 ID"],
  "Permission": ["权限", "権限", "권한"],
  "Read": ["只读", "閲覧", "읽기"],
  "Read and write": ["读写", "閲覧と編集", "읽기 및 쓰기"],
  "Invite for 7 days": ["发送邀请（7 天内接受）", "招待を送る（7 日以内に承認）", "초대 보내기 (7일 내 수락)"],
  "Accept": ["接受", "承認", "수락"],
  "Remove": ["移除", "削除", "삭제"],
  "Withdraw": ["撤回", "撤回", "철회"],
  "Version history": ["版本历史", "バージョン履歴", "버전 기록"],
  "Preferences": ["偏好设置", "設定", "환경 설정"],
  "Show by default": ["默认显示", "既定の表示", "기본 표시"],
  "Full history": ["完整历史", "すべての履歴", "전체 기록"],
  "Latest version": ["最新版本", "最新版", "최신 버전"],
  "Show history": ["展开历史", "履歴を表示", "기록 보기"],
  "Gateway name": ["网关内名称", "ゲートウェイ内の名前", "게이트웨이 내 이름"],
  "Save preferences": ["保存设置", "設定を保存", "설정 저장"],
  "Confirm change": ["确认修改", "変更を確定", "변경 확인"],
  "Latest hides older commits by default. History, conflicts and storage usage are unchanged.": ["最新版本模式默认折叠旧提交。历史、冲突副本和存储用量保持不变。", "最新版では以前のコミットを折りたたみます。履歴、競合コピー、使用量は変わりません。", "최신 보기에서는 이전 커밋을 접습니다. 이력, 충돌 사본, 사용량은 유지됩니다."],
  "Find a Bucket by name": ["按名称查找桶", "名前で Bucket を検索", "이름으로 버킷 찾기"],
  "Resolve": ["解析", "名前を解決", "조회"],
  "Open Bucket": ["打开桶", "Bucket を開く", "버킷 열기"],
  "Unlink Google": ["解绑 Google", "Google の連携を解除", "Google 연결 해제"],
  "Confirm unlink": ["确认解绑", "解除を確定", "연결 해제 확인"],
  "Google account linked": ["已绑定 Google 账户", "Google アカウントと連携済み", "Google 계정 연결됨"],
  "Link Google account": ["绑定 Google 账户", "Google アカウントと連携", "Google 계정 연결"],
  "Keep a working password or passkey. Existing sessions will stay signed in.": ["请确保有可用的密码或通行密钥。已登录的会话将继续有效。", "パスワードまたはパスキーを確保してください。既存のセッションは継続します。", "사용 가능한 비밀번호나 패스키를 유지하세요. 기존 세션은 유지됩니다."],
  "Open app": ["打开应用", "アプリを開く", "앱 열기"],
  "Your Buckets": ["你的 Bucket", "自分の Bucket", "내 Bucket"],
  "Search Buckets": ["搜索 Bucket", "Bucket を検索", "Bucket 검색"],
  "Create Bucket": ["创建 Bucket", "Bucket を作成", "Bucket 만들기"],
  "Refresh list": ["刷新列表", "一覧を更新", "목록 새로 고침"],
  "Open in a new tab": ["在新标签页打开", "新しいタブで開く", "새 탭에서 열기"],
  "Forget app approvals for this Bucket in this browser?": ["撤销此浏览器对当前 Bucket 的所有应用启动授权？", "このブラウザーで現在の Bucket に対するアプリの許可をすべて取り消しますか？", "현재 브라우저에서 이 Bucket의 모든 앱 승인을 취소할까요?"],
  "Files and data stay in the Bucket. Other open tabs remain active.": ["文件和数据保留在 Bucket 中，其他已打开的标签页不受影响。", "ファイルとデータは Bucket に残ります。他のタブは開いたままです。", "파일과 데이터는 Bucket에 유지됩니다. 다른 열린 탭은 계속 실행됩니다."],
  "Discard unsaved changes and leave this app?": ["放弃尚未保存的更改并离开应用？", "未保存の変更を破棄してアプリを閉じますか？", "저장하지 않은 변경 사항을 취소하고 앱을 닫을까요?"],
  "Review data upgrade": ["检查数据升级", "データの移行を確認", "데이터 업그레이드 검토"],
  "Local · Editing": ["本地 · 编辑中", "ローカル · 編集中", "로컬 · 편집 중"],
  "Local · Preview": ["本地 · 预览", "ローカル · プレビュー", "로컬 · 미리보기"],
  "Enable edits": ["允许编辑", "編集を許可", "편집 허용"],
  "Initialize test data": ["初始化测试数据", "テストデータを初期化", "테스트 데이터 초기화"],
  "Close preview": ["关闭预览", "プレビューを閉じる", "미리보기 닫기"],
  "Allow this local build to edit this Bucket?": ["允许这个本地版本修改此 Bucket 中的数据吗？", "このローカル版に、この Bucket のデータの編集を許可しますか？", "이 로컬 버전이 이 Bucket의 데이터를 편집하도록 허용할까요?"],
  "Changes sync to other devices. Closing the preview does not undo them.": ["更改会同步到其他设备，关闭预览也无法撤销。", "変更は他のデバイスに同期されます。プレビューを閉じても変更は元に戻りません。", "변경 사항은 다른 기기에도 동기화됩니다. 미리보기를 닫아도 변경 사항은 취소되지 않습니다."],
  "Apply this version and upgrade your data?": ["应用此版本并升级数据吗？", "このバージョンを適用してデータを移行しますか？", "이 버전을 적용하고 데이터를 업그레이드할까요?"],
  "Previous Bucket Root": ["升级前的 Bucket Root", "移行前の Bucket Root", "업그레이드 전 Bucket Root"],
  "Records written": ["写入记录数", "書き込むレコード数", "저장할 레코드 수"],
  "Records deleted": ["删除记录数", "削除するレコード数", "삭제할 레코드 수"],
  "Upload bytes including the binding": ["上传字节数（含应用绑定）", "アップロードするバイト数（アプリの紐付けを含む）", "업로드 바이트 수(앱 연결 정보 포함)"],
  "Write": ["写入", "書き込み", "저장"],
  "Delete": ["删除", "削除", "삭제"],
  "Older releases may no longer open this data. Cancel to keep the current version.": ["旧版本可能无法再打开升级后的数据。取消即可保留当前版本。", "移行後のデータは旧版で開けなくなる場合があります。キャンセルすると現在のバージョンを維持します。", "이전 버전에서는 업그레이드한 데이터를 열지 못할 수 있습니다. 취소하면 현재 버전이 유지됩니다."],
  "The release receives a temporary copy of these records. Confirm before saving.": ["新版本会收到记录的临时副本。保存前需确认。", "このリリースにレコードの一時コピーが渡ります。保存前に確認してください。", "해당 버전에 레코드의 임시 복사본이 전달됩니다. 저장하기 전에 확인하세요."],
  "Language": ["语言", "言語", "언어"],
  "System": ["跟随系统", "システム設定", "시스템 설정"],
  "Account menu": ["账户菜单", "アカウントメニュー", "계정 메뉴"],
  "Profile": ["个人资料", "プロフィール", "프로필"],
  "Administration": ["管理", "管理", "관리"],
  "App Store": ["应用商店", "アプリストア", "앱 스토어"],
  "Gateway session": ["网关会话", "ゲートウェイセッション", "게이트웨이 세션"],
  "View app data": ["查看应用数据", "アプリのデータを表示", "앱 데이터 보기"],
  "Forget app approvals": ["撤销应用授权", "アプリの許可を取り消す", "앱 승인 취소"],
  "Sign out": ["退出登录", "ログアウト", "로그아웃"],
  "Account access": ["账户登录", "アカウントへのアクセス", "계정 액세스"],
  "Sign in to MALT": ["登录 MALT", "MALT にログイン", "MALT 로그인"],
  "Create account": ["创建账户", "アカウント作成", "계정 만들기"],
  "Creating account…": ["正在创建账户…", "アカウントを作成中…", "계정을 만드는 중…"],
  "Already have an account?": ["已有账户？", "すでにアカウントをお持ちですか？", "이미 계정이 있으신가요?"],
  "New to MALT?": ["首次使用 MALT？", "MALT は初めてですか？", "MALT가 처음이신가요?"],
  "Register": ["注册", "登録", "가입"],
  "Sign in": ["登录", "ログイン", "로그인"],
  "Signing in…": ["正在登录…", "ログイン中…", "로그인 중…"],
  "Email or username": ["邮箱或用户名", "メールアドレスまたはユーザー名", "이메일 또는 사용자 이름"],
  "Email": ["邮箱", "メールアドレス", "이메일"],
  "Username": ["用户名", "ユーザー名", "사용자 이름"],
  "Password": ["密码", "パスワード", "비밀번호"],
  "Display name": ["显示名称", "表示名", "표시 이름"],
  "(optional)": ["（可选）", "（任意）", "(선택 사항)"],
  "(at least 10 characters)": ["（至少 10 个字符）", "（10 文字以上）", "(10자 이상)"],
  "or": ["或", "または", "또는"],
  "Continue with Google": ["使用 Google 继续", "Google で続行", "Google로 계속"],
  "Sign in with a passkey": ["使用通行密钥登录", "パスキーでログイン", "패스키로 로그인"],
  "Start with a letter or number. Use 3–64 letters, numbers, periods, underscores or hyphens.": ["使用 3–64 个英文字母、数字、点、下划线或连字符，以字母或数字开头。", "英数字で始まる 3～64 文字の英数字、ピリオド、下線、ハイフンを使用してください。", "영문 또는 숫자로 시작하는 3~64자의 영문, 숫자, 마침표, 밑줄 또는 하이픈을 사용하세요."],
  "Opening Studio…": ["正在打开 Studio…", "Studio を開いています…", "Studio 여는 중…"],
  "Continue to registration": ["前往注册", "登録に進む", "가입으로 이동"],
  "Continue to sign in": ["前往登录", "ログインに進む", "로그인으로 이동"],
  "Review app access": ["确认应用权限", "アプリのアクセスを確認", "앱 권한 검토"],
  "This release has not been approved for this Bucket in this browser.": ["此浏览器尚未授权这个版本访问当前 Bucket。", "このブラウザーでは、このバージョンによる現在の Bucket へのアクセスは未承認です。", "이 브라우저에서 이 버전은 현재 Bucket에 대한 승인을 받지 않았습니다."],
  "Trust and open": ["信任并打开", "信頼して開く", "신뢰하고 열기"],
  "Installing application…": ["正在安装应用…", "アプリをインストール中…", "앱 설치 중…"],
  "Verifying application…": ["正在验证应用…", "アプリを検証中…", "앱 확인 중…"],
  "Local build": ["本地构建", "ローカルビルド", "로컬 빌드"],
  "Embedded app": ["嵌入式应用", "埋め込みアプリ", "내장 앱"],
  "Package digest and release Root match the catalog.": ["应用包摘要和版本 Root 与目录一致。", "パッケージのダイジェストとリリースの Root がカタログと一致します。", "패키지 다이제스트와 버전 Root가 카탈로그와 일치합니다."],
  "Application access": ["应用权限", "アプリのアクセス権", "앱 권한"],
  "Read this app’s JSON records in the selected Bucket.": ["读取所选 Bucket 中该应用的 JSON 记录。", "選択した Bucket 内のこのアプリの JSON レコードを読み取ります。", "선택한 Bucket에서 이 앱의 JSON 레코드를 읽습니다."],
  "Preview starts read-only. You can enable edits for this session.": ["预览默认为只读，可单独为本次会话开启编辑。", "プレビューは読み取り専用です。このセッションのみ編集を許可できます。", "미리보기는 읽기 전용입니다. 이번 세션에만 편집을 허용할 수 있습니다."],
  "Request changes to these records when you have write access.": ["有写入权限时，可请求修改这些记录。", "書き込み権限がある場合、レコードの変更を依頼できます。", "쓰기 권한이 있으면 레코드 변경을 요청할 수 있습니다."],
  "Read only. This package cannot save edits.": ["只读。此应用无法保存修改。", "読み取り専用です。変更は保存できません。", "읽기 전용입니다. 변경 사항을 저장할 수 없습니다."],
  "Ask to open an HTTPS link. You review each destination first.": ["请求打开 HTTPS 链接。每次打开前由你确认网址。", "HTTPS リンクを開く前に、毎回リンク先の確認を求めます。", "HTTPS 링크를 열기 전에 매번 대상 주소를 확인합니다."],
  "Foreground reminders start off. Use the bell to allow them for this session.": ["前台提醒默认关闭。点击铃铛可为本次会话开启。", "通知は既定でオフです。ベルでこのセッションのみ有効にできます。", "기본적으로 알림이 꺼져 있습니다. 종을 눌러 이번 세션에만 허용하세요."],
  "The app runs in an isolated frame without direct network access or account credentials.": ["应用在隔离环境中运行，无法直接访问网络或获取账户凭据。", "アプリは隔離環境で動作し、ネットワークや認証情報に直接アクセスできません。", "앱은 격리된 환경에서 실행되며 네트워크와 계정 인증 정보에 직접 접근할 수 없습니다."],
  "Only open apps you trust. Data is unencrypted and readable by content CID.": ["请仅打开可信应用。数据未加密，持有内容 CID 的人可能读取数据。", "信頼するアプリのみ開いてください。データは暗号化されておらず、コンテンツ CID で読み取れます。", "신뢰하는 앱만 여세요. 데이터는 암호화되지 않으며 콘텐츠 CID로 읽을 수 있습니다."],
  "App package": ["应用包", "アプリパッケージ", "앱 패키지"],
  "Local preview": ["本地预览", "ローカルプレビュー", "로컬 미리보기"],
  "Search apps": ["搜索应用", "アプリを検索", "앱 검색"],
  "Filter by tag": ["按标签筛选", "タグで絞り込む", "태그로 필터링"],
  "All tags": ["所有标签", "すべてのタグ", "모든 태그"],
  "Development": ["开发", "開発", "개발"],
  "Versions": ["版本", "バージョン", "버전"],
  "Install here": ["安装到此处", "ここにインストール", "여기에 설치"],
  "Checking package…": ["正在检查应用包…", "パッケージを確認中…", "패키지 확인 중…"],
  "Loading catalog…": ["正在加载目录…", "カタログを読み込み中…", "카탈로그 로드 중…"],
  "Checking installed apps…": ["正在检查已安装的应用…", "インストール済みアプリを確認中…", "설치된 앱 확인 중…"],
  "No matching releases": ["没有匹配的版本", "該当するリリースはありません", "일치하는 버전이 없습니다"],
  "Installed": ["已安装", "インストール済み", "설치됨"],
  "No matching apps.": ["没有匹配的应用。", "該当するアプリはありません。", "일치하는 앱이 없습니다."],
  "App submissions": ["应用提交", "アプリの提出", "앱 제출"],
  "Submit app": ["提交应用", "アプリを提出", "앱 제출"],
  "MALT apps": ["MALT 应用", "MALT アプリ", "MALT 앱"],
  "Third-party apps": ["第三方应用", "サードパーティアプリ", "타사 앱"],
  "No MALT apps available yet.": ["暂时没有 MALT 应用。", "MALT アプリはまだありません。", "아직 MALT 앱이 없습니다."],
  "No third-party apps available yet.": ["暂时没有第三方应用。", "サードパーティアプリはまだありません。", "아직 타사 앱이 없습니다."],
  "Some Buckets could not be checked. Refresh the list before installing to avoid duplicate instances.": ["部分 Bucket 检查失败，请先刷新列表，避免重复安装。", "一部の Bucket を確認できませんでした。重複を防ぐためインストール前に一覧を更新してください。", "일부 Bucket을 확인하지 못했습니다. 중복 설치를 피하려면 먼저 목록을 새로 고치세요."],
  "Open": ["打开", "開く", "열기"],
  "New instance": ["新建实例", "新しいインスタンス", "새 인스턴스"],
  "Instance name": ["实例名称", "インスタンス名", "인스턴스 이름"],
  "Read-only preview in this tab. No code is installed.": ["在当前标签页只读预览，不安装代码。", "このタブでの読み取り専用プレビューです。コードはインストールされません。", "현재 탭에서 읽기 전용으로 미리 봅니다. 코드는 설치되지 않습니다."],
  "Create & preview": ["创建并预览", "作成してプレビュー", "만들고 미리 보기"],
  "Create instance": ["创建实例", "インスタンスを作成", "인스턴스 만들기"],
  "Install": ["安装", "インストール", "설치"],
  "Cancel": ["取消", "キャンセル", "취소"],
  "App installation": ["应用安装", "アプリのインストール", "앱 설치"],
  "Preview local app": ["预览本地应用", "ローカルアプリをプレビュー", "로컬 앱 미리 보기"],
  "App versions": ["应用版本", "アプリのバージョン", "앱 버전"],
  "Install app": ["安装应用", "アプリをインストール", "앱 설치"],
  "Open preview": ["打开预览", "プレビューを開く", "미리보기 열기"],
  "Review migration": ["检查迁移", "移行を確認", "마이그레이션 검토"],
  "Switch version": ["切换版本", "バージョンを切り替え", "버전 전환"],
  "Only the release binding will change. Existing data stays in this Bucket.": ["仅更换应用版本，现有数据保留在当前 Bucket 中。", "リリースの関連付けのみ変更します。データはこの Bucket に残ります。", "앱 버전 연결만 변경됩니다. 데이터는 이 Bucket에 유지됩니다."],
  "Read-only preview in this tab. Editing needs your confirmation. No code is installed.": ["在当前标签页只读预览。编辑需经你确认，不安装代码。", "このタブでの読み取り専用プレビューです。編集には確認が必要です。コードはインストールされません。", "이 탭에서 읽기 전용으로 미리 봅니다. 편집은 확인이 필요하며 코드가 설치되지 않습니다."],
  "is available": ["可以升级了", "に更新できます", "업데이트 가능"],
  "Data version": ["数据版本", "データバージョン", "데이터 버전"],
  "This updates the app for everyone using this Bucket. Your data stays in place.": ["更新对整个 Bucket 生效，保留现有数据。", "この Bucket を使う全員のアプリが更新されます。データは保持されます。", "이 Bucket을 사용하는 모든 사용자의 앱이 업데이트됩니다. 기존 데이터는 유지됩니다."],
  "Later": ["稍后", "後で", "나중에"],
  "Updating…": ["升级中…", "更新中…", "업데이트 중…"],
  "Update": ["升级", "更新", "업데이트"],
  "Both versions are saved": ["发现冲突，两个版本均已保留", "両方のバージョンを保存しました", "두 버전이 모두 저장되었습니다"],
  "Keep using main or compare the saved copies in Files. Opening a copy leaves main unchanged.": ["可以继续使用主版本，或在文件中比较冲突副本。打开副本不影响主版本。", "main を引き続き使用するか、ファイルでコピーを比較できます。コピーを開いても main は変更されません。", "main을 계속 사용하거나 파일에서 복사본을 비교하세요. 복사본을 열어도 main은 변경되지 않습니다."],
  "Stay on main": ["继续使用主版本", "main を使い続ける", "main 유지"],
  "Open conflict copy": ["只读打开冲突副本", "競合コピーを開く", "충돌 사본 열기"],
  "View files": ["查看文件", "ファイルを表示", "파일 보기"],
  "Open an external link?": ["打开外部链接？", "外部リンクを開きますか？", "외부 링크를 여시겠어요?"],
  "The destination will receive the address below. Check it for private data before continuing.": ["目标网站将收到以下地址。请先确认其中没有隐私信息。", "以下のアドレスが送信されます。個人情報が含まれていないか確認してください。", "대상에 아래 주소가 전송됩니다. 개인 정보가 없는지 먼저 확인하세요."],
  "Open link": ["打开链接", "リンクを開く", "링크 열기"],
  "Foreground reminders for this session": ["本次会话的前台提醒", "このセッションの通知", "이번 세션의 알림"],
  "Turn off foreground reminders": ["关闭前台提醒", "通知をオフにする", "알림 끄기"],
  "Allow reminders while this app is in focus": ["允许此应用在前台获得焦点时提醒", "このアプリにフォーカスがある間だけ通知を許可", "이 앱에 포커스가 있을 때만 알림 허용"],
  "Studio blocked a page change inside this app.": ["Studio 已拦截应用内的页面跳转。", "Studio がアプリ内のページ移動をブロックしました。", "Studio가 앱 내 페이지 이동을 차단했습니다."],
  "Reopen app": ["重新打开应用", "アプリを再起動", "앱 다시 열기"],
  "Saving…": ["正在保存…", "保存中…", "저장 중…"],
  "Verifying…": ["正在验证…", "検証中…", "확인 중…"]
}
