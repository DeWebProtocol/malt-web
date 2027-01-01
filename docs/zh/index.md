---
layout: home
hero:
  title: 应用万千，
  emphasis: 数据归己。
  tagline: MALT 为应用提供开放的基础设施。数据存在哪里、谁能访问、如何共享，都由用户决定。
  actions:
    - text: 开始开发
      link: /developers
      icon: arrow
    - text: 体验 Studio
      link: /studio
      icon: arrow
closing: 星星之火，可以燎原。
comparison:
  title: 从 C/S 到 C/Storage
  question: 徒步路线、装备清单和沿途拍的照片，分别存在哪儿？
  traditional: 勾选“带帐篷”时，应用会调用服务器的“完成任务”接口。服务器读取任务，更新状态，再写回数据库。
  malt: 应用在你的设备上把任务标为“已完成”，再通过通用存储接口写入你的数据池。存储服务无需处理应用的业务逻辑。
  lookup: 再打开清单时，先用根（Root）选定版本，再按路径（Path）找到这条任务。
---

## 数据放在一起，权限分开管理 {#run-apps-in-your-own-workspace}

打开浏览器，就能在 MALT Studio 里安装和使用应用。即使清单和照片存在同一个数据池里，清单应用也只能读写自己的记录，看不到你的照片。

每次修改清单，MALT Runtime 都会先检查应用的写入权限，再通过 MALT SDK 保存更改。开发者只需发布应用，不用替你保管清单。

[了解 Studio SDK](/docs/studio-sdk) · [选择存储方式](/storage)
