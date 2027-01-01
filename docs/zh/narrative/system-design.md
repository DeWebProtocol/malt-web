# 系统设计 {#system-design}

一次查询由网关和客户端分工完成。网关负责存储数据、执行查询并返回结果。客户端选定根，调用 MALT Core 在本地核验结果。本地运行时管理密钥、已接受的根和候选根，也负责处理应用的数据布局和验证内容。

## 系统分工 {#separated-system-concerns}

```text
Payload plane       Portable authentication kernel       Execution plane
CAS + payload CIDs  opaque labels, coordinate trees,       application layouts,
                    commitments and query verification   ArcTable, gateways
```

应用适配器把路径和变更转换为显式标签和写入操作。Core 的 `sdk/authentication` 组合这些操作，应用策略、持久化与 HTTP 由外层负责。

## Core 模块 {#core-modules}

- `derivation` 按根声明的规则编码标签。
- `auth/tree` 使用前缀或位置布局认证坐标绑定。
- `auth/commitment` 提供承诺、打开和验证操作。
- `engine` 把算法绑定到完整根描述符。
- `traversal` 跨根组合显式标签步骤。
- `sdk/authentication` 与宿主适配器向原生和浏览器调用方提供查询、写入与会话操作。
- `sdk/object` 提供可选的 Go Map、List、Immutable 和自定义对象构造器。

键值数据和序列数据是上述布局的应用方式。每个根选择确切的输入规则和受支持的 KZG 或 IPA 承诺配置。对象 API 不会自动解析字符串路径。

## ArcTable 与物化 {#arctable-and-materialization}

Core 算法使用 `auth/arcset/materializer` 下有限的查找、更新和快照能力。网关中的持久化 ArcTable 恢复回答查询和生成证明所需的状态。旧的聚合 Store 已移除。

物化状态默认不可信。索引、存储前缀、缓存与恢复记录可以加速执行，但不能代替基于根的验证。无论绑定来自缓存还是持久存储，客户端都要检查有效性。

## 查询、写入器与回执 {#queries-writers-and-receipts}

```text
Authenticate(root, label steps, operation) -> authentication result
Verify(request, result) -> valid / invalid
Prepare / Apply / Export -> locally computed candidate
MaterializeBatch(exact ordered candidates) -> exact durable receipt
```

查询支持解析、绑定和区间。应用自行构造或独立核对请求，再验证结果。写入回执标识实际持久化的精确批次，不能独立证明状态转换或把候选根提升为应用信任的根。见[类型化接口约定](/docs/api)。

## UnixFS 应用布局 {#unixfs-application-layouts}

UnixFS 负责路径解析、规范目录清单、分块和内容验证。扁平和分层策略都可以组合前缀键绑定、位置分块和不可变内容对象。

完整路径可以是单个标签，也可由应用生成多步根选择器。若目标是带载荷的 Prefix 根，读取端显式查询 `@payload`。直接指向内容或清单时无需追加标签。保留名称由应用或对象 SDK 管理。

区间证据认证总数、可选元数据 CID 和选中的元素 CID。UnixFS 核验元数据 JSON，把字节范围转换成元素索引，再核验下载的块并组装请求区间。见 [UnixFS 布局指南](/docs/unixfs-layout)。

[Core 仓库](https://github.com/DeWebProtocol/malt-core)定义认证语义，[本地运行时](https://github.com/DeWebProtocol/malt)实现 UnixFS 和 CLI，其 Go 模块路径仍为 `github.com/dewebprotocol/malt-client`。当前源码采用 `malt.authentication/5`，部署版本以具体锁定的依赖为准。
