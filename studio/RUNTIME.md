# Studio runtime and application contract

Studio owns the verified Bucket session. An application runs in a separate
document and imports the bundled `@dewebprotocol/studio-sdk`. A package
selects application API 1. Its data version governs record migrations only.
The SDK archive is pinned independently of React, the Gateway and the app
release. The host interface lives in
[the runtime declarations](../studio-apps/dev/runtime.d.ts).

## Ownership

| Layer | Responsibility |
| --- | --- |
| [Workspace](src/workspace/applications.js) | Verify release, records and current Bucket. Bind approval to the selected account, Bucket and package. Handle install, upgrades and signed write admission. |
| [Access policy](src/apps/access.js) | Combine package type, launch approval, current head authority and preview state. |
| [React host](src/components/AppHost.jsx) | Mount a frame for this approval, keep it mounted across record changes and own the link confirmation UI. |
| [Sandbox](src/apps/sandbox.js) | Construct the document and enforce the one-time port transfer and navigation lifetime. |
| [Runtime](../studio-apps/dev/runtime.js) | Derive capabilities from the current snapshot and adapter. Dispatch only known commands, serialize saves, filter replies and end sessions. |
| [Record contract](../studio-apps/dev/records.js) | Validate relative paths, JSON and storage limits for packages, local development and Studio. |
| [Local adapter](../studio-apps/dev/mock.js) | Exercise the same commands against mock revisions. IndexedDB serializes browser updates. No Gateway credentials are needed. |

The shared runtime and record contract ship inside the standalone development
package so new apps can exercise the production protocol offline. Production
imports those two modules directly. It never imports the local database,
development link handler or Vite plugin.

## Session lifecycle

1. Verify the selected release and data, then check local trust. A local
   preview is an explicit developer action. Embedded packages require
   `data.read`. Unknown package sources cannot launch.
2. Mount an opaque-origin `sandbox="allow-scripts"` frame. Set the document
   policy before package HTML. The initial document sends a fresh token
   and one port. Check source window, opaque origin, token and port count.
   Do not transfer a port in response to a load event.
3. Send the first `sync` with the public Bucket name, root, records, status,
   write availability, busy flag and external-link support. A new verified
   root replaces the records. Status-only updates omit them. A preview may
   display initial records before the user initializes an empty Bucket.
4. Re-evaluate grants on every command. The adapter captures the exact
   approved session used to authorize the request. Studio rechecks its
   identity and the selected head before admitting writes.
5. Close the port on teardown, revocation or a second document load.
   Clear the draft signal and abort pending confirmations. Suppress late
   replies. Closing a frame does not undo a write already accepted by the
   host. Recovery mounts a fresh document with a new token.

## Opening a verified graph

For eligible main Heads the host requests the app lock and four levels
under `data/` together. It reconstructs the directory ArcSets from the
selected Root down, checks the linked block CIDs, and passes the result
through normal manifest, package and record verification. The editable
Writer can initialize after display. Missing blocks and unsupported
Gateways use independent verified reads.

The host can reuse an encrypted local snapshot for the same account,
Gateway, Bucket, layout, release and Root after checking access and main.
It revalidates persisted data before use. Catalog revocation checks still
run. No private graph is stored at the public static origin.

SDKs exposing `studio.data.query` can select exact paths and bounded subtrees
in this single verified view. Depth zero means immediate files under a
relative directory prefix. A supplied Root must equal the current snapshot.
This is a local operation with no new port messages or host permissions.

## Capabilities

These host policies use the bundled Studio SDK 0.0.5. There are no new
manifest keys. Every sync includes the effective language and grants.
Language changes do not reset drafts, replace the frame or republish data.

| Capability | SDK surface | Authority and behavior |
| --- | --- | --- |
| `data.read` | `ready`, `subscribe`, `data.get`, `getMany`, `getCached`, `list`, `iterate`, `query` | Local reads over the active app snapshot. A cursor cannot request another root or a Gateway path. |
| `data.write` | `data.put`, `remove`, `commit` | Enqueue a single atomic batch at the current writable root. Embedded apps need write permission. A local preview requires explicit enablement and any required initialization. |
| `session.editing` | `setEditing` | A writable draft postpones automatic updates. Clearing it never grants write access. |
| `links.confirm` | `openExternal` | Ask Studio about one fixed HTTPS destination with frame focus and user activation. Opening requires separate confirmation. The local adapter has no opener. |
| `notifications.foreground` | `notify` | Opt in with the bell for one store app session. Studio requires visibility and frame focus at delivery. The mock also requires explicit opt-in and denies previews. |
| Local presentation | `theme`, `hashRouterWindow` | SDK-local preferences and fragment routing. No extra host operations. |

An app cannot select the Gateway, Bucket, identity, signer or destination
directory. It never receives API keys, session objects, private host state
or raw adapter errors. Package installation, trust, migrations, payments,
signing and account administration remain host actions.

## Requests and failures

- An opaque `baseId` binds a synchronized snapshot to the current session,
  Root and commit revision. Send `expectedRoot` and `expectedBaseId` from
  the start of the draft on each write. Runtime checks the supplied base
  before handing off. Studio rechecks the live session at queue admission.
  Legacy clients that omit the ID only get the synchronized Root check.
- `notify` takes an ID and a single plain-text line (180 UTF-16 code units
  maximum). Studio displays the app name and removes the reminder after
  six seconds, on blur or on revocation. A successful display starts a
  ten-second cooldown, or sixty seconds for consecutive identical text.
  The result is `notificationResult.shown`. No background queue is kept.
- `commit` carries a nonempty bounded ID, the last synchronized root and
  one to 512 unique relative JSON changes. Each value is at most 64 KiB.
  The next complete snapshot must fit 512 records and 4 MiB. The storage
  adapter additionally checks the resulting record set and directory layout.
- `result.ok` acknowledges write admission. Compare the verified values in
  `subscribe` and check the publication result in Studio. A different Root
  alone cannot identify the accepted write. A busy session returns `BUSY`. A stale base returns
  `STALE_SNAPSHOT`. Re-read the snapshot before proposing a new batch.
- `READ_ONLY`, `INVALID_CHANGE` and `LIMIT_EXCEEDED` identify recoverable
  policy or input problems. Other host errors become `REJECTED`. Detailed
  account or publication errors stay in Studio.
- `openExternal` returns `externalResult.approved`. Denials, concurrent
  prompts and unsupported hosts resolve to false. Unknown command names
  and uncorrelatable IDs are ignored.

## Extending the interface

Start with a capability and identify its owner, required user intent, data
scope, limits, lifetime, failure behavior and fallback for older clients.
Prefer SDK-local work when the synchronized records already suffice.
For a new host operation, update the typed contract, runtime grant and
dispatcher, both adapter behaviors, user-visible access review and the
published SDK contract together. Keep the default closed when the capability
is absent. Avoid passing an arbitrary method, URL or object path to a host
service.

Exercise decisions and malformed input in [runtime tests](tests/runtime.test.mjs),
mock conflicts in [adapter tests](../studio-apps/dev/test/mock.test.mjs),
and the real SDK in [Chrome](tests/browser/studio-navigation.mjs).
Run the applicable Gateway product E2E against the proposed web commit
before changing a production pin.
