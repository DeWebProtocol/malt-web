# Build a Studio app

A developer publishes the application code. Each user installs a separate
instance and keeps their records in their own workspace. You can build the
interface and define the data it needs without running a database of your users’ tasks.

## Create a project

With Node 24 and npm installed, start from a checkout of
[MALT Web](https://github.com/DeWebProtocol/malt-web/tree/react).
In the repository root, run these commands.

```sh
cd studio-apps
node templates/create.mjs tasks react
cd tasks
npm install
npm test
npm run dev
```

Open `/__studio/` on the local URL printed by Vite. The starter is a reading counter. The development host
uses sample data in your browser. It does not connect to a live account.
The generator also supports `js`, `ts` and `vue`.

## Model a task

Choose a path for each task, such as `tasks/first.json`. Give the record a
title and a completion flag. You decide which fields your app needs.
The Studio SDK resolves paths within this installation’s data.

```js
import { studio } from '@dewebprotocol/studio-sdk'

const session = await studio.ready
const path = 'tasks/first.json'

const task = await studio.data.get(path)
if (session.writable && !session.busy && task === undefined) {
  await studio.data.put(path, {
    title: 'Plan a weekend hike',
    done: false
  })
}
```

To try this example, save it as `task.js` next to `main.js` and add
`import "./task.js"` to `main.js`. Reload with editing enabled.
To inspect the value, add `studio.subscribe(() => console.log(studio.data.getCached(path)))`
to the end of `task.js`. The reading counter keeps its original interface. The host checks
each request. A resolved write means that the host accepted the request.
Use `studio.subscribe` to display the updated record when it appears in the
next snapshot.

## Understand who can read the data

The app runs in the user’s browser. It receives the records for this
installation. Its publisher receives no automatic account access. The Studio
SDK gives the app neither signing keys nor access to other installations.

Standard Studio records are **not end-to-end encrypted**. Use non-sensitive
data. Anyone with a content ID can read the corresponding unencrypted bytes
on the [hosted service](/service#snapshot-reads-and-payloads). For end-to-end
encrypted files, use the separate [extension file manager](/extension).

## Next steps

- [Package and test your app](https://github.com/DeWebProtocol/malt-web/tree/react/studio-apps)
- [Explore the Todo example](https://github.com/DeWebProtocol/malt-web/tree/react/studio-apps/todo)
- [Use the lower-level JavaScript SDK](/docs/sdk) for clients outside Studio.
