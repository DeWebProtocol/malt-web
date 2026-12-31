# JavaScript 与 TypeScript SDK {#javascript-and-typescript-sdk}

在 Studio 内开发应用，请使用 [Studio SDK 接口](/docs/studio-sdk)访问当前实例。下面的示例面向自行管理会话的客户端。

[MALT SDK](https://github.com/DeWebProtocol/malt-ts) 提供存储桶会话、密钥管理和本地认证。以下示例与公共验证器使用同一版本，Studio 独立选择 SDK。安装以下版本即可试用。

```sh
npm install https://github.com/DeWebProtocol/malt-ts/archive/e8a63e12a2ebabe46a2e6f9b17f6a0874bc846bf.tar.gz
```

```ts
import { bucket, writer, verifier, kms, provider } from '@dewebprotocol/malt'
```

| 模块 | 用途 |
| --- | --- |
| `bucket` | 列出或创建普通存储桶，打开会话并查看分支。 |
| `writer` | 用 `writer.create()` 启动 WASM 写入器，计算候选根。 |
| `verifier` | 用 `verifier.verify()` 根据自己的请求核验结果。 |
| `kms` | 选择内置、扩展或自定义签名提供方。 |
| `provider` | 选择数据来源或连接本地守护进程。 |

仅需验证时，从 `@dewebprotocol/malt/verifier` 导入 `{ verifier }`。各模块有独立子路径。导入包不会启动 Worker 或打开签名会话。

## 试用本地存储桶 {#try-a-local-bucket}

在可信的浏览器应用中运行以下代码。内存提供方保存测试元数据和分支信息，不会请求网关或持久化文件。

```ts
import { bucket, kms, provider } from '@dewebprotocol/malt'

const data = provider.memory()
const docs = await bucket.create({ provider: data, name: 'Docs' })
const session = await bucket.open(docs.id, {
  provider: data,
  kms: kms.builtin()
})
try {
  console.log(await session.branches())
} finally {
  await session.close()
}
```

## 连接托管存储桶 {#connect-to-a-managed-bucket}

在网关指定的可信 Studio 源上登录，安装 [MALT 扩展](/extension)。将 `bkt_example` 替换为你的账户可读取的普通存储桶 ID。

```ts
import { bucket, kms, provider } from '@dewebprotocol/malt'

const data = provider.gateway(window.location.origin)
const signer = kms.extension()
try {
  const session = await bucket.open('bkt_example', {
    provider: data,
    kms: signer,
    appId: 'unixfs',
    access: 'read'
  })
  try {
    const head = await session.head()
    console.log(head.revision)
  } finally {
    await session.close()
  }
} finally {
  signer.disconnect()
}
```

扩展会核对 Studio 源、账户、应用、存储桶和权限。只有需要签署提交或创建分支时才请求 `access: 'write'`。返回的分支头反映网关当前观察到的状态，信任前应根据应用选定的根验证证据。

加密文件由扩展的[文件管理器](/extension#manage-encrypted-files)处理。自定义密钥适配器、宿主授权和守护进程控制 API 详见 [SDK 参考](https://github.com/DeWebProtocol/malt-ts/tree/e8a63e12a2ebabe46a2e6f9b17f6a0874bc846bf#application-modules)。
