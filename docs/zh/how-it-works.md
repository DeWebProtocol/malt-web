---
layout: topic
title: 工作原理
model:
  title: 应用如何读写你的数据？
  intro: 把一项任务标为“已完成”，这一步由谁来做？传统应用把请求交给服务器处理。用 MALT 开发的应用在你的设备上完成这一步，再把更新后的记录写进你的数据池。
  apps:
    - name: 清单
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
    - name: 相册
      icon: photo
      read: GetPhoto(p1)
      write: RenamePhoto(p1)
      path: photos/first.json
      before: 'name: hike.jpg'
      after: 'name: summit.jpg'
---

## 同一次徒步，三种数据 {#one-person-three-apps}

出发前，你记下路线、列好装备清单。一路上，你还拍了不少照片。如果笔记、清单和相册来自三家服务商，这些数据通常也就分散在三家的服务器上。

用 MALT，你可以把这些数据都存进自己的数据池，分别给每个应用授权。比如，清单应用可以修改装备清单，却看不到照片。

## 应用怎么找到一条记录？ {#what-the-app-calls}

在 Studio 里，清单应用只要知道任务的路径，比如 `tasks/first.json`，就能用 `studio.data.get(path)` 读取记录，用 `studio.data.put(path, task)` 提交修改。Studio 负责选定根、检查权限。应用从设备上已验证的快照中读取数据。

## 存储服务负责什么？ {#what-the-storage-service-does}

网关检查访问权限，按根和路径返回数据。至于怎样才算“完成任务”，由清单应用决定。Studio 确认新快照后，根变了，路径没变。应用再读这条路径，就能看到任务已完成。

[动手做一个清单应用](/docs/apps) · [Studio SDK 接口](/docs/studio-sdk)
