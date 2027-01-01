---
tour:
  - name: 文件
    image: files
    text: 浏览文件夹、上传文件。每个存储桶（Bucket）都有自己的版本历史。
  - name: 存储桶
    image: buckets
    text: 每个项目都可以单独用一个存储桶。要打开加密文件，请使用 MALT 扩展。
  - name: 验证
    image: proof
    text: 查看当前快照，下载证明，直接在浏览器里验证。
---
# MALT Studio 入门 {#get-started-with-malt-studio}

[打开 Studio](https://gateway.deweb.world) 并登录。你可以从 **App Store** 安装应用，也可以点 **Create Bucket** 新建存储桶（Bucket），直接管理文件。每个存储桶单独保存一个应用实例的数据或一组文件。

如果文件含有敏感信息，请用 [MALT 扩展](/extension#manage-encrypted-files)加密后再上传。Studio 的普通文件和应用记录目前没有端到端加密。使用[托管服务](/service#snapshot-reads-and-payloads)时，知道内容标识符的人就能读取对应的未加密数据。

<!-- tool -->

## 体验应用 {#try-an-app}

1. 在 **App Store** 中选择应用，查看发布者和所需权限。
2. 点 **Install** 安装，再从应用列表中打开。
3. 点 **View app data** 查看应用保存的记录，点 **Open app** 回到应用。
4. 想把工作和生活分开？点 **New instance** 新建一个实例并取名，两个实例的记录互不影响。

浏览器会隔离不同的应用实例。每个实例只能读取自己的记录，在你有写入权限时才能请求修改。安装应用时，发布者拿不到你的账户凭据。

## 验证文件 {#inspect-a-file}

在文件菜单里点 **Proof**。如果有可导出的证明，点 **Download proof JSON** 下载，再用[验证工具](/tools/verify)在本地核对快照。验证和加密是两回事。如果还需要保密，请用扩展[加密文件](/extension)。

## 开发应用 {#build-an-app}

照着 [Studio 应用教程](/docs/apps)做一个清单应用。先用示例数据在本地试跑，再安装到 Studio。
