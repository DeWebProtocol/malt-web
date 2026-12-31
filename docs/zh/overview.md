# MALT 设计概览 {#malt-design-overview}

MALT 为开发者提供统一的数据模型。拿清单应用来说，开发者负责设计任务有哪些字段、如何编辑，用户拥有自己的清单，可以自己存储，也可以交给 MALT 托管。

## 从 C/S 到 C/Storage {#from-clientserver-to-clientstorage}

在传统的 C/S 架构中，应用调用服务器提供的业务接口，比如“完成任务”。服务器负责处理业务逻辑，并把修改写入服务商的数据库。

采用 MALT 的 C/Storage 架构后，清单应用在用户的设备上把任务标为已完成，再通过通用存储接口把记录写入用户的**数据池**。网关负责检查访问权限、存储数据，无需为清单应用单独开发接口。

读取任务要知道两件事。先用**根**选定要读的快照，再用**路径**找到任务。比如，勾选任务后，快照的根变了，任务的路径仍是 `tasks/first.json`。在 Studio 里，选定和验证快照的工作由 Studio 完成，应用只需提供相对于自身数据目录的路径。

[用清单、笔记和相册对比两种架构](/how-it-works)。

## 开始使用 {#get-started}

- [使用 Studio](/studio) 安装应用、查看记录。
- [开发 Studio 应用](/docs/apps)，从一个简单的清单应用入手。
- [使用 MALT 扩展加密文件](/extension)。Studio 普通记录目前没有端到端加密。
- [选择存储服务](/storage)或了解[本地运行时](/docs/runtime)。

## 开发者参考 {#developer-references}

- [Studio SDK 接口](/docs/studio-sdk)适用于 Studio 内的应用。
- [MALT JavaScript SDK](/docs/sdk)适用于独立浏览器客户端。
- [网关 HTTP API](/docs/api)适用于直接发送请求的客户端。

## 实现 {#implementation}

MALT Core 用图来描述数据，图中带名称的边表示对象间的关系。比如，文件本身可以和它在目录里的位置分开存储。客户端通过[证明](/docs/prooflists)核对服务器返回的记录是否属于指定版本。

`malt-core` 负责认证，`gateway` 负责服务端持久化，`malt` 负责用户控制的信任状态、守护进程及 UnixFS，`malt-web/studio` 提供浏览器界面。具体支持哪些功能，要看项目实际使用的版本。仓库中的改动不一定已经发布。

本地运行时同时支持 MALT 认证的 UnixFS 和兼容 IPFS 的 Merkle DAG 导入。两种导入方式各自独立。仅凭 DAG 根，不能按 MALT 的规则验证证明。

## 核心思路 {#core-claim}

在 Merkle DAG 中，父对象记录了子对象的标识。这种结构适合存放不变的内容。要是改了父子关系，可能就得逐级重写上层对象。路径越深，读取时要访问的对象也可能越多。

- 应用提交标签与目标的绑定，并派生认证坐标。
- 独立认证树对坐标作承诺并验证证明。
- 根描述符选择 Prefix 或 Positional 布局。
- KZG 和 IPA 提供承诺后端。
- `engine` 和 `traversal` 通过有限的物化接口组合基本操作。
- `malt.authentication/5` 携带明确查询和可在本地验证的证据。
- 写入端生成候选状态和精确的物化批次。
- 不可变内容仍以普通 CAS 数据保存。

在 MALT 中，对象之间的关系可以单独维护和验证。如果应用嵌套了多个根，更新仍可能影响上层对象。评估成本时，内容、索引和承诺三部分都要算进去。

## 内容存储、关系认证与执行 {#three-separated-concerns}

```text
Payload storage       Arc authentication          Execution and access
CAS objects + CIDs    typed arcs + VC proofs      layouts, ArcTable, caches,
        |              auth/tree               executors, gateways
        |                     ^                            |
        +--- payload CID -----+--- result + ProofList -----+
```

Core 的通用认证 API 位于 `sdk/authentication`，图构造可使用 `sdk/object`。认证树、坐标派生、引擎和图遍历由不同模块实现。Core 不包含持久化的 ArcTable、CAS、HTTP 服务、守护进程或 UnixFS。

UnixFS 在这些基本能力上组合扁平和分层布局。对象的 Map 和 List 构造器遵循相同的认证约定。

## 读取接口 {#read-interface}

```text
Authenticate(root, label steps, operation) -> authentication result
Verify(request, result) -> valid / invalid
```

调用方选择根。服务端运行时可以加速解析和组装证明，读取端依据传入的根和原始请求核验结果。

## 写入接口 {#write-interface}

应用准备好要写入的状态后，写入端在本地计算候选根，再严格按提交顺序将候选状态写入存储。

```text
Prepare / Apply / Export -> candidate
MaterializeBatch(exact ordered candidates) -> durable receipt
```

写入回执记录了执行结果。仅凭回执无法证明状态转换正确，服务器也不能替客户端决定信任哪个分支头。详见[接口边界](/docs/api)。

## Core 的职责范围 {#what-malt-does-not-own}

Core 不负责选择最新根、发布权威分支头、保证新鲜度、裁决多方写入冲突、保证全局可用性或定义租户与配额策略。应用和部署方负责这些策略，托管服务由网关实现。

当前源码已移除旧版 Map/List、Resolve/Read、客户端根和 Artifact 兼容接口。项目尚未进入测试阶段，各个包分别锁定依赖、独立发布。

## 继续阅读 {#where-to-go-next}

- [结构与身份耦合的问题](/narrative/problem)
- [MALT 抽象模型](/narrative/abstraction)
- [网关 HTTP API](/docs/api)
- [认证证明](/docs/prooflists)
- [MALT UnixFS 应用模型](/docs/unixfs-layout)
