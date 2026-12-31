---
layout: topic
title: 隐私
headline: 端到端加密如何保护文件？
intro: MALT 扩展在你的设备上加密文件。只要恢复密钥仅由你持有，MALT 和应用开发者都无法读取这些文件。
action: 设置文件加密
link: /extension#manage-encrypted-files
---

## 1. 在设备上生成密钥 {#1-create-a-key-on-your-device}

打开 MALT 扩展里的加密文件管理器，用 API 密钥登录。为加密存储单独生成恢复密钥并妥善备份。重新登录无法找回丢失的恢复密钥。

## 2. 先加密，再上传 {#2-encrypt-before-uploading}

扩展会加密文件内容，以及记录文件名和路径的目录。存储服务能看到密文、大小、不包含文件名的标识符、账户与存储元数据和版本活动。

扩展使用 HKDF，结合恢复密钥、租户和存储桶标识，为每个加密工作区派生 AES-GCM 密钥。

## 3. 在扩展中解锁 {#3-unlock-inside-the-extension}

换一台设备时，连接同一个网关，在扩展里输入恢复密钥。扩展验证加密数据并在本地解密。Studio 可以打开扩展标签页，无法取得密钥或解密后的文件。锁定标签页后，下载到磁盘的文件仍然保留。

## 哪些数据受到保护？ {#which-data-does-this-protect}

端到端加密覆盖扩展中加密存储里的文件。**Studio 的普通文件和应用记录目前没有端到端加密。** 应用可以读取自己的记录。开发者发布应用后不会自动获得你的账户权限。在托管服务上，持有内容标识符的人可以读取对应的未加密内容。请仅用普通记录保存非敏感数据。

[托管服务能读取什么](/service#snapshot-reads-and-payloads)
