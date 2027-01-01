# 运行时与仓库分工 {#runtime-and-repository-boundaries}

MALT Core 负责认证，本地运行时由用户管理。需要远程存储时，可以接入网关。客户端会自行核验结果，无需信任网关。当前源码使用类型化认证，各项目发布时分别锁定依赖版本。

## MALT Core SDK {#malt-core-sdk}

[DeWebProtocol/malt-core](https://github.com/DeWebProtocol/malt-core) 负责 `derivation`、`auth/tree`、`engine`、`traversal`、`sdk/authentication`、承诺后端、规范根 CID、传输格式和本地验证。算法使用 `auth/arcset/materializer` 中的有限能力。旧 Map/List 适配器、模块根外观、聚合 Store 以及 Resolve/Read 和客户端根接口已移除。持久化 ArcTable、CAS、HTTP、UnixFS 和信任策略由外层管理。

Core `v0.0.13` 提供可选的 [sdk/object 接口](https://github.com/DeWebProtocol/malt-core/blob/v0.0.13/docs/guides/objects.md)。应用可以组合映射、列表、不可变字节叶子和自定义结构，对可达引用作承诺，再收集图增量。持久化、发布和根接受策略由调用方控制。

映射布局 1 一起认证非空标签和目标，坐标用于路由。不同标签落在同一完整坐标时报告冲突。列表布局 2 认证按索引排列的目标。两种布局的内部子单元都由 `0x02` 和原始子承诺组成。根为整棵树指定布局与向量承诺配置。

[malt-ts](https://github.com/DeWebProtocol/malt-ts) 提供 TypeScript 和 JavaScript API、浏览器 Worker 及可复现的 WASM 分发。[JavaScript SDK](/docs/sdk) 包含存储桶会话、数据提供方、密钥管理、本地验证器和写入器。本网站验证器锁定 SDK `0.0.9-rc.7` 的[提交 e8a63e1](https://github.com/DeWebProtocol/malt-ts/tree/e8a63e12a2ebabe46a2e6f9b17f6a0874bc846bf)，绑定已发布的 Core `v0.0.13`。

## 网关 {#gateway}

[托管服务](/service)提供可选的执行和存储能力。网关嵌入 Core 执行器，实现 ArcTable、KV 和 CAS，公开类型化查询、候选状态和批处理路由。禁用托管账户时，本地集成也可开放无作用域的候选物化和 CAS 写入。

托管部署通过认证和存储桶权限保护查询、写入和物化。Nginx 无需凭据即可处理不可变内容的 `GET|HEAD /api/v1/cas/{cid}` 请求。Studio 按已认证的 CID 核验返回内容。每个执行域分别组合原生 MALT、CAS 与兼容 Merkle DAG 的能力。命名根的发布策略不替调用方选择查询根。客户端自行提供可信根，在本地检查每项结果。

## 公共节点 API {#public-node-api}

本地运行时的 [nodeapi](https://github.com/DeWebProtocol/malt/blob/701fd7f92ce8ba5358e5416319af1aa7e59049fb/docs/node-api.md) 在 Core 之上规定独立于传输方式的认证、CAS 和数据集接口。网关进程内服务和 HTTP 客户端遵循相同约定。本地与混合适配器实现 CAS。托管服务为每项操作检查调用方权限及存储桶生命周期。

物化、分支发布、观察远程分支头与接受根是四种独立操作。这些 API 本身不提供完整的离线认证存储或新复制引擎。`nodeapi` 和 `nodeapi/nodetest` 已取代旧 `transport/capability` 包。

## 用户控制的本地运行时 {#user-controlled-local-runtime}

[DeWebProtocol/malt](https://github.com/DeWebProtocol/malt) 提供 `malt` 命令和本地守护进程。Go 模块名仍为 `github.com/dewebprotocol/malt-client`。运行时将 UnixFS 路径拆成路径段，核验认证结果和内容 CID，并在明确接受之前将网关产生的根视为候选。`malt add --target merkle-dag` 可导入兼容 IPFS 的 UnixFS，返回 DAG CID，不生成 MALT 根或 ProofList。

网关 HTTP 提供认证、批次回执、存储桶分支头和远程 CAS。CAS 也可选择有容量限制的本地持久存储，或以网关为主且核验 CID 的混合缓存。Linux 守护进程可通过 FUSE 挂载已接受的远程视图。默认只读，也可显式配置写回。本地暂存、fsync 日志、候选计算和根接受相互独立。点对点传输和其他平台挂载仍待实现。

[MALT Studio](https://github.com/DeWebProtocol/malt-web/tree/react/studio) 通过同源 `/api` 访问存储桶和不可变内容，提供预览与上传。Studio 独立锁定浏览器 SDK，通过 WebAssembly 在本地验证结果。网关单独选择审核过的 Studio 构建。

## 软件包分工 {#package-map}

以下网关路径指自行部署的 Go 实现。

| 仓库或软件包 | 主要职责 |
| --- | --- |
| `malt-ts` 和 [malt-extension](/extension) | 浏览器 SDK、WASM、Worker，以及扩展签名审批与加密文件管理 |
| `malt-core/protocol`、`auth/arcset` | 认证格式和规范关系集 |
| `malt-core/auth/arcset/materializer` | 查询、更新、快照、迭代的有限能力 |
| `malt-core/auth/tree`、`derivation`、`engine`、`traversal` | 认证树、坐标派生、描述符绑定与图遍历 |
| `malt-core/sdk/authentication`、`sdk/object` | 类型化请求、候选计算、批次与回执检查、对象构造 |
| `gateway/internal/arctable`、`kv`、`backend/embedded` | 持久化物化、执行器与 CAS |
| `gateway/internal/runtime`、`profile/*`、`policy/publication` | 执行域组合、原生与兼容接口隔离、命名根修订与冻结 |
| `malt/cmd/malt`、`internal/runtime`、`application/*` | 命令行、守护进程、备份、同步、挂载和验证写回 |
| `malt/nodeapi`、`nodeapi/nodetest` | 共享能力与约定测试 |
| `malt/transport`、`transport/local`、`transport/hybrid` | 网关 HTTP、本地与混合 CAS |
| `malt/trust`、`cache`、`journal` | 区分已接受根、候选根与观察到的根，管理缓存和操作意图 |
| `malt/filesystem/service`、`staging`、`mount`、`platform/fuse` | 绑定根的验证读取、可恢复的本地更改和挂载 |
| `malt/unixfs/*`、`malt/merkledag/*` | 文件语义、内容验证及兼容导入与链接重放 |
| `malt-evaluation` | 实验规程、原始产物、分析与结果溯源 |

## 写入与信任边界 {#mutation-limit}

写入器在本地计算候选根。精确批次回执确认提交的候选状态已持久化，不能充当可移植的状态转换证明。网关可以命名和冻结根。客户端仍要明确接受或独立认证新的可信根。

浏览器验证器的[来源记录](/verifier/PROVENANCE.json)列出 malt-ts 构建输入、Core 依赖和 WASM 构建工具链。具体集成版本决定可接受的根编码。
