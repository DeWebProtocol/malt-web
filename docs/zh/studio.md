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

## 共享一个存储桶 {#share-one-bucket}

以下操作需要网关支持账户共享。建议先创建一个独立、未加密的样例桶。接收者可能读到**桶内全部项目和此前的版本**。

- **邀请协作者。** 请对方在同一网关的 **Profile → Sharing** 复制账户 ID。选择自己的桶，打开 **Manage access**，邀请其读取或读写。写者能发布修改。对方需在七天内到 **Invitations to me** 接受邀请。七天是邀请期限，加入后的权限持续到移除为止。你可以在原处撤回邀请、改角色或移除成员。
- **接入工具。** 在 **Profile → Read access → Manage tokens** 核对桶 ID，填写用途并设置有效期。凭据只能在创建后下载，请妥善保管。轮换时先创建并验证新凭据，再撤销旧凭据。撤销能阻止凭据继续请求，无法收回已下载的内容，也不会隐藏公开 CID。
- **管理登录。** 解绑 Google 之前先确认密码或另一把通行密钥可用。丢失设备时单独撤销设备登录。删除签名密钥标签只会移除显示名称。请另行保管加密数据的恢复材料。

## 审批一项 Todo 任务 {#approve-a-todo-task}

在与 Agent 隔离的可信设备上登录 Studio。只给 Agent 专用存储桶的短期只读凭据。打开官方 Todo 应用，从 Studio 顶栏选择 **Agent 审批**，首次使用时设置本机审批密钥。将请求 ID 交给 Agent，十分钟内把返回的提案粘贴到同一个对话框。

核对签名账户、任务、版本和当日小票，点击 **验证身份并完成**。设备验证通过后只签署这次变更。若有人抢先修改，Studio 会保留冲突副本。断线后先核对上次提交，避免重复操作。Todo 应用内部的提案入口只用于定位任务，审批必须在 Studio 中进行。

## 找回历史版本 {#find-a-version}

在桶设置打开 **Preferences**，选择 **Latest version** 后默认只展示最新提交。在 **Branches** 中点 **Show history** 可展开历史。此设置不影响冲突副本和存储用量。保存出现冲突时，在 **Branches** 选择保留的副本，先核对路径并与主分支比较，再将需要的改动带回。重新打开并确认结果前请保留原副本。

`team/reports` 这样的名称仅在当前网关内有效。使用 **Find a Bucket by name** 时，先核对解析得到的稳定 ID。已停用的名称不可重新注册。

更新应用前先保存进行中的修改，再核对发布者、版本与权限。**Forget app approvals** 清除本机的启动授权，保留桶内数据。前台通知只在应用打开且处于活动状态时送达。

## 验证文件 {#inspect-a-file}

在文件菜单里点 **Proof**。如果有可导出的证明，点 **Download proof JSON** 下载，再用[验证工具](/tools/verify)在本地核对快照。验证和加密是两回事。如果还需要保密，请用扩展[加密文件](/extension)。

## 开发应用 {#build-an-app}

照着 [Studio 应用教程](/docs/apps)做一个清单应用。先用示例数据在本地试跑，再安装到 Studio。
