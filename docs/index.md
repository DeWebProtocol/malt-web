---
layout: home
hero:
  title: MALT is an app platform
  emphasis: for user-owned data.
  tagline: In most apps, the developer decides where your data lives. With MALT, you can run apps in Studio and choose your own storage or MALT’s. Developers build those apps with a shared data model and SDK.
  actions:
    - text: Explore Studio
      link: /studio
      icon: arrow
    - text: Build an app
      link: /developers
      icon: code
comparison:
  title: From client/server to client/storage
  traditional: When you check off a task, the client calls an API on the app server. The server reads the task from its database, marks it complete and saves it.
  malt: The app marks the task complete on your device. It writes the updated record directly to your data pool through a common storage API. You choose who hosts the pool.
  lookup: The root selects a version of your data. The path locates the task within that version.
---

## Run apps in your own workspace

MALT Studio lets you install and run apps in your browser. You and a
friend can use the same task app, each with your own list. The developer
publishes the code once and doesn’t need a copy of either list.

When you check off a task, the app changes the record on your device.
Studio checks what the app can do and saves the change to the storage
you chose.

[Explore the Studio SDK](/docs/studio-sdk) · [Storage options](/storage)
