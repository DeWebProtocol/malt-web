# 开发 Studio 应用 {#build-a-studio-app}

这篇教程带你做一个清单应用。你来设计界面，决定一项任务要记录哪些信息。用户安装应用后，每个人的清单都保存在自己的工作区，你不用再搭建一套数据库来管理这些清单。

## 创建项目 {#create-a-project}

安装 Node.js 24 和 npm 后，在 [MALT Web](https://github.com/DeWebProtocol/malt-web/tree/react) 的 react 分支根目录执行以下命令。

```sh
cd studio-apps
node templates/create.mjs tasks js
cd tasks
npm install
npm test
npm run dev
```

在 Vite 显示的本地地址后加上 `/__studio/`，用浏览器打开。你会看到模板自带的阅读计数器。开发时用的是浏览器里的模拟数据，不会连接真实账户。创建项目时也可以选择 `react`、`ts` 或 `vue` 模板。

## 定义任务 {#model-a-task}

每项任务对应一条路径，比如 `tasks/first.json`。这个例子只记录任务标题和完成状态，你可以按需添加字段。Studio SDK 会从当前实例的数据目录开始查找这条路径。

```js
import { studio } from '@dewebprotocol/studio-sdk'

const session = await studio.ready
const path = 'tasks/first.json'

const task = await studio.data.get(path)
if (session.writable && !session.busy && task === undefined) {
  await studio.data.put(path, {
    title: 'Plan a weekend hike',
    done: false
  })
}
```

## 显示和更新任务 {#show-and-update-the-task}

先用上一节的代码替换模板中 `main.js` 的内容，再把下面的代码加到文件末尾。打开 `index.html`，将浏览器标签页和页面上的标题都从 Reading 改为 Tasks，保留原有的 `#app` 和提示元素。

```js
const box = document.createElement('input')
box.type = 'checkbox'
const label = document.createElement('label')
const text = document.createTextNode('')
label.append(box, text)
document.querySelector('#app').replaceChildren(label)
const message = document.querySelector('[role=alert]')

studio.subscribe(({ writable, busy }) => {
  const current = studio.data.getCached(path)
  text.textContent = current?.title ?? 'No task yet'
  box.checked = current?.done ?? false
  box.disabled = !current || !writable || busy
})

box.onchange = async () => {
  const current = studio.data.getCached(path)
  const done = box.checked
  box.checked = current?.done ?? false
  if (!current) return
  message.textContent = ''
  try {
    await studio.data.put(path, { ...current, done })
  } catch (error) {
    message.textContent = 'Could not save the task. ' + error.code
  }
}
```

进入编辑模式，勾选 **Plan a weekend hike**。刷新页面，这项任务应该仍然处于勾选状态。把本地地址中的路径改为 `/__studio/?mode=preview`，就能查看只读版本。

写入请求成功，说明 Studio 已接受请求。要判断任务是否真的完成，还要看最新快照里的值，复选框也按这个值显示。批量更新、错误码和限制详见 [Studio SDK 接口](/docs/studio-sdk)。

## 谁能读取数据？ {#understand-who-can-read-the-data}

应用在用户浏览器中运行，能访问本次安装的记录。发布者不会自动获得账户权限。Studio SDK 不会向应用提供签名密钥或其他实例的访问权限。

普通 Studio 记录**没有端到端加密**，请使用非敏感数据。[托管服务](/service#snapshot-reads-and-payloads)上，任何持有内容标识符的人都能读取相应的未加密数据。加密文件请使用独立的[扩展文件管理器](/extension)。

## 测试并打包 {#test-and-package-the-app}

将模板中的 `initial.json` 改为 `{}`，移除阅读计数器。首次以可写模式打开时，应用会创建第一项任务。将 `reading.test.mjs` 替换为以下测试。

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyCommit, initialState } from '@dewebprotocol/studio-dev/mock'

test('complete a task without changing the previous snapshot', () => {
  const path = 'tasks/first.json'
  const task = { title: 'Plan a weekend hike', done: false }
  const state = initialState({ [path]: task })
  const next = applyCommit(state, {
    root: state.root,
    changes: [{ path, value: { ...task, done: true } }]
  })
  assert.equal(next.records[path].done, true)
  assert.equal(state.records[path].done, false)
})
```

运行 `npm test`，再运行 `npm run build`。生成的静态文件在 `dist/` 中。发布前在 `manifest.json` 里设置自己的应用 ID 和名称，并更新 `listing.json`。

- [打包和测试应用](https://github.com/DeWebProtocol/malt-web/tree/react/studio-apps)
- [查看 Todo 示例](https://github.com/DeWebProtocol/malt-web/tree/react/studio-apps/todo)
- [使用底层 JavaScript SDK](/docs/sdk) 开发独立客户端。
