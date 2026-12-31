---
layout: home
hero:
  title: Developers build the apps.
  emphasis: You own the data.
  tagline: Developers use MALT’s common data model to build apps that run on your device. You choose what each app can access and where your data lives.
  actions:
    - text: Build an app
      link: /docs/apps
      icon: arrow
    - text: Explore Studio
      link: /studio
      icon: arrow
model:
  title: From client/server to client/storage
  intro: MALT moves the app’s business logic from the provider’s server to your device. Switch between apps to see how they use the same storage interface.
  apps:
    - name: Tasks
      icon: tasks
      read: GetTaskResult(t1)
      write: CreateTask(t2)
    - name: Notes
      icon: note
      read: GetNote(n1)
      write: CreateNote(n2)
    - name: Photos
      icon: photo
      read: GetPhoto(p1)
      write: UploadPhoto(p2)
---
