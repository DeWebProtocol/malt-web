---
title: 验证
layout: page
sidebar: false
---

<!-- tool -->

本地 WebAssembly 验证器来自 malt-ts，用于检查 `malt.authentication/5` 请求和结果。分别输入预期请求和待验证的结果，或导入 MALT Studio 中 **Download proof JSON** 保存的文件。浏览器在本地读取文件，不会上传。选中一条查询，核对根和标签，再选择**在本地验证**。

每个查询单独验证。区间查询验证通过，不能证明它与另一条路径查询存在关联。应用要检查这种关系，按已认证的 CID 和区间布局核验下载内容。加载页面或导入证明都不会自动接受信任根或证明版本最新。

验证器来自网站锁定的 malt-ts 包。`verifier-source.json` 记录对应的 SDK 提交、已发布的 Core 依赖以及资源和测试集摘要。SDK 支持 KZG 和 IPA，缺少当前认证接口或初始化失败时拒绝验证。
