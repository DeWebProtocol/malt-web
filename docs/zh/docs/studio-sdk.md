# Studio SDK 接口 {#studio-sdk-api}

如果你的应用在 MALT Studio 里运行，用 `@dewebprotocol/studio-sdk` 就能读写当前实例的数据，连接和权限由 Studio 管理。[项目模板](/docs/apps#create-a-project)自带 `0.0.5` 版 SDK，对应应用 API 1。

开发独立客户端，请使用 [MALT JavaScript SDK](/docs/sdk)。要直接调用网关接口，请查阅 [HTTP API](/docs/api)。

## 复现一次编辑冲突 {#try-a-conflicting-edit}

用阅读计数器试试怎样把未保存的草稿和最新页数分开管理。安装 Node 24 和 npm 后，从一份全新的 [MALT Web 源码](https://github.com/DeWebProtocol/malt-web)根目录开始。

```sh
cd studio-apps
node templates/create.mjs reading js
cd reading
npm install
npm test
```

模板把 `pages.json` 的初始值设为 0。保留 `initial.json` 和 `index.html`，将 `main.js` 替换为下面的代码。

```js
import { studio } from '@dewebprotocol/studio-sdk'

const button = document.createElement('button')
const message = document.querySelector('[role=alert]')
button.disabled = true
document.querySelector('#app').append(button)
const path = 'pages.json'
let latest, draft

function render() {
  button.textContent = draft ? 'Save ' + draft.value : latest.pages + ' pages · Draft one more'
  button.disabled = !latest.editable
}

studio.subscribe(({ root, baseId, busy, writable }) => {
  const pages = studio.data.getCached(path)
  const editable = writable && !busy && baseId && Number.isSafeInteger(pages) &&
    Number.isSafeInteger(pages + 1)
  latest = { pages, editable, guard: { expectedRoot: root, expectedBaseId: baseId } }
  render()
})

button.onclick = async () => {
  message.textContent = ''
  if (!draft) {
    draft = { value: latest.pages + 1, guard: latest.guard }
    return render()
  }
  const { value, guard } = draft
  draft = undefined
  try {
    await studio.data.put(path, value, guard)
  } catch (error) {
    message.textContent = error.code === 'STALE_SNAPSHOT'
      ? 'STALE_SNAPSHOT · Check the latest count before adding a page.'
      : 'Reopen the app and check the saved count. ' + error.code
    if (error.code === 'DISCONNECTED') {
      button.disabled = true
      return
    }
  }
  render()
}
```

运行 `npm run dev`，在同一浏览器配置下用两个标签页打开 Vite 同一地址的 `/__studio/`。开发宿主用 IndexedDB 保存样例记录，版本号由本地模拟，无需登录。

1. 在标签页 A 点击 **Draft one more** 起草一次加页操作，先别点 **Save 1**。
2. 在标签页 B 依次点击 **Draft one more** 和 **Save 1**，刷新 B，确认页数为 1。
3. 回到 A 点击 **Save 1**，应看到 `STALE_SNAPSHOT`。订阅更新了 `latest`，但 `draft` 仍保留起草时的写入条件。先核对最新页数，再决定是否重新起草。
4. 打开 `/__studio/?mode=preview`，确认页数可见、按钮禁用。

停止 Vite，运行 `npm run build`，按[打包指南](https://github.com/DeWebProtocol/malt-web/tree/main/studio-apps#debug-a-build)在空的测试 Bucket 里预览。预览默认只读。开启编辑并初始化测试数据后，修改会保存在该 Bucket 里。[提交审核](https://github.com/DeWebProtocol/malt-web/tree/main/studio-apps#publish-an-update)前，请换成自己的应用 ID，保留锁文件和 `vendor/`，实测打包产物。上架后，对照已审核的目录条目检查新安装实例的 `app.json` 中的版本和发布包 Root。改变页数后，Bucket Root 应当变化，发布包 Root 保持不变。

## 连接和订阅 {#connect-and-observe}

```js
import { studio } from '@dewebprotocol/studio-sdk'

await studio.ready
const unsubscribe = studio.subscribe(({ root, writable, busy }) => {
  const task = studio.data.getCached('tasks/first.json')
  console.log(root, task?.title, writable && !busy)
})
// Call unsubscribe() when the view closes.
```

| 成员 | 结果 |
| --- | --- |
| `studio.ready` | 首次读取前，先用 `await studio.ready` 等待首份快照就绪。 |
| `studio.subscribe(listener)` | 如果已有快照，立即调用监听器。此后每次快照变化都会通知监听器。返回值是取消订阅的函数。 |
| `studio.setEditing(boolean)` | 告诉 Studio 用户是否正在编辑，以便推迟自动刷新。调用此方法无法获得写入权限。 |

快照包含 `name`、`root`、`status`、`busy` 和 `writable`。根标识数据版本。即使数据版本没变，会话状态也可能变化。是否允许编辑，要看最新快照。

## 读取记录 {#read-records}

路径相对于当前实例的数据目录，最多包含三级目录。文件以 `.json` 结尾，每级目录名和文件主名由 1 至 64 个小写字母、数字、下划线或连字符组成。

| `studio.data` 方法 | 结果 |
| --- | --- |
| `get(path)` | 异步返回 JSON 值，缺失时为 `undefined`。 |
| `getCached(path)` | 同步查询当前快照。 |
| `getMany(paths)` | 按输入顺序异步返回最多 512 个值，缺失项为 `undefined`。 |
| `list(prefix, { limit, cursor })` | 异步返回 `{ root, items, nextCursor? }`。每项含 `path` 和 `value`。默认每页 50 条，可设为 1 至 512。 |
| `iterate(prefix)` | 返回匹配记录的异步可迭代对象。 |

要列出全部记录，前缀传 `''`。只看某个目录时，传入以 `/` 结尾的目录路径。翻页时保持前缀不变，传入上一页返回的游标。如果根变了，就从第一页重新读取。

```js
for await (const { path, value } of studio.data.iterate('tasks/')) {
  console.log(path, value)
}
```

在创建编辑器时传入当前订阅快照。查询最多指定 512 个路径和子树，深度 0 只匹配直接文件，最大深度为 3。结果按路径排序和去重，省略缺失项。查询在本地执行，Studio 仍传输完整快照。不可把未选中的记录当成删除项。

```js
async function openTaskEditor(snapshot) {
  const { root, baseId } = snapshot
  const { items } = await studio.data.query({
    root,
    paths: ['summary.json'],
    subtrees: [{ prefix: 'tasks/', depth: 0 }]
  })
  const options = { expectedRoot: root, expectedBaseId: baseId }
  const save = baseId && snapshot.writable && !snapshot.busy
    ? changes => studio.data.commit(changes, options)
    : undefined
  return { items, save }
}
```

三种写入方法都可在末尾传入同一份 `options`。保留起草时的 `root` 和 `baseId`。两个提交可以使用相同的 Root，过期的会话标识会阻止覆盖。旧宿主下 `baseId` 为空，示例将编辑器设为只读。

## 写入记录 {#write-records}

| `studio.data` 方法 | 操作 |
| --- | --- |
| `put(path, value)` | 创建或替换一条 JSON 记录。 |
| `remove(path)` | 删除一条记录。 |
| `commit(changes)` | 一次提交 1 至 512 项更改，每个路径只能出现一次。更改格式为 `{ path, value }` 或 `{ path, delete: true }`。 |

下面的例子把已完成的任务和摘要一起保存。在处理编辑事件时，先确认会话可写且空闲，再调用这段代码。

```js
await studio.data.commit([
  { path: 'tasks/first.json', value: { title: 'Plan a weekend hike', done: true } },
  { path: 'summary.json', value: { lastCompleted: 'tasks/first.json' } }
])
```

这三种方法返回的 Promise 都在 Studio 接受请求时完成。要确认保存结果，请通过 `subscribe` 核对新快照的根和记录值。每条记录最多 64 KiB，更新后快照最多 512 条记录，合计不超过 4 MiB。请使用非敏感数据。[了解加密范围](/privacy)。

## 处理错误 {#recover-from-errors}

在异常处理代码里读取 `error.code`。

| 错误码 | 建议操作 |
| --- | --- |
| `DISCONNECTED` | 连接可能在首次同步前或会话期间关闭，包括读取同一页的两条记录之间。请重新打开应用并加载新快照。 |
| `READ_ONLY` | 只读时禁用编辑。 |
| `BUSY` | 等会话空闲后再提交。 |
| `STALE_SNAPSHOT` | 重新读取最新值，再决定如何编辑或重新分页。 |
| `INVALID_CHANGE` 或 `LIMIT_EXCEEDED` | 检查路径、JSON 值、重复修改及大小限制。 |
| `REJECTED` | 展示失败信息，让用户检查 Studio 后重试。 |

## 链接、外观和路由 {#links-appearance-and-routing}

- 通过订阅获取 `snapshot.locale`（`en`、`zh-CN`、`ja` 或 `ko`）。用户切换语言不会改变记录或写入基线。
- 只有在 `snapshot.foregroundNotifications` 为真时才请求 `await studio.notify(text)`。用户通过铃铛为当前会话开启提醒。应用须处于前台并获得焦点，单行纯文本最多 180 个 UTF-16 代码单元。每 10 秒最多一次，连续相同内容间隔至少 60 秒。预览、旧宿主、拒绝或未显示时返回 `false`。请保留应用内提醒列表。
- 在用户操作时调用 `await studio.openExternal(httpsUrl)`。Studio 要求用户确认，返回布尔值。
- 使用 `studio.theme.current()` 和 `studio.theme.subscribe(listener)` 获取配色、界面密度与动画偏好。
- 使用 React Router 的 HashRouter 时，可将 `studio.hashRouterWindow` 传给 `window` 属性。

查看 [TypeScript 类型声明](https://github.com/DeWebProtocol/malt-ts/blob/90f2e220d74d2cfee60f1a85090fe16bf9895fdc/studio-sdk/index.d.ts)，或参照[清单应用教程](/docs/apps)动手试一试。
