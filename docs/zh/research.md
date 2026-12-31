---
layout: topic
title: 研究
headline: 移动一张照片，为什么要改动多个目录？
intro: 把照片从一个文件夹移到另一个文件夹，照片本身没变，变的是它和目录的关系。如果上级目录也记录了下级目录的内容标识，改动就可能一路传到根目录。MALT 把关系和内容分开，让客户端可以分别验证。
action: 阅读研究概述
link: /narrative/problem
---

## 数据模型 {#the-data-model}

MALT 用图中的边表示名称与对象的对应关系。改动这条边，就能让同一个名称指向另一个对象，原对象的标识保持不变。

[了解抽象模型](/narrative/abstraction)

## 系统设计 {#system-design}

存储服务把查询结果和证明一起返回。客户端拿着原始请求和自己信任的快照，就能核对结果。

[查看系统设计](/narrative/system-design)

## 性能评估 {#evaluation}

读一次要等多久？更新一条记录要改动多少数据？元数据要占多少空间？这里介绍各项指标的测量方法和统计范围。

[阅读评估指南](/narrative/evaluation-story)
