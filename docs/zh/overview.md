# MALT 设计概览 {#malt-design-overview}

MALT 定义统一的数据模型。开发者决定如何表示任务、笔记和照片。用户拥有自己的记录，可以使用自有存储或 MALT 的托管存储。

## 从客户端与服务器到客户端与存储 {#from-clientserver-to-clientstorage}

传统 C/S 应用通过服务器提供“完成任务”等业务接口。服务器执行业务逻辑，读写应用提供商的数据库。

在 MALT 的 C/Storage 架构中，应用在用户设备上执行这些逻辑，通过通用存储接口把记录写入用户的**数据池**。用户可以自行存储或使用 MALT 托管。网关负责访问控制和数据存储，无需为任务应用定制接口。

**根**标识一份快照，**路径**定位其中的记录。完成任务后，根会改变，路径 `tasks/first.json` 保持不变。在 Studio 中，宿主选择并验证快照，应用使用相对于自身数据目录的路径。

[用任务、笔记和照片对比两种架构](/how-it-works)。

## 开始使用 {#get-started}

- [使用 Studio](/studio) 安装应用、查看记录。
- [开发 Studio 应用](/docs/apps)，用任务清单体验数据模型。
- [使用 MALT 扩展加密文件](/extension)。Studio 普通记录目前没有端到端加密。
- [选择存储服务](/storage)或了解[本地运行时](/docs/runtime)。

## 开发者参考 {#developer-references}

- [Studio SDK 接口](/docs/studio-sdk)适用于 Studio 内的应用。
- [MALT JavaScript SDK](/docs/sdk)适用于独立浏览器客户端。
- [网关 HTTP API](/docs/api)适用于直接发送请求的客户端。

## 实现 {#implementation}

MALT Core 用带名称的关系组成图。客户端可以用[证明](/docs/prooflists)检查服务器返回的记录是否符合指定版本。文件内容和组织文件的关系可以分开存储。

`malt-core` 负责认证，`gateway` 负责服务端持久化，`malt` 负责用户控制的信任状态、守护进程及 UnixFS，`malt-web/studio` 提供浏览器界面。实际行为取决于集成所锁定的版本，源码迁移与正式发布分开管理。

本地运行时同时支持 MALT 认证的 UnixFS 和兼容 IPFS 的 Merkle DAG 导入。这两种目标独立，DAG 根不会自动获得 MALT 的证明语义。

## 核心思路 {#core-claim}

Merkle DAG 将遍历结构隐含在父对象内容里。不可变内容适合这种结构，但修改关系时可能需要重写祖先，读取开销也会随深度增加。

- 应用提交标签与目标的绑定，并派生认证坐标。
- 独立认证树对坐标作承诺并验证证明。
- 根描述符选择 Prefix 或 Positional 布局。
- KZG 和 IPA 提供承诺后端。
- `engine` 和 `traversal` 通过有限的物化接口组合基本操作。
- `malt.authentication/5` 携带明确查询和可在本地验证的证据。
- 写入端生成候选状态和精确的物化批次。
- 不可变内容仍以普通 CAS 数据保存。

MALT 使关系维护显式且可验证。应用嵌套多个根时，更新仍可能改变祖先。评估需计入内容、索引和承诺的维护成本。

## 三项独立职责 {#three-separated-concerns}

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

应用准备状态，写入端在本地计算候选根，然后按精确顺序物化。

```text
Prepare / Apply / Export -> candidate
MaterializeBatch(exact ordered candidates) -> durable receipt
```

写入回执记录执行结果，无法独立证明状态转换的正确性，也不赋予服务器决定可信分支头的权力。详见[接口边界](/docs/api)。

## Core 的职责范围 {#what-malt-does-not-own}

Core 不负责选择最新根、发布权威分支头、保证新鲜度、裁决多方写入冲突、保证全局可用性或定义租户与配额策略。应用和部署方负责这些策略，托管服务由网关实现。

当前源码已移除旧版 Map/List、Resolve/Read、客户端根和 Artifact 兼容接口。项目尚处于测试前阶段，各包独立锁定和发布。

## 继续阅读 {#where-to-go-next}

- [结构与身份耦合的问题](/narrative/problem)
- [MALT 抽象模型](/narrative/abstraction)
- [网关 HTTP API](/docs/api)
- [认证证明](/docs/prooflists)
- [MALT UnixFS 应用模型](/docs/unixfs-layout)
