# 根与证明列表 {#roots-and-prooflists}

根标识一个已提交的结构快照，验证方据此核对结果。更多背景见[运行时与仓库分工](/docs/runtime)、[网关 HTTP API](/docs/api)和[认证证明](/docs/prooflists)。

## 以根为起点读取 {#root-centric-read}

```text
Authenticate(root, label steps, operation) -> authentication result
Verify(request, result) -> valid / invalid
```

调用方提供根。它可以来自应用清单、签名发布记录、发布渠道、共识协议或本地工作流。MALT 不规定这层发布机制。

## ProofList {#prooflist}

ProofList 是证明返回结果符合指定根下某个查询的证据，由服务端或本地运行时组装，客户端负责验证。

- 即使服务器出错或状态过时，读取端也能在本地拒绝无效结果。
- 应用自行选择可信的根。
- 版本新鲜度策略由 Core 之外的层负责。

## 快照正确性 {#snapshot-correctness}

MALT 验证的是相对于可信根的快照语义。根是否最新、如何发布、如何推进和合并版本，取决于应用或部署策略。
