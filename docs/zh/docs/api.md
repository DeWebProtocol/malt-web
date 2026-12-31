# 网关 API 边界 {#gateway-api-boundaries}

Studio 内的应用请使用 [Studio SDK 接口](/docs/studio-sdk)，独立浏览器客户端可参考 [MALT JavaScript SDK](/docs/sdk)。

网关负责 HTTP、授权、持久化、内容存储与发布。Core 定义类型化认证请求、证明、候选状态和精确回执。客户端选定预期的根与查询，并在本地验证结果。

| 路由 | 用途 |
| --- | --- |
| `POST /v1/authentication/query` | 解析标签序列、证明绑定或认证元素索引区间 |
| `GET /v1/authentication/updates/{root}` | 为新启动的写入会话取得绑定 |
| `POST /v1/authentication/updates` | 根据基础根、目标根和绑定变更重建候选状态 |
| `POST /v1/authentication/update-batches` | 原子应用一批变更并返回精确回执 |
| `POST /v1/authentication/candidates` | 在非托管集成中物化完整候选状态 |
| `POST /v1/authentication/batches` | 按顺序原子物化一批候选状态并返回精确回执 |
| `POST /v1/cas` | 在允许非托管写入的部署上存储内容 |

托管访问使用 `/v1/buckets/{bucket}/authentication/...`，并受相应的存储桶权限限制。Studio 与 API 同源。本网站的公开工具不发送账户凭据。需要令牌的评估路由仅供显式选择的本机评估实例使用。详见[服务边界](/service#snapshot-reads-and-payloads)。

```json
{
  "profile": "malt.authentication/5",
  "root": "<caller-selected MALT Root CID>",
  "steps": [],
  "operation": "resolve"
}
```

`steps` 最多包含 256 个非空、以 Base64 编码的标签。空数组 `[]` 解析初始根。位置索引使用 8 字节大端无符号整数编码。绑定请求还要提供非空 `label`。区间请求需要 `start`，可选的 `end` 是不包含在内的上界。格式与验证规则以 [Core 认证约定](https://github.com/DeWebProtocol/malt-core/blob/v0.0.13/docs/spec/authentication-contracts.md)为准。

[Core 批处理规范](https://github.com/DeWebProtocol/malt-core/blob/v0.0.13/docs/spec/authentication-batches.md)定义完整候选状态 `malt.authentication/6`、批次 `malt.authentication-batch/3` 和回执 `malt.authentication-receipt/3`。回执必须绑定提交的事务、基础根、目标根、批次摘要及持久化边界。回执记录物化结果，不能独立证明状态转换或授权提升信任根。

旧版 Map/List、Resolve/Read、客户端根与远程验证器入口已移除。浏览器包的发布仍独立绑定已发布的 Core 版本，仅锁定源码不能代表正式发布。
