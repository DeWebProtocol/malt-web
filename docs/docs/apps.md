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
node templates/create.mjs tasks js
cd tasks
npm install
npm test
npm run dev
```

Open `/__studio/` on the local URL printed by Vite. The starter is a reading counter. The development host
uses sample data in your browser. It does not connect to a live account.
The generator also supports `react`, `ts` and `vue`.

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

## Show and update the task

Replace the starter’s `main.js` with the example above and append the
code below. In `index.html`, change the title and heading from Reading
to Tasks. Keep the existing `#app` and alert elements.

```js
const box = document.createElement('input')
box.type = 'checkbox'
const label = document.createElement('label')
const text = document.createTextNode('')
label.append(box, text)
document.querySelector('#app').replaceChildren(label)
const message = document.querySelector('[role=alert]')

studio.subscribe(({ writable, busy }) => {
  const current = studio.data.getCached(path)
  text.textContent = current?.title ?? 'No task yet'
  box.checked = current?.done ?? false
  box.disabled = !current || !writable || busy
})

box.onchange = async () => {
  const current = studio.data.getCached(path)
  const done = box.checked
  box.checked = current?.done ?? false
  if (!current) return
  message.textContent = ''
  try {
    await studio.data.put(path, { ...current, done })
  } catch (error) {
    message.textContent = 'Could not save the task. ' + error.code
  }
}
```

Open the app with editing enabled. Check **Plan a weekend hike** and
reload the page. The check mark should persist. Open `/__studio/?mode=preview`
on the same origin to see the read-only version.

A successful write means the host accepted the request. The checkbox
reflects the latest snapshot from Studio. See the [Studio SDK API](/docs/studio-sdk)
for batch updates, error codes and limits.

## Understand who can read the data

The app runs in the user’s browser. It receives the records for this
installation. Its publisher receives no automatic account access. The Studio
SDK gives the app neither signing keys nor access to other installations.

Standard Studio records are **not end-to-end encrypted**. Use non-sensitive
data. Anyone with a content ID can read the corresponding unencrypted bytes
on the [hosted service](/service#snapshot-reads-and-payloads). For end-to-end
encrypted files, use the separate [extension file manager](/extension).

## Test and package the app

Replace the starter’s `initial.json` with `{}` so the app starts without a
reading counter. The app creates its first task on launch in a writable
session. Replace the contents of `reading.test.mjs` with this test.

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyCommit, initialState } from '@dewebprotocol/studio-dev/mock'

test('complete a task without changing the previous snapshot', () => {
  const path = 'tasks/first.json'
  const task = { title: 'Plan a weekend hike', done: false }
  const state = initialState({ [path]: task })
  const next = applyCommit(state, {
    root: state.root,
    changes: [{ path, value: { ...task, done: true } }]
  })
  assert.equal(next.records[path].done, true)
  assert.equal(state.records[path].done, false)
})
```

Run `npm test` and then `npm run build`. The static files appear in `dist/`.
Before distributing the app, choose your own ID and name in
`manifest.json` and update `listing.json`.

- [Package and test your app](https://github.com/DeWebProtocol/malt-web/tree/react/studio-apps)
- [Explore the Todo example](https://github.com/DeWebProtocol/malt-web/tree/react/studio-apps/todo)
- [Use the lower-level JavaScript SDK](/docs/sdk) for clients outside Studio.
