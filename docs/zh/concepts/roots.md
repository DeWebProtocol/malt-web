# 根与证明列表 {#roots-and-prooflists}

每个根都对应一份已提交的结构快照。验证查询结果时，先要确定依据的是哪份快照。更多背景见[运行时与仓库分工](/docs/runtime)、[网关 HTTP API](/docs/api)和[认证证明](/docs/prooflists)。

## 以根为起点读取 {#root-centric-read}

```text
Authenticate(root, label steps, operation) -> authentication result
Verify(request, result) -> valid / invalid
```

调用方可以从应用清单、带签名的发布记录、发布渠道、共识协议或本地工作流中取得根。具体怎样发布根，由应用自行决定。

## ProofList {#prooflist}

服务端或本地运行时会把查询所需的证据整理成一份 ProofList。客户端用它来核对返回结果是否与指定的根和原始查询一致。

- 即使服务器出错或状态过时，读取端也能在本地拒绝无效结果。
- 应用自行选择可信的根。
- 由应用或部署方判断版本是否足够新。

## 快照正确性 {#snapshot-correctness}

验证通过，说明结果与可信根对应的快照一致。至于这是不是最新版本、如何发布和合并新版本，仍由应用或部署方决定。
