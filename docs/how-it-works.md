---
layout: topic
title: How it works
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

## One app, separate lists

Maya and Leo install the same app. Each installation has its own records.
Check off a task for Maya, then switch to Leo. His list stays the same.

## The app makes the change

The developer defines a task as a title and a completion flag. When you
tick the box, the app updates that flag in your browser. Studio checks
that the app can write to this workspace before accepting the change.

## Storage handles the record

A task app and a photo app can use the same storage interface. The
storage provider handles access and stores the data. It doesn’t need
a custom operation for completing tasks or organizing photos.

[See how to build a task app](/developers)
