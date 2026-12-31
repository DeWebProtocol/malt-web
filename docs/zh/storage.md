---
layout: topic
title: 存储
headline: 数据存在哪里，由你决定
intro: 你可以自己部署 MALT 网关，也可以把数据交给 MALT 托管。两种方式用的是同一套存储接口。
action: 打开 Studio
link: https://gateway.deweb.world
---

## 自己管理存储 {#your-own-storage}

在自己的服务器上部署 MALT 网关，再把客户端连到这个网关。数据存在哪里、谁能访问、多久备份一次，都由你安排。

[了解网关和本地运行时](/docs/runtime#gateway)

## 交给 MALT 托管 {#malt-storage}

登录 Studio 就能安装应用、管理文件。MALT 负责维护存储服务，管理账户权限和存储配额。

[开始使用 Studio](/studio)

## 存储服务商能看到文件内容吗？ {#what-stays-under-your-control}

两种方式下，应用都在你的设备上运行。如果不希望存储服务商看到文件内容，可以用 MALT 扩展在上传前加密文件。普通文件和应用记录目前没有端到端加密。

[了解加密范围](/privacy)
