# Studio 应用开发者指南

[English](../README.md) · [项目模板](../templates/README.md) · [SDK](https://github.com/DeWebProtocol/malt-ts/blob/3ea151b3860b52c4c8b02c3369979545b6bf5b64/studio-sdk/README.md) · [平台审核](../review/README.md)

一个用户 Bucket 对应一个应用实例。同一个 Todo 版本可以服务多个 Bucket，各自保存独立的任务树。商店保存共享的应用代码。用户选择安装后，Studio 在空 Bucket 写入 `app.json`，其中的 `id`、`version` 和 `root` 指定应用版本及其发布目录。可选的初始记录保存在 `data/` 下。

修改任务会改变用户的 Bucket Root，`app.json` 里的发布 Root 保持不变。开发者发布新版本时，已有用户可以自行决定是否更新。

## 页面路由与外部链接

应用内部使用 Hash 路由（例如 `#tasks`）或内存路由。Vue Router 使用 `createWebHashHistory()`。
React Router 7 使用 `<HashRouter window={studio.hashRouterWindow}>`。参见 [SDK 路由示例](https://github.com/DeWebProtocol/malt-ts/blob/3ea151b3860b52c4c8b02c3369979545b6bf5b64/studio-sdk/README.md#route-between-views)。
Studio 宿主页禁止 iframe 加载外部页面。
直接跳转可能导致当前页面被关闭，未保存的输入会丢失。请在测试 Bucket 的 Local preview 中验证。

在用户点击按钮时直接调用 `await studio.openExternal('https://example.org/help')`。
Studio 每次都会展示目标网址，只有用户确认后才会尝试打开独立标签页。请勿把私有数据放入网址。
返回 `true` 代表用户批准，浏览器仍可能拦截新标签页。取消、无效地址、重复请求或不支持此接口的宿主
（包括本地 Vite Mock）返回 `false`。参见 [SDK 示例](https://github.com/DeWebProtocol/malt-ts/blob/3ea151b3860b52c4c8b02c3369979545b6bf5b64/studio-sdk/README.md#open-a-link-outside-studio)。

## 快速开始

建议使用与 [CI](../../.github/workflows/studio-apps.yml) 一致的 Node 24 和 npm。从 malt-web 仓库根目录执行以下命令。先安装 Console 锁定的 MALT Writer，平台打包工具需要它计算发布目录的 Root。Vite 等构建工具由各项目通过 npm 安装。

```sh
cd studio
npm ci --include=dev
cd ../studio-apps
npm run setup
npm test
npm run build
```

`setup` 按各项目的锁文件安装依赖。构建命令处理 [package.json](../package.json) 中 `studioApps` 列出的官方项目，当前包括 [Todo](../todo/) 和 [Counter](../examples/counter/)。输出目录 `studio-apps/dist/` 包含 `catalog.json` 和按 Root 命名的 `.studio.json`。可用 `STUDIO_APPS_OUTPUT_DIR` 指定其他输出目录。已发布的版本不可覆盖，开发阶段重复构建同一版本的不同内容时可选择新的测试目录。

在 `studio-apps/` 下执行 `npm --prefix todo run dev` 可直接调试 Todo。

## 编写第一个应用

在 `studio-apps/` 下用[模板生成器](../templates/README.md) 创建一个阅读计数器。最后一个参数可以是 `js`、`ts`、`vue` 或 `react`。

```sh
node templates/create.mjs reading vue
cd reading
npm install
npm test
npm run dev
```

访问 Vite 输出地址的 `/__studio/` 页面，修改源码即可调试。模板将 SDK 和开发环境两个 npm 包复制到 `vendor/`。保留这两个目录并提交生成的 `package-lock.json`，以后使用 `npm ci --include=dev` 安装。

[开发环境](../dev/README.md) 用浏览器 IndexedDB 模拟数据。可以在同一来源打开两个标签页验证订阅，或访问 `/__studio/?mode=preview` 模拟只读状态。它没有连接真实 Gateway，也不执行签名。要验证实际读写和提交，请使用 Studio 的测试 Bucket。

## 清单与权限

项目根目录的 `manifest.json` 使用以下字段。发布前将模板中的示例 ID 替换为自己的稳定 ID。

```json
{
  "id": "alice.reading",
  "version": "0.0.1",
  "name": "Reading",
  "description": "记录阅读进度",
  "entry": "index.html",
  "api": 1,
  "dataVersion": 1
}
```

- `id` 至少由两段组成，以点分隔。每段以小写字母开头，其余字符可用小写字母、数字和连字符。
- `version` 使用三段十进制整数，每段不带多余的前导零。`dataVersion` 是正整数。数据格式兼容时保持不变。
- 可选的 `initial.json` 用相对路径映射到 JSON 值，例如 `{"pages.json":0}`。首次安装会写入这些记录，切换版本时保留已有数据。
- 无需声明读写权限。应用运行在隔离的 iframe 中。SDK 只提供当前实例 `data/` 下的记录，不提供修改 `app.json`、读取签名凭据或跨 Bucket 操作的接口。Studio 负责验证和签名。

## SDK 参考

在项目里直接导入 SDK，随应用一起打包。运行时由 Studio 提供通信通道。下面的代码读取当前完整快照。

```js
import { studio } from '@dewebprotocol/studio-sdk'

await studio.ready
const { items } = await studio.data.list('', { limit: 512 })
const records = Object.fromEntries(items.map(({ path, value }) => [path, value]))
console.log(records)
```

- `studio.subscribe` 会通知快照及状态变化。用 `writable` 和 `busy` 判断能否编辑。组件卸载时调用订阅返回的函数。
- `data.get`、`data.getMany` 返回异步结果。`data.getCached` 同步读取内存快照。`list` 默认每页 50 条，可用 `nextCursor` 翻页，或用 `iterate('tasks/')` 遍历子目录。分页在本地执行，宿主仍会传输完整快照。
- `data.put`、`data.remove` 和 `data.commit` 成功返回表示请求已进入队列。通过后续快照确认数据是否已写入。编辑草稿时可用 `studio.setEditing(true)` 暂缓自动刷新，完成或取消后恢复。
- 最多 512 条 JSON 记录，每条不超过 64 KiB，总计不超过 4 MiB。路径相对 `data/`，最多三层子目录。目录名和文件主名分别为 1 到 64 个小写字母、数字、下划线或连字符，文件扩展名为 `.json`。

Studio 默认给原生按钮、输入框、下拉框、文本域和链接提供样式。可直接用 CSS 覆盖，或在元素及容器上设置 `data-studio-skin="custom"` 退出默认样式。主题订阅、分页与批量提交示例见 [SDK 指南](https://github.com/DeWebProtocol/malt-ts/blob/3ea151b3860b52c4c8b02c3369979545b6bf5b64/studio-sdk/README.md) 和[类型声明](https://github.com/DeWebProtocol/malt-ts/blob/3ea151b3860b52c4c8b02c3369979545b6bf5b64/studio-sdk/index.d.ts)。

### 查询和宿主能力

使用随模板提供的 SDK 0.0.5 在本地查询记录。起草时保留 `root` 和 `baseId`，保存时同时核对。开发服务器的语言选择器和提醒复选框可模拟 `snapshot.locale` 和 `studio.notify`。只读预览禁止提醒。参阅[示例与限制](../../docs/zh/docs/studio-sdk.md)。

## 应用图标

在应用源码根目录、与 `manifest.json` 同级的位置放置一个可选的 `icon.svg` 或 `icon.png`。两者只能选一个。无需修改清单或上架信息，构建时请将图标留在 `dist/` 外。示例见 [Todo](../todo/icon.svg) 和 [Counter](../examples/counter/icon.svg)。

- SVG 使用正方形画布和 viewBox，最大 128 KiB。支持路径、形状、分组、本地渐变和外观属性。文字请转为路径。请勿使用脚本、CSS、嵌入图片或外部引用。
- PNG 使用正方形图片，最大 2048 × 2048、1 MiB。推荐 512 × 512，支持透明背景。请为圆角预留空间。

打包工具将图标转换成 256 × 256 的静态 PNG。商店目录记录 `iconSha256`，图标发布在目录文件旁的 `icons/<sha256>.png`。图标独立于应用发布 Root 和用户 Bucket。单独的本地预览包不含商店图标。图标缺失或加载失败时，Studio 显示应用名的首字符。已发布且没有图标的版本可以补充首次审核通过的图标。更换已有图标时请发布新版本。

## 调试

停止开发服务，在刚才的 `reading/` 下构建，再回到 `studio-apps/` 打包。

```sh
npm run build
cd ..
node tools/pack.mjs reading reading.studio.json
```

[打包工具](../tools/pack.mjs) 读取项目根目录的元数据和 `reading/dist/` 成品。省略第二个参数时写入 `<项目目录>/<id>.studio.json`。它不会自动运行构建脚本或发布应用。

1. 构建输出只支持单一 `dist/index.html` 入口和 UTF-8 的 `.js`、`.mjs`、`.css` 文件。Vite 设置 `base: './'`，使用带引号的相对路径引用脚本和样式。将依赖、媒体与 CSS 导入打入成品，避免代码分块、远程资源、额外 HTML 页面和源映射文件。
2. 含清单和初始数据在内，发布目录最多 128 个文件，总计 8 MiB。传输包上限为 16 MiB。
3. 在可写的空测试 Bucket 点击 **Install app** 并选择本地文件。如果根目录仅有 `data/`，点击 **Local preview**。已安装商店应用时，从 **查看应用数据 → App versions** 进入，选择 ID 与数据版本匹配的本地包。
4. 本地预览只在当前标签页生效，默认只读。确认 **Enable edits** 后才可以写入。如果空 Bucket 尚无 Root 且应用提供了初始数据，可以显式点击 **Initialize test data**。本地预览不会安装代码或修改版本绑定。写入会同步到其他设备，关闭预览不会撤销这些写入。

## 发布和升级

在支持送审的托管 Studio 中进入 **App Store → Submit app**，粘贴公开 GitHub 仓库地址。每个仓库的根目录放一个应用，必须包含 `manifest.json`，版本以清单为准。系统会自动记录默认分支当前的提交，后续推送不会改变送审内容。无需手填 commit ID 或 tag。在 **My submissions** 查看进度和反馈。收到修改意见后，推送修改并重新提交仓库地址。

可在根目录提供 `listing.json`，例如 `{"tagIds":["productivity"],"releaseNotes":"增加阅读目标"}`。每个版本最多 12 个不同的标签 ID。商店可以按名称、ID、描述或标签搜索，也可按标签过滤。

管理员在 **Administration → Review apps** 核对提交时的源码和配置，留下反馈并通过或要求修改。提交公开地址不能证明应用归属。通过后仍需对同一提交进行发布检查。管理员核对发布者身份、条款、应用归属和标签，使用[审核 CLI](../review/README.md) 构建候选版本，核对源码和成品后批准或驳回。静态应用可直接生成候选。npm 工程需要锁文件、产出 `dist/` 的 `npm run build` 脚本以及平台配置的离线 Docker 构建环境。发布命令再次核对已批准的字节，不会重新构建。

同一应用 ID 的各版本归属同一发布者。发布新版本时递增 `version`。用户打开应用时，Studio 检查是否有更高且兼容的版本。同一发布者、应用 ID 和 `dataVersion` 下切换版本只更新 `app.json`。源清单省略 `dataVersion` 时默认为 1。

### 一次性数据迁移

优先保留兼容字段，减少后期迁移。确需改变格式时，在目标版本的 `dist/migrations/` 中提供独立脚本，例如 `1-2.js`。

```js
function migrate(draft, from, to) {
  for (const [path, task] of Object.entries(draft)) {
    if (path.startsWith('tasks/') && task.status === undefined) {
      task.status = task.completed ? 'done' : 'todo'
    }
  }
}
```

通过 **查看应用数据 → App versions** 选择目标版本，点击 **Review migration** 后脚本在独立 Worker 中直接修改数据副本。脚本不使用模块导入、导出、SDK、网络或外部副作用。每步最多 10 秒，合计最多修改 512 个路径。格式 1 升到 3 时优先执行 `1-3.js`，没有直达脚本则必须同时提供 `1-2.js` 和 `2-3.js`。每一步都校验记录，业务约束由开发者验证。请为所有支持的来源版本测试样例，并保留未知字段。

用户确认后，宿主将变更和新绑定一起提交。失败的临时转换可能重跑，已成功升级的实例下次启动跳过迁移。新建实例直接用目标版本的初始数据。本地预览和格式降级不执行迁移。升级前请另存备份。

商店列出 `published` 版本。`unlisted` 版本仍可通过已有绑定打开。`revoked` 版本停止执行，用户可在文件视图中访问自己的数据。旧的内嵌应用仍按已有绑定读取。

## 商店目录与交付

商店索引 `catalog.json` 最多 128 个版本，大小上限为 256 KiB。发布目录包含应用清单、可选初始数据以及编译好的入口和资源。Studio 根据索引读取 `<root>.studio.json`，校验传输摘要并重算目录 Root。请保留已发布的历史版本。

默认索引地址为 `/studio-apps/catalog.json`。独立交付时，可在构建 Console 时设置 `VITE_STUDIO_APP_CATALOG` 为 HTTPS 索引地址。索引和同目录的资源包需要支持无凭据、无重定向的直接读取。跨域时允许 Studio 来源访问。

[工作流](../../.github/workflows/studio-apps.yml) 构建和验证官方应用，生成可下载的构建产物。运维人员可独立将审核后的目录发布到 S3。发布角色只需目标前缀的 `s3:GetObject` 和 `s3:PutObject`。首次发布前可预置内容为 `{"api":1,"apps":[]}` 的 `catalog.json`，或允许该前缀的 `s3:ListBucket`，以区分索引不存在与访问被拒绝。配置见[目录发布说明](../README.md#configure-catalog-delivery)。
