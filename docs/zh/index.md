---
layout: home
hero:
  title: 开发者构建应用，
  emphasis: 数据归你所有。
  tagline: 开发者用 MALT 的统一数据模型构建应用，应用在你的设备上运行。你决定每个应用能访问哪些数据，以及数据存在哪里。
  actions:
    - text: 开发应用
      link: /developers
      icon: arrow
    - text: 了解 Studio
      link: /studio
      icon: arrow
comparison:
  title: 从 C/S 到 C/Storage
  question: 你用了三个应用，数据分别存在哪里？
  traditional: 当你勾选一项任务时，客户端调用应用服务器的业务接口。服务器从数据库读取任务，将它标为已完成，再写回数据库。
  malt: 应用在你的设备上把任务标为已完成，再通过通用存储接口将更新直接写入你的数据池。你可以自己管理存储，也可以交给 MALT 托管。
  lookup: 根标识数据的某个版本，路径定位这个版本中的具体任务。
---

## 在自己的工作区运行应用 {#run-apps-in-your-own-workspace}

MALT Studio 是浏览器里的应用工作区。旅行笔记、行李清单和照片都可以放在你的数据池里，每个应用只访问自己的记录。

当你勾选行李清单中的一项时，Studio 会检查任务应用的权限并保存更改。开发者发布应用，无需为所有人的清单维护一个数据库。

[了解 Studio SDK](/docs/studio-sdk) · [选择存储方式](/storage)
