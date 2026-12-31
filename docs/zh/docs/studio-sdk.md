# Studio SDK 接口 {#studio-sdk-api}

在 MALT Studio 内运行的应用使用 `@dewebprotocol/studio-sdk`。[项目模板](/docs/apps#create-a-project)包含版本 `0.0.4`，对应应用 API 1。Studio 提供连接并控制权限。独立客户端请使用 [MALT JavaScript SDK](/docs/sdk)。直接请求网关请参阅 [HTTP API](/docs/api)。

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
| `studio.ready` | 返回首份快照的 Promise，读取前先等待它完成。 |
| `studio.subscribe(listener)` | 当前快照可用时立即调用监听器，之后每次变化都会通知。返回取消订阅的函数。 |
| `studio.setEditing(boolean)` | 标记草稿以延后自动刷新，不授予写权限。 |

快照包含 `name`、`root`、`status`、`busy` 和 `writable`。根标识一个版本。即使根保持不变，状态也可能更新。请依据最新快照决定是否允许编辑。

## 读取记录 {#read-records}

路径相对于当前实例的数据目录，最多包含三级目录。文件以 `.json` 结尾，每级目录名和文件主名由 1 至 64 个小写字母、数字、下划线或连字符组成。

| `studio.data` 方法 | 结果 |
| --- | --- |
| `get(path)` | 异步返回 JSON 值，缺失时为 `undefined`。 |
| `getCached(path)` | 同步查询当前快照。 |
| `getMany(paths)` | 按输入顺序异步返回最多 512 个值，缺失项为 `undefined`。 |
| `list(prefix, { limit, cursor })` | 异步返回 `{ root, items, nextCursor? }`。每项含 `path` 和 `value`。默认每页 50 条，可设为 1 至 512。 |
| `iterate(prefix)` | 返回匹配记录的异步可迭代对象。 |

用 `''` 读取全部记录，或传入以 `/` 结尾的目录。翻页时使用相同前缀和返回的游标。根发生变化后请重新列举。

```js
for await (const { path, value } of studio.data.iterate('tasks/')) {
  console.log(path, value)
}
```

## 写入记录 {#write-records}

| `studio.data` 方法 | 操作 |
| --- | --- |
| `put(path, value)` | 创建或替换一条 JSON 记录。 |
| `remove(path)` | 删除一条记录。 |
| `commit(changes)` | 一次提交 1 至 512 项更改，每个路径只能出现一次。更改格式为 `{ path, value }` 或 `{ path, delete: true }`。 |

以下代码将已完成的任务和摘要一并保存。请在会话可写且空闲时从编辑事件中调用。

```js
await studio.data.commit([
  { path: 'tasks/first.json', value: { title: 'Plan a weekend hike', done: true } },
  { path: 'summary.json', value: { lastCompleted: 'tasks/first.json' } }
])
```

三种方法的 Promise 在宿主接受请求时完成。通过 `subscribe` 检查新根和记录值以确认结果。每条记录最多 64 KiB，更新后快照最多 512 条记录，合计不超过 4 MiB。请使用非敏感数据。[了解加密范围](/privacy)。

## 处理错误 {#recover-from-errors}

在异常处理代码里读取 `error.code`。

| 错误码 | 建议操作 |
| --- | --- |
| `READ_ONLY` | 只读时禁用编辑。 |
| `BUSY` | 等待空闲快照后再提交。 |
| `STALE_SNAPSHOT` | 重新读取最新值，再决定如何编辑或重新分页。 |
| `INVALID_CHANGE` 或 `LIMIT_EXCEEDED` | 检查路径、JSON 值、重复修改及大小限制。 |
| `REJECTED` | 展示失败信息，让用户检查 Studio 后重试。 |

## 链接、外观和路由 {#links-appearance-and-routing}

- 在用户操作时调用 `await studio.openExternal(httpsUrl)`。Studio 要求用户确认，返回布尔值。
- 使用 `studio.theme.current()` 和 `studio.theme.subscribe(listener)` 获取配色、界面密度与动画偏好。
- 使用 React Router 的 HashRouter 时，可将 `studio.hashRouterWindow` 传给 `window` 属性。

查看 [TypeScript 类型声明](https://github.com/DeWebProtocol/malt-ts/blob/1f87e43f2db100a67a0e3b21e377f22b7047babf/studio-sdk/index.d.ts)或跟随[任务应用教程](/docs/apps)操作。
