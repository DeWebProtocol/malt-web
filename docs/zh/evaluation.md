# 评估 {#evaluation}

MALT 评估关注可验证读取的延迟、写放大和维护认证关系的成本。嵌套根更新仍可能影响祖先。声明的测量范围内应包含内容、关系物化、索引、承诺和发布元数据。

## 当前评估器 {#current-evaluator}

[malt-evaluation](https://github.com/DeWebProtocol/malt-evaluation) 使用 `malt-eval-next`，显式定义状态、运行和请求计划，核对执行器能力，保存原始产物并支持离线复现。Core 适配器测量内存认证。运行时和网关执行器各自提供特定产品能力。除非单独声明和测量，Core 结果不包括网络、内容传输和持久化。

其他系统的 Git 重放使用 `malt-eval-replay` 和独立的计量约定。早期 Phase-0 注册与论文专用调度命令已退役，历史产物保留原标识。

基础设施已实现不代表论文实验已完成。在满足发布、E0 与结论所需证据之前，报告保持 `publication_eligible=false`。详见[评估与基准规程](/docs/evaluation)。

## 比较时需要报告什么？ {#what-comparisons-must-report}

读取指标包括端到端延迟、接受与失败情况、获取轮次、字节数、证据大小、证明生成与验证开销。单独报告成功请求延迟，同时保留含失败和超时的分布。

写入指标包括源变更、派生结构和实际存储量，例如内容与元数据块、ArcTable 记录、承诺、根与索引写入，以及保留历史。尝试写入量与新增保留字节应分开计算。

[评估思路](/narrative/evaluation-story)说明这些比较维度，不代表已测得性能提升。

## 布局与历史结果 {#layouts-and-historical-results}

当前运行时支持 `flat-v1` 和 `rooted-v1` 两种 UnixFS 布局，实验应标明具体策略。历史 v0.0.5 的 `MALT-flat` 是当时的结果标签。

HAMT 用于目录或映射关系基线。比较大文件范围读取时要说明分块布局和内容验证工作。MALT 区间证据认证索引范围、数量、可选元数据 CID 和有序块 CID。客户端核验应用布局、哈希分块并组装所请求的字节区间。

[冻结的测试框架](/docs/evaluation#frozen-v005-harness)仅用于历史溯源。其格式、命令和结果不能改标为当前测量值。
