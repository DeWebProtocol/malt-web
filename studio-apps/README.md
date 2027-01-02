# Studio app developer guide

[简体中文](docs/zh-CN.md) · [Starters](templates/README.md) · [SDK](https://github.com/DeWebProtocol/malt-ts/blob/90f2e220d74d2cfee60f1a85090fe16bf9895fdc/studio-sdk/README.md) · [Release review](review/README.md)

One user Bucket holds one application instance. A new store install writes
`app.json` with `id`, `version` and the release directory `root`, plus any
initial records under `data/`. The store hosts the shared HTML, JS, CSS and
manifest. The release Root identifies those files. The user's Bucket Root
changes as their records change. Publishing a release leaves installed
instances pinned until their users choose another version.

## Build your first app

Use Node 24 as in [CI](../.github/workflows/studio-apps.yml) and npm. From
the malt-web checkout, install the Console's locked MALT Writer first.
The packager uses it to compute release Roots. Each app installs its own
bundler through npm.

```sh
cd studio
npm ci --include=dev
cd ../studio-apps
npm run setup
npm test
npm run build
```

This builds [Todo](todo/) from the `studioApps` list in [package.json](package.json).
[Counter](examples/counter/) remains a development example. The output in `dist/`
contains `catalog.json` and immutable `<root>.studio.json` files.
Use `STUDIO_APPS_OUTPUT_DIR` to choose another catalog directory.
Use a fresh development output directory for different builds of the
same version. Published versions cannot be overwritten.

For a new project, run these commands from `studio-apps/`. Replace `vue`
with `js`, `ts` or `react` for a different [starter](templates/README.md).

```sh
node templates/create.mjs reading vue
cd reading
npm install
npm test
npm run dev
```

Open `/__studio/` on the printed Vite origin. The generated project
includes local SDK and development packages under `vendor/`. Keep them
and the generated `package-lock.json` in source control. Use
`npm ci --include=dev` on subsequent installs. To try the existing Todo
app, run `npm --prefix todo run dev` from `studio-apps/` after setup.

The [development host](dev/) uses local mock data in IndexedDB. Open two
tabs on the same origin to test subscriptions or add `?mode=preview` for a
read-only session. This environment has no Gateway, signing or live user
data. Check the final build in Studio to exercise real Bucket operations.

To exercise a stale write without a browser, add `stale.test.mjs` beside
`reading.test.mjs` in the generated project and run `npm test`.

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyCommit, initialState } from '@dewebprotocol/studio-dev/mock'

test('an old draft cannot overwrite a newer count', () => {
  const path = 'pages.json'
  const start = initialState({ [path]: 0 })
  const change = value => ({ root: start.root, changes: [{ path, value }] })
  const saved = applyCommit(start, change(1))
  assert.throws(() => applyCommit(saved, change(2)), { code: 'STALE_SNAPSHOT' })
  assert.equal(saved.records[path], 1)
})
```

This checks the mock store’s revision guard. Try the [two-tab SDK example](../docs/docs/studio-sdk.md#try-a-conflicting-edit)
in the JavaScript starter to see how a draft keeps its original Root and
session base ID as new snapshots arrive. Use a new project directory or
browser profile for a fresh count. The host loads `initial.json` only when
it creates the mock instance.

## Manifest and permissions

Keep these fields in the project root's `manifest.json`.

```json
{
  "id": "alice.reading",
  "version": "0.0.1",
  "name": "Reading",
  "description": "Keep a reading log.",
  "entry": "index.html",
  "api": 1,
  "dataVersion": 1
}
```

Use a stable, lowercase, dot-separated ID and three decimal version
components without leading zeroes. Keep `dataVersion` unchanged for
compatible releases. An optional `initial.json` maps paths to initial
JSON values, for example `{"books/first.json":{"title":"Emma"}}`.
Switching between releases of the same format preserves existing records.

Studio runs the app in a sandboxed iframe. The SDK exposes records
relative to `data/` in this instance. The host handles verification and
signing. The application cannot use the SDK to change `app.json`, get
credentials or open another Bucket. Omit permission fields. Check the
host's `writable` and `busy` signals before enabling edits.

Use [hash routes](https://github.com/DeWebProtocol/malt-ts/blob/90f2e220d74d2cfee60f1a85090fe16bf9895fdc/studio-sdk/README.md#route-between-views) or in-memory navigation.
Studio blocks network frame requests in the
embedding page, including direct navigation away from the app. For an external
HTTPS destination, call [studio.openExternal](https://github.com/DeWebProtocol/malt-ts/blob/90f2e220d74d2cfee60f1a85090fe16bf9895fdc/studio-sdk/README.md#open-a-link-outside-studio)
from a click handler. Studio requires confirmation before opening a separate tab.

## SDK reference

Bundle [@dewebprotocol/studio-sdk](https://github.com/DeWebProtocol/malt-ts/blob/90f2e220d74d2cfee60f1a85090fe16bf9895fdc/studio-sdk/README.md) with your app. Studio
supplies the communication channel. To read every record in the current
snapshot, request the maximum page size explicitly.

```js
import { studio } from '@dewebprotocol/studio-sdk'

await studio.ready
const { items } = await studio.data.list('', { limit: 512 })
const records = Object.fromEntries(items.map(({ path, value }) => [path, value]))
console.log(records)
```

Use `studio.subscribe` for snapshots and status changes. A fulfilled
`studio.data.put` or `commit` means the host accepted a request. Check
the resulting snapshot to confirm persistence. A snapshot holds up to
512 JSON records, each at most 64 KiB, totaling at most 4 MiB. Pages
are local slices of this snapshot. See the [typed API](https://github.com/DeWebProtocol/malt-ts/blob/90f2e220d74d2cfee60f1a85090fe16bf9895fdc/studio-sdk/index.d.ts)
for cursors, drafts, theme preferences and subscriptions.

Native buttons, inputs, selects, text areas and links receive default
styles. Override them in app CSS or set `data-studio-skin="custom"` on a
control or container to opt out.

### Query and host capabilities

Use the bundled SDK 0.0.5 to filter records locally. Capture `root` and
`baseId` when a draft begins and check both on save. The development host
includes a language selector and a reminder checkbox to exercise
`snapshot.locale` and `studio.notify`. Read-only previews deny reminders.
See the [example and limits](../docs/docs/studio-sdk.md).

## App icons

Place **one** optional `icon.svg` or `icon.png` beside `manifest.json` in the
source directory. Keep it outside `dist/`. No listing or manifest field is
needed. See [Todo](todo/icon.svg) and [Counter](examples/counter/icon.svg).

- Use a square SVG with a viewBox, up to 128 KiB. Use paths, shapes,
  groups, local gradients and presentation attributes. Convert text to
  outlines. Scripts, CSS, embedded images and external references are
  unsupported.
- For PNG, use a square image up to 2048 × 2048 and 1 MiB. We recommend
  512 × 512 with transparency. Keep important details away from corners.

The packager renders a static 256 × 256 PNG. The catalog records its
`iconSha256` and serves `icons/<sha256>.png` relative to the catalog URL.
The image stays outside the app directory Root and the user's Bucket.
A standalone local preview contains only the release files. Studio uses
the first character of the app name when artwork is unavailable.
A release without an icon can receive its first reviewed icon without
changing its package. Changing an existing icon requires a new version.

## Debug a build

From the new `reading/` project, stop the dev server, then run the following.

```sh
npm run build
cd ..
node tools/pack.mjs reading reading.studio.json
```

The [packager](tools/pack.mjs) reads project metadata and the finished
`reading/dist/`. Without an output argument it writes
`<project>/<id>.studio.json`. It does not run the build or publish an app.

- Emit one `dist/index.html` with UTF-8 `.js`, `.mjs` and `.css` files.
  Set Vite's `base` to `'./'` and quote relative script and stylesheet URLs.
  Bundle dependencies, inline media and CSS imports, and avoid split
  chunks, remote assets, source maps or additional HTML pages.
- The directory allows 128 files and 8 MiB in total including the
  manifest and optional initial data. The JSON transport limit is 16 MiB.
- In an empty writable test Bucket choose **Install app** and select the
  local file. For a Bucket containing only `data/` use **Local preview**.
  For a store instance use **View app data → App versions**. The local
  build must match its ID and data version.
- Local preview starts read-only in this tab. **Enable edits** requires
  confirmation. **Initialize test data** is available on an empty Bucket
  with initial records after enabling edits. Writes persist and sync even
  after **Close preview**. Local preview never installs code or changes
  the release binding.

## Publish an update

In a hosted Studio with submission support, choose **App Store → Submit app**.
Paste the public GitHub repository URL. Studio reads the default branch once
and pins the review to that commit. Put one app at the repository root, with
a required `manifest.json` and an optional `listing.json`. The manifest sets
the version. No commit ID or tag is required. Submitting a link does not
prove ownership. Check **My submissions** for feedback and resubmit after
pushing any requested changes.

For listing metadata, use
`{"tagIds":["productivity"],"releaseNotes":"Add reading goals."}`.
The catalog accepts up to 12 distinct tag IDs per release. Users can
search by app name, ID, description or tag and filter by tag.

An administrator reviews the pinned source in **Administration → Review apps**.
Approval is separate from publication. The [operator review process](review/README.md)
uses the same commit, with an empty tag list if the listing is absent.
The operator records the
verified publisher and terms, checks ownership and allowed tags, builds
a candidate, reviews its exact bytes, then approves or rejects it.
Static projects can be processed directly. npm projects require a
lockfile, a build script producing `dist/` and a pinned offline Docker
builder. The separate publish command releases only approved bytes.
Keep third-party intake outside the trusted repository build list.

Each published ID belongs to one publisher. Increase `version` for each
release. Studio checks for newer compatible releases when opening a
store instance. Selecting a release with the same publisher, ID and
`dataVersion` changes only `app.json`. The picker lists `published`
releases. An `unlisted`
release can still open by binding. A `revoked` release cannot run.
Existing self-contained installations remain readable through their
original binding.

### Upgrade stored data

Use **View app data → App versions** to select a release with a new data format. Omitted
`dataVersion` in a source manifest defaults to 1. Ship self-contained
classic scripts under `dist/migrations/`, for example `1-2.js`.

```js
function migrate(draft, from, to) {
  for (const [path, task] of Object.entries(draft)) {
    if (path.startsWith('tasks/') && task.status === undefined) {
      task.status = task.completed ? 'done' : 'todo'
    }
  }
}
```

Each step runs in its own isolated Worker. Modify the draft in place.
Use no imports, module exports, SDK, network or external effects.
Studio prefers a direct transition such as `1-3.js`, otherwise it needs
every adjacent step. Each step must finish within ten seconds and produce
valid records. The combined edit is limited to 512 changed paths.
Test all supported inputs, retain unknown fields and validate application
invariants in the script. Failed drafts may run again. After user
confirmation, Studio submits one change containing the binding and the
data. A fresh install skips migrations. Downgrades of data formats and
migrations in local previews are blocked. Keep a backup before upgrading.

### Configure catalog delivery

The default Console catalog URL is `/studio-apps/catalog.json`. To
deploy independently, set `VITE_STUDIO_APP_CATALOG` to the HTTPS index
URL when building Console. Serve the index and its sibling release files
without credentials or redirects. Allow the Studio origin via CORS for
cross-origin hosting. HTTP is supported on loopback for development.
Studio checks the catalog digest for each transport and recomputes the
directory Root. Keep older releases available. The index supports up to
128 releases and 256 KiB.

The [Studio apps workflow](../.github/workflows/studio-apps.yml) verifies
the workspace catalog and uploads a build artifact. Production publication
is a separate operator action. Keep credentials and deployment-specific
configuration outside the public build. The Gateway operator can publish
a reviewed catalog to a dedicated S3 prefix using the publisher below.

Grant `s3:GetObject` and `s3:PutObject` on the destination prefix only.
For first publication, pre-create `catalog.json` with
`{"api":1,"apps":[]}` or allow `s3:ListBucket` for that prefix so a
missing index is distinguishable from access denied. The
[publisher](../scripts/studio-catalog.mjs) writes immutable releases
and icons before conditionally advancing the catalog. Deploy Studio with
support for the optional icon digest before publishing a catalog containing
it. Earlier clients reject unknown catalog fields. Keep the public destination
separate from private source and review storage.

For a complete app with a separate CLI, see [Todo and Agent review](todo/AGENT.md).
The Agent can inspect a pinned project and propose completing a task.
The user reviews that proposal in Studio on a separate trusted device.
