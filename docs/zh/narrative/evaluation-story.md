# 评估思路 {#evaluation-story}

当图中的关系频繁变化时，维护这张图要付出多大代价？MALT 原型把不可变的内容存入 CAS，因此评估时要把内容和元数据的开销分开统计。如果认证根相互嵌套，更新仍可能沿路径向上传播。比较时还要算上 ArcTable、索引和承诺的开销，才能判断总成本有没有降低。

当前执行器为 `malt-eval-next`，详见[评估规程](/docs/evaluation)。下面介绍计划比较的指标，实验结果还需另行验证。

## 读取延迟 {#read-latency}

读取延迟涵盖相对于根的路径解析、查询和大文件区间读取。

```text
Authenticate(root, label steps, resolve) -> destination + traversal evidence
Authenticate(root, label steps, index range) -> count + metadata CID + element bindings
Fetch and bind segment bytes -> requested byte interval
```

当前区间操作认证元素索引范围、数量、可选元数据 CID 与有序元素 CID。UnixFS 核验应用 JSON，将字节范围映射为索引范围，按选定根验证区间，再计算分块哈希并切片。证明验证和内容核验分别计量。旧的 `list_range` 与 `VerifyRangeBody` 已移除。

指标包括端到端延迟、CAS GET 次数和字节数、ArcTable 查找次数、获取深度、串行网络轮次、证据字节数、证明生成与验证延迟。Merkle DAG 的证据是验证方重建哈希所需的数据块，MALT 使用 ProofList，HAMT 使用目录查找的遍历块或证明。

## 写放大 {#write-amplification}

记录源变更和派生写入，包含 CAS 内容块与元数据块、ArcTable 记录或增量、承诺元数据、根或发布元数据及变化的对象数。主比较必须计入 ArcTable 和承诺开销。

## 成本分解 {#cost-breakdown}

读取可分解为服务端调度、ArcTable 查找、承诺证明、CAS 获取和客户端核验。写入包括布局转换、生成候选状态、更新 ArcTable 和承诺、写入 CAS 以及维护根和发布元数据。分项解释端到端成本，不能据此省略某项开销。

## 敏感性分析 {#sensitivity-studies}

可分别改变 ArcTable 覆盖或版本保留策略、承诺后端、块大小、目录扇出、文件大小、路径深度、版本深度和受控 CAS 延迟。关闭证明或进程内执行可提供下界，需明确标注并与主要结果区分。

## 后续的语义可达性演示 {#deferred-semantic-reachability-demo}

反向关系、跨对象关联和同一内容的多种视图可以展示 MALT 的表达能力。定量评估的重点仍是读取延迟、写放大和成本归因。

HAMT 是目录关系基线。比较大文件区间时，应对照 Merkle/UnixFS 和 MALT 的位置分块结构。只有路径经过 HAMT 分片目录时，HAMT 才影响目录查找。
