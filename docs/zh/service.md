# MALT 各项服务的职责 {#public-service-boundary}

MALT Core 根据调用方选定的根和查询验证关系。可选的网关提供存储、执行与托管服务。本地运行时和浏览器客户端负责验证证据和返回的内容。

## 官网和 Studio {#website-and-studio}

[MALT Web 仓库](https://github.com/DeWebProtocol/malt-web)中的 `site/` 是 React 官网，`docs/` 存放文档，`studio/` 是 [MALT Studio](https://gateway.deweb.world)。官网发布到 GitHub Pages。网关选用经过审核的 Studio 构建，与 `/api` 同源提供服务。官网和 Studio 独立选择[浏览器 SDK](https://github.com/DeWebProtocol/malt-ts) 版本。

普通 UnixFS 存储桶可使用内置签名，也可通过 [MALT 扩展](/extension)保管签名密钥。扩展还可创建并打开加密存储桶。Studio 仅显示相关元数据并启动文件管理器，只有扩展处理恢复密钥和解密后的文件。

应用集成请参阅 [JavaScript SDK](/docs/sdk)。[MALT 本地运行时](https://github.com/DeWebProtocol/malt)是另一个客户端，负责 CLI、守护进程、本地信任状态、UnixFS 和验证。

## 托管访问 {#managed-access}

Studio 提供登录、选择存储桶、浏览和上传文件等功能。网关负责身份、授权、配额、服务管理和分支发布。存储桶权限与服务管理员权限相互独立。

共享的认证、CAS 和数据集能力遵循[公共节点 API](https://github.com/DeWebProtocol/malt/blob/701fd7f92ce8ba5358e5416319af1aa7e59049fb/docs/node-api.md)。网关对每次操作检查调用方权限和存储桶生命周期。Reader 可查询和读取，导出候选状态、物化和发布需要 Writer。

物化回执确认所选服务已持久化数据。即使分支已发布，客户端也看到了新的分支头，是否信任这个根仍由客户端决定。并发发布可能把候选状态保存在冲突分支，应用应核对与原请求绑定的结果。

## 快照读取和内容 {#snapshot-reads-and-payloads}

Studio 会区分你正在浏览的快照和刚收到的分支头。当工作区空闲且没有未保存的修改时，Studio 可以自动验证并切换到新版本。如果验证失败，就继续显示原来的快照。Studio 根据选定的根与精确查询验证证明，按经过认证的 CID 核验数据块。HTTP 缓存命中本身不能证明内容可信。

托管存储桶的证明查询需要授权。当前的不可变内容也可通过 `GET|HEAD /api/v1/cas/{cid}` 按 CID 独立读取。请只在此公开分发路径存放密文或有意公开的数据。修改存储桶权限会影响之后的授权请求，无法收回已下载、已缓存或客户端已持有的数据。共享快照和缓存的完整撤销策略尚未确定。

私有网关仓库定义不可变读取约定与部署步骤。仅凭源码提交或构建结果，无法判断线上运行的是哪个版本。

## 各组件的职责 {#ownership}

| 功能 | 负责项目 |
| --- | --- |
| 协议、根格式、证明、本地认证 | MALT Core |
| 浏览器 API、Worker 和 WASM | malt-ts |
| 扩展签名和加密文件管理 | malt-extension |
| 官网、说明、验证工具、Studio 和应用工具 | malt-web |
| 托管服务、账户与存储桶策略 | Gateway |
| 本地信任根、CLI、守护进程、UnixFS | MALT 运行时 |
| 可复现实验和结果溯源 | malt-evaluation |

详见[运行时与仓库分工](/docs/runtime)及[网关 HTTP API](/docs/api)。
