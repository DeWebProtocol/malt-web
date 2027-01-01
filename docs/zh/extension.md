# MALT 扩展 {#malt-extension}

管理普通 UnixFS 存储桶，直接打开 [MALT Studio](https://gateway.deweb.world) 就可以了。如果想让浏览器扩展保管签名密钥，或在单独的标签页里管理**端到端加密的存储桶**，请先安装 MALT 扩展。

## 安装开发预览版 {#install-the-developer-preview}

准备 Chromium 137 或更高版本、Node.js 24 和 npm。下载并解压[扩展源代码](https://github.com/DeWebProtocol/malt-extension/archive/e95476f9493c38fda995145beffcf68cb828680b.zip)，进入项目目录运行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm test
```

打开 `chrome://extensions`，启用**开发者模式**，选择**加载已解压的扩展程序**，选中生成的 `dist` 目录。将扩展固定到工具栏。

默认网关为 `https://gateway.deweb.world`。使用私有部署时请参考[网关配置指南](https://github.com/DeWebProtocol/malt-extension/tree/e95476f9493c38fda995145beffcf68cb828680b#configure-the-gateway)，在 **Gateway settings** 填写 HTTPS 源地址并选择 **Save Gateway**。切换网关会断开活动会话并锁定加密标签页。

## 用扩展为 Studio 中的修改签名 {#sign-changes-in-studio}

1. 等待写入完成，在 **Profile → Key provider** 选择 **Use extension**。
2. 打开普通存储桶，批准前核对网关、账户、租户、应用、存储桶和请求的权限。读权限允许浏览，写权限还允许签名。
3. 可以只授权这一次，也可以让扩展记住你的选择。要撤销授权，请打开扩展的 **Bucket permissions**。

签名提交中会注明使用了哪把密钥。网关还会单独检查账户和存储桶权限。拒绝授权后，Studio 会停止操作，不会自动改用其他签名方式。

## 管理加密文件 {#manage-encrypted-files}

1. 在扩展中选择 **Open encrypted files**，核对网关地址，输入账户的 **Gateway API key**，选择 **Connect**。如需 API 密钥，请联系网关运营方。
2. 新建时选择 **New Bucket**，命名并选择 **Create**。选择 **Generate recovery key**，妥善备份后再选择 **Initialize Bucket**。
3. 打开已有存储桶时，选中它，输入对应的**恢复密钥**并选择 **Unlock**。也可以从 Studio 选中加密存储桶，打开扩展。
4. 用完后选择 **Lock Bucket**。断开连接或关闭标签页可结束 API 密钥会话。已解密的下载文件仍保留在设备上。

::: warning 请妥善保管恢复密钥
API 密钥用来验证账户身份，解锁文件还需要存储桶的恢复密钥。请单独备份恢复密钥，丢失后可能无法找回文件。
:::

文件名和路径在目录清单中加密。网关可以看到存储桶名称、密文大小和版本活动。恢复密钥和解密后的内容均留在扩展中。
