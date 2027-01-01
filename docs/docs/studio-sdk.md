# Studio SDK API

Use `@dewebprotocol/studio-sdk` in an app that runs inside MALT Studio.
The [starter](/docs/apps#create-a-project) includes version `0.0.4` for
application API 1. Studio provides the connection and controls permissions.
For a standalone client, use the [MALT JavaScript SDK](/docs/sdk).
For direct Gateway requests, see the [HTTP API](/docs/api).

## Connect and observe

```js
import { studio } from '@dewebprotocol/studio-sdk'

await studio.ready
const unsubscribe = studio.subscribe(({ root, writable, busy }) => {
  const task = studio.data.getCached('tasks/first.json')
  console.log(root, task?.title, writable && !busy)
})
// Call unsubscribe() when the view closes.
```

| Member | Result |
| --- | --- |
| `studio.ready` | A promise for the first snapshot. Await it before reading records. |
| `studio.subscribe(listener)` | Calls the listener with the current snapshot when available and again on changes. Returns a function to stop listening. |
| `studio.setEditing(boolean)` | Signals a draft to postpone automatic refresh. It grants no write access. |

A snapshot has `name`, `root`, `status`, `busy` and `writable`. The root identifies a
version. Status can change while the root stays the same. Use the latest
snapshot to enable edits.

## Read records

Paths are relative to this installation’s data directory. Use up to three
directories and a file ending in `.json`. Each directory and file stem
takes 1–64 lowercase letters, digits, underscores or hyphens.

| Method on `studio.data` | Result |
| --- | --- |
| `get(path)` | Promise for a JSON value, or `undefined` if missing. |
| `getCached(path)` | Same lookup synchronously on the current snapshot. |
| `getMany(paths)` | Promise for up to 512 values in input order. Missing records yield `undefined`. |
| `list(prefix, { limit, cursor })` | Promise for `{ root, items, nextCursor? }`. Each item contains `path` and `value`. The default limit is 50, with a range of 1–512. |
| `iterate(prefix)` | Async iterable of matching items. |

Use `''` for all records or a directory ending in `/`. Pass the returned
cursor back with the same prefix. Restart the listing if the root changes.

```js
for await (const { path, value } of studio.data.iterate('tasks/')) {
  console.log(path, value)
}
```

## Write records

| Method on `studio.data` | Operation |
| --- | --- |
| `put(path, value)` | Create or replace one JSON record. |
| `remove(path)` | Delete one record. |
| `commit(changes)` | Submit 1–512 changes together, once per path. Each change contains `{ path, value }` or `{ path, delete: true }`. |

For example, save a completed task and its summary in a single batch.
Call this from an edit handler when the session is writable and idle.

```js
await studio.data.commit([
  { path: 'tasks/first.json', value: { title: 'Plan a weekend hike', done: true } },
  { path: 'summary.json', value: { lastCompleted: 'tasks/first.json' } }
])
```

All three methods return a promise that resolves when the host accepts the
request. Check the new root and values through `subscribe` to confirm the
result. Each record can hold up to 64 KiB. The resulting snapshot must fit
512 records and 4 MiB in total. Use non-sensitive sample data.
[See what encryption covers](/privacy).

## Recover from errors

Read `error.code` in your rejection handler.

| Code | What to do |
| --- | --- |
| `READ_ONLY` | Disable editing while the snapshot is read-only. |
| `BUSY` | Wait for an idle snapshot before submitting another change. |
| `STALE_SNAPSHOT` | Read the latest values and reconsider the edit or restart pagination. |
| `INVALID_CHANGE` or `LIMIT_EXCEEDED` | Check paths, JSON values, duplicate edits and size limits. |
| `REJECTED` | Show the failure and let the user check Studio before retrying. |

## Links, appearance and routing

- Call `await studio.openExternal(httpsUrl)` from a user gesture. Studio asks for confirmation. The result is a boolean.
- Use `studio.theme.current()` and `studio.theme.subscribe(listener)` for color scheme, density and motion settings.
- Pass `studio.hashRouterWindow` to the React Router HashRouter `window` prop for in-app navigation.

See the [TypeScript declarations](https://github.com/DeWebProtocol/malt-ts/blob/1f87e43f2db100a67a0e3b21e377f22b7047babf/studio-sdk/index.d.ts)
or follow the [task app tutorial](/docs/apps).
