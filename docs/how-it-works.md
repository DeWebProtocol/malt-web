---
layout: topic
title: How it works
model:
  title: How apps read and write your data
  intro: In a client/server app, the server provides the business API and manages the database. With MALT, the app runs on your device and reads and writes your data pool through a common storage API.
  apps:
    - name: Tasks
      icon: tasks
      read: GetTaskResult(t1)
      write: CompleteTask(t1)
      path: tasks/first.json
      before: 'done: false'
      after: 'done: true'
    - name: Notes
      icon: note
      read: GetNote(n1)
      write: EditNote(n1)
      path: notes/first.json
      before: 'text: Pack a tent'
      after: 'text: Pack two tents'
    - name: Photos
      icon: photo
      read: GetPhoto(p1)
      write: RenamePhoto(p1)
      path: photos/first.json
      before: 'name: hike.jpg'
      after: 'name: summit.jpg'
---

## One person, three apps

Imagine planning a hike. You write a route in Notes, make a packing
list in Tasks and save a picture in Photos. Traditionally, each app
provider keeps its own part of your trip on its servers.

With MALT, you can keep all three in your own data pool. Choosing the
same storage for all three apps keeps their permissions separate.
Your task app can update the packing list without access to your photos.

## What the app calls

In Studio, the task app reads `tasks/first.json` with `studio.data.get(path)`
and submits changes with `studio.data.put(path, task)`. Studio supplies the
current root and checks permissions. The app reads from the verified
snapshot already on your device.

## What the storage service does

The Gateway stores data and handles access requests. It can serve a
path under a given root without knowing what completing a task means.
Once Studio confirms the updated snapshot, the same path under its
new root returns the completed task.

[Build the task app](/docs/apps) · [Studio SDK API](/docs/studio-sdk)
