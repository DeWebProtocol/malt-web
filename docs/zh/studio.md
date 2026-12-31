---
tour:
  - name: 文件
    image: files
    text: 浏览文件夹，上传文件到有独立版本历史的工作区（Bucket）。
  - name: 存储桶
    image: buckets
    text: 用不同的存储桶管理项目，在 MALT 扩展里打开加密文件。
  - name: 验证
    image: proof
    text: 查看当前快照，下载可在浏览器中验证的证明。
---
# MALT Studio 入门 {#get-started-with-malt-studio}

[打开 Studio](https://gateway.deweb.world) 并登录。选 **App Store** 安装应用，或选 **Create Bucket** 管理普通文件。一个存储桶（Bucket）对应一个应用实例或一组文件。

敏感文件请使用 [MALT 扩展](/extension#manage-encrypted-files)。普通文件和 Studio 应用记录目前没有端到端加密。在[托管服务](/service#snapshot-reads-and-payloads)上，持有内容标识符的人可以获取相应的未加密数据。

<!-- tool -->

## 体验应用 {#try-an-app}

1. 在 **App Store** 中选择应用，查看发布者和所需权限。
2. 选择 **Install**，在你的应用列表里打开它。
3. 选择 **View app data** 查看记录，选择 **Open app** 返回。
4. 需要两套独立的记录时，选择 **New instance** 并命名。

每个实例在浏览器的隔离框架中运行，可以读取自己的记录。如果你有写入权限，应用可以请求修改。安装应用不会把你的账户凭据交给发布者。

## 检查文件 {#inspect-a-file}

打开文件菜单，选择 **Proof**。有可导出的证明时，选择 **Download proof JSON**，用[验证工具](/tools/verify)在本地检查快照内容。需要保护隐私时请使用[加密文件](/extension)。

## 开发应用 {#build-an-app}

跟随 [Studio 应用教程](/docs/apps)，先用示例记录在本地开发，再安装到 Studio。
