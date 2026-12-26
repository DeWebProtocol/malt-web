# Studio development host

Use a Vite project with a root `manifest.json`, optional `initial.json`, and the
same SDK import used in production. Install local copies of the SDK and this
development package, or tarballs produced with `npm pack`. In `vite.config.mjs`:

```js
import { defineConfig } from 'vite'
import { studioDev } from '@dewebprotocol/studio-dev'

export default defineConfig({
  base: './',
  plugins: [studioDev({ bucket: 'example' })]
})
```

Start Vite on 127.0.0.1. Open `/__studio/` in two tabs and
`/__studio/?mode=preview` in a third. Edit in one tab to observe the other
sessions update. Preview is read-only. The first visit initializes the project's
mock data. Use a new bucket name for an empty fixture or reset the origin's
IndexedDB via browser tools. Vite's build excludes the host.

This is a local mock for trusted development code, without MALT proofs, keys,
a node, or access to Gateway. Data stays in browser storage, indexed by origin,
project location, application ID and test bucket. Do not use real credentials
or production records. Mock revisions start with `mock:`. For testing on
verified data, use a fixed build in Studio with a separate test Bucket.

Run `node --test` in this directory to exercise multi-session sync, stale writes,
preview mode and the Vite plugin. No other packages are required for these tests.
