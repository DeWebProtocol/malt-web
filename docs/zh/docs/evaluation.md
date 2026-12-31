# 评估与基准规程 {#evaluation-and-benchmark-protocol}

[DeWebProtocol/malt-evaluation](https://github.com/DeWebProtocol/malt-evaluation) 的根模块包含当前的评估工具。运行 `malt-eval-next` 前，需要指定初始状态、运行计划和请求计划。实验结束后，可以用核验过的原始数据重新生成分析结果。

- **Core 适配器**在内存物化状态上调用公开认证 API，按参考数据核验结果。测量不含 HTTP、CAS 内容传输、持久化及应用信任策略。
- **产品适配器**使用运行时或网关提供的版本化外部执行器。实验声明的能力必须通过实际握手确认。缺少能力时实验报错，不能用 Core 测量代替文件、浏览器或部署服务实验。

`go.mod`、二进制标识、编译后的锁定文件和原始清单记录了选择的实现。实验版本可能与浏览器 SDK 锁定的版本不同。本地 `go.work` 兼容性构建不能替代发布溯源。网关负责产品端到端正确性，评估器负责可复现测量与统计分析。

本页中的评估器源码链接需要仓库访问权限。公开说明仅介绍测量边界，不包含内部执行计划或原始实验记录。

## 当前命令和证据 {#current-commands-and-evidence}

流程依次为 `compile`、`preflight`、`run`、`validate` 和 `analyze`。计划声明状态、独立运行、请求与测量边界。报告保留失败、分层权重、接受情况、成功条件下的分布和配对置信区间。`fake-fixed` 等诊断适配器仅用于检查框架。

`malt-eval-replay` 独立统计非 MALT 的 Git 重放，包括嵌套 Merkle DAG、嵌套 HAMT 和扁平路径 HAMT。源数据、派生数据和保留存储采用各自的统计约定。

目前包含 Core 机制与共享 ArcSet 适配器、本地运行时文件读取和持久化网关关系读取。完整 HTTP、CAS、CAR、浏览器读路径、在线构建和更新，以及完整资源和历史计量仍需对应实现与证据。详见[实现矩阵](https://github.com/DeWebProtocol/malt-evaluation/blob/5045dc112df46633c65e231de3dee36d6484ed17/docs/evaluation-next-implementation.md)。

`freeze` 将确认性抽样绑定到单独验证的预实验。发布集成、正式 E0 和论文主张所需证据仍需单独完成。在满足这些要求前，报告保持 `publication_eligible=false`。请参阅[说明文档](https://github.com/DeWebProtocol/malt-evaluation)及[可执行规程](https://github.com/DeWebProtocol/malt-evaluation/blob/5045dc112df46633c65e231de3dee36d6484ed17/docs/evaluation-next.md)。

## 已退役的编排方式 {#retired-orchestration}

Phase-0 注册器 `malt-eval-plan` 和旧版论文专用锁定、调度命令已退役。源码保留在提交 `47f01dda4092485e7bd058d214c00feb43c33b2d`。历史执行器和验证器仍采用原有格式，新调度器不会自动回退。详见[退役记录](https://github.com/DeWebProtocol/malt-evaluation/blob/5045dc112df46633c65e231de3dee36d6484ed17/docs/retired-orchestration.md)。

## 冻结的 v0.0.5 测试框架 {#frozen-v005-harness}

下文记录 v0.0.6 之前的历史约定，不能当作当前命令说明或论文结果。源码可从[独立导入提交](https://github.com/DeWebProtocol/malt-evaluation/commit/774854b5d90c1ba5d57c3d74619dd97a78fd9dcf)、仓库历史和 [MALT v0.0.5 发布记录](https://github.com/DeWebProtocol/malt-core/releases/tag/v0.0.5)恢复。历史文件仅用于溯源。

## 比较系统 {#systems}

- `maltflat` 使用完整路径扁平映射、列表语义和 CAS 不可变内容。
- `merkledag` 使用基础目录的 IPLD UnixFS。
- `hamt` 使用 HAMT 目录的 IPLD UnixFS。

`maltflat` 是历史结果标签。当前运行时与产品测试使用 `flat-v1` 或 `rooted-v1` 标识具体布局。历史读取命令这样选择系统。

```text
--systems maltflat,merkledag,hamt
```

HAMT 是目录或映射基线，大文件内容布局另行比较。

## 冻结的 v0.0.5 执行器 {#frozen-v005-framework-runner}

当前分支不再编译或维护该执行器。历史入口如下。

```text
malt-eval run --plan <plan.json> [--out <dir>] [--run-id <id>]
```

运行目录包含各套件的原始 JSONL、`manifest.json`、日志和汇总 CSV。`malt-eval schema` 可列出运行计划、清单、写入轨迹、读取请求、CAS 成本、证明与存储开销及公共字段的内置格式。

## 读取延迟 {#read-latency}

以下是历史命令。

```text
malt-eval read --config <config> \
  --systems maltflat,merkledag,hamt \
  --fixture <name> \
  --iterations <n> \
  --arc @payload=<cid> \
  [--depth <d>] \
  [--small-bytes <bytes>] \
  [--large-bytes <bytes>] \
  [--range <http-range>]
```

- `resolve_path` 解析确定性小文件路径，返回目标和 MALT ProofList，或 IPLD 的遍历证据。
- `content_range` 读取确定性大文件区间，返回内容和历史 `list_range` 证明，或 IPLD 的遍历证据。

应记录端到端时间、CAS GET 次数与字节数、ArcTable 单次和批量查询次数、ProofList 步数、证据项数、证据字节数和范围内容字节数。基线证据按验证方重建所需的 DAG 或 HAMT 遍历块统计。

## 写放大 {#write-amplification}

历史框架入口和专项辅助命令如下。

```text
malt-eval run --plan <plan.json>
```

```text
malt-eval write \
  --repo-path <repo> | --repo-url <url> \
  --repo-ref <ref> \
  --limit <n> \
  --systems maltflat,merkledag,hamt \
  --store-backend memory|fs|badger \
  --store-mode isolated|shared \
  --out <result.jsonl>
```

每条 JSONL 对应一个系统处理一次源提交后的状态。源提交提供当前文件与字节数、目录统计、路径深度和文件变更。历史轨迹、适配器、测试和产物属于退役的评估器。

必须计入累计认证字节、元数据、内容、对象或记录、ArcTable 记录或增量及其字节数、承诺和根的元数据，以及尝试写入和实际新增持久化量。主比较需覆盖 ArcTable 与承诺开销。

## 实验产物状态 {#artifact-status}

首次冒烟测试早于三系统格式，仅验证了 MALT 读取流程，缺少后续的 `system` 与 `evidence_item_count`。新结果要记录机器、操作系统、CPU、内存、Go 版本、CAS 延迟配置、预热、运行次数及统计汇总策略。

历史重建用于论文前须预先声明证据用途并核对来源。冻结的 v0.0.5 记录不能代替符合当前要求的新实验。
