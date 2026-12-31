---
layout: home
hero:
  title: Build apps where
  emphasis: users own their data.
  tagline: MALT provides open infrastructure for apps. Users decide where their data lives, who can access it, and how it’s shared.
  actions:
    - text: Build an app
      link: /developers
      icon: arrow
    - text: Explore Studio
      link: /studio
      icon: arrow
closing: A thousand sparks can light the sky.
comparison:
  title: From client/server to client/storage
  question: You use three apps. Where does your data go?
  traditional: When you check off a task, the client calls an API on the app server. The server reads the task from its database, marks it complete and saves it.
  malt: The app marks the task complete on your device. It writes the updated record directly to your data pool through a common storage API. You choose who hosts the pool.
  lookup: The root selects a version of your data. The path locates the task within that version.
---

## Run apps in your own workspace

MALT Studio is a workspace for running apps in your browser. You can
keep your trip notes, packing list and photos in your own data pool.
Each app has access to its own records.

When you check off an item on your packing list, Studio checks the task
app’s permissions and saves the change. The developer can distribute
the app without running a database of everyone’s packing lists.

[Explore the Studio SDK](/docs/studio-sdk) · [Storage options](/storage)
