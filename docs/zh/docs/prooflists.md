# 类型化认证证明 {#typed-authentication-proofs}

发起 `malt.authentication/5` 查询时，应用要指定根、标签序列和操作类型（`resolve`、`binding` 或 `range`）。执行方会返回遍历路径的证据。如果请求的是绑定或区间，还会附上相应的证据。Core 对照原始请求就能核验结果，验证时无需访问网关、CAS 或 ArcTable。

```text
Authenticate(request) -> result
Verify(request, result) -> valid / invalid
POST /v1/authentication/query -> authentication result
```

认证树处理坐标和目标。`derivation` 将应用标签转换为坐标，`engine` 应用根选定的配置，`traversal` 组合多个标签查询。

## 显式选择内容 {#explicit-payload-selection}

空的 `steps` 数组查询根本身。UnixFS 使用普通标签 `@payload`（Base64 为 `"QHBheWxvYWQ="`）定位内容。保留名称和内容发现由应用定义。

扁平布局以完整路径作为标签，可直接指向内容或目录清单。若目标仍为 Prefix 根，应用需显式追加内容选择器。Positional 根直接提供认证过的序列元数据和区间。

## 内容字节与信任 {#payload-bytes-and-trust}

区间证据绑定元素索引范围、有序 CID、数量和可选的元数据 CID。应用需验证并解码元数据，按自己的分块布局检查下载的块、长度和切片。仅验证证明无法确认显示缓冲区中的字节。

证明相对于调用方所选快照有效，无法证明版本最新、发布状态、可信根接受状态或可移植的状态转换。[公共验证器](/tools/verify)每次检查一个明确查询。导入的请求需由用户确认预期根和查询。
