---
title: 验证
layout: page
sidebar: false
---

<!-- tool -->

你可以分别粘贴 `malt.authentication/5` 请求和待验证的结果，也可以在 MALT Studio 中点 **Download proof JSON** 下载证明，再导入这里。选中一条查询，核对根和标签，然后点**在本地验证**。浏览器会用 malt-ts 的 WebAssembly 验证器在本地检查，文件不会上传。

工具每次只验证一条查询。即使区间查询通过了验证，也无法据此判断它是否对应另一条路径查询。应用需要自行核对两者的关系，再按已认证的 CID 和区间布局检查下载的内容。打开页面或导入证明不会让客户端自动信任某个根，也不能证明当前版本是最新的。

验证器来自网站锁定的 malt-ts 包。`verifier-source.json` 记录对应的 SDK 提交、已发布的 Core 依赖以及资源和测试集摘要。SDK 支持 KZG 和 IPA，缺少当前认证接口或初始化失败时拒绝验证。
