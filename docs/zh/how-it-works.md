---
layout: topic
title: 工作原理
model:
  title: 应用如何读写你的数据？
  intro: 在传统的客户端与服务器架构中，服务器提供业务接口并管理数据库。使用 MALT 时，应用在你的设备上执行业务逻辑，通过通用存储接口读写你的数据池。
  apps:
    - name: 任务
      icon: tasks
      read: GetTaskResult(t1)
      write: CompleteTask(t1)
      path: tasks/first.json
      before: 'done: false'
      after: 'done: true'
    - name: 笔记
      icon: note
      read: GetNote(n1)
      write: EditNote(n1)
      path: notes/first.json
      before: 'text: 带一顶帐篷'
      after: 'text: 带两顶帐篷'
    - name: 照片
      icon: photo
      read: GetPhoto(p1)
      write: RenamePhoto(p1)
      path: photos/first.json
      before: 'name: hike.jpg'
      after: 'name: summit.jpg'
---

## 一个人，三个应用 {#one-person-three-apps}

准备徒步时，你在笔记里写下路线，用任务应用列出装备清单，再把沿途风景存进相册。按传统方式，三家应用提供商分别在自己的服务器上保存其中一部分数据。

使用 MALT 时，三种数据都可以放在自己的数据池里。应用的访问权限相互独立，任务应用可以更新清单，无需访问你的照片。

## 应用调用什么接口？ {#what-the-app-calls}

在 Studio 中，任务应用通过 `studio.data.get(path)` 读取 `tasks/first.json`，通过 `studio.data.put(path, task)` 提交更改。Studio 负责选定当前根并检查权限，应用读取设备上已验证的快照。

## 存储服务负责什么？ {#what-the-storage-service-does}

网关负责存储和访问控制。它能按给定的根和路径返回数据，无需理解“完成任务”的含义。Studio 确认新快照后，应用在新根下用同一路径就能读到已完成的任务。

[开发任务应用](/docs/apps) · [Studio SDK 接口](/docs/studio-sdk)
