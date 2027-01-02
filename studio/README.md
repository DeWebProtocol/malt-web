# MALT Studio

This Vite SPA is the managed, same-origin UI for MALT Gateway. Production
requests always use `/api`; users never enter a Gateway URL or API key.

The Console supports:

- email/username registration and password sessions;
- discoverable Passkey sign-in and Passkey management;
- automatic Bucket discovery with explicit Bucket selection and current-root loading;
- signed-out entry at `/signin`, registration at `/register`, and signed-in
  pages at `/buckets`, `/app-store`, `/profile` and `/administration`;
- workspace navigation at `/{bucketId}/{path...}`. Use `?view=files` to
  browse an app's files. Apps navigate their own frame using fragments.
  Browser Back traverses those entries before returning to the Bucket list;
- third-party application installation, per-Bucket launch and package updates;
- file uploads, empty-folder creation and recursive deletion through the
  same signed Bucket push workflow.
- local verification and KZG/IPA commitment computation through the pinned
  Rust Core WebAssembly module, with at most one active committer Worker;
- a shared account storage quota across any number of hosted Buckets.
  Archiving a Bucket ends access and retains its immutable history.
- profile updates;
- system-administrator user, quota, usage, and tier management. **Administration → Plan capacities** changes storage for all accounts on Free, Standard, Pro, or Ultra. The Gateway supplies current capacities.

The Gateway uses an `HttpOnly` session cookie. The Console stores neither
passwords nor Passkey private keys. Browser preferences, the signing key
store and the optional writer snapshot cache are independent of the write
queue.

### Browsing Buckets and files

Search by Bucket name or ID, sort by recent activity, name or usage, and
switch between the grid and list views. The settings button appears on
hover, keyboard focus and touch screens for manageable Buckets. Encrypted
Buckets open in MALT Extension.

New Buckets share the account's available storage by default. You can set
an optional limit when creating a Bucket and change or remove it in Bucket
settings. Usage remains visible even without an individual limit.

Use **Upload files** or drop files into an open Bucket. The folder filter
only searches the current directory. On small screens the tree button opens
the folder tree.

**Writer verified** means your browser checked the path and content against
its local Writer ArcSet. Open the indicator and choose **Get ProofList** to
request a portable proof. Studio verifies it locally against the same Root,
path, target and payload. A failed request leaves the Writer result visible.

**Proof verified** means the browser verified the Gateway proof and content.
Choose **Proof** from a file or folder menu to open its ProofList directly.
Studio reuses available evidence and fetches a path proof when needed.
**Download proof JSON** saves the verified evidence shown in the panel.

### Writing to a Bucket

When an unencrypted Bucket explicitly advertises `inline_raw: true`, Studio
can embed a complete file of 0–64 bytes directly in a terminal Map target.
The identity CID contains the plaintext. A proof, including an absence
proof for a nearby label, may disclose that content. Keep sensitive data
out of these Buckets. Larger files, directory manifests and List chunks
keep their usual storage paths. Inline files require no payload CAS read.
A verified path or Writer binding is still required for every file.

Each tab keeps its own pending changes in memory, grouped by account,
Gateway and Bucket. Edits made against the same base can share a transaction.
The Console uploads file data and directory manifests, validates the full
batch in writer WASM and sends the delta directly to the Gateway. The writer
verifies the receipt before the Console signs and pushes the candidate root
with the original base. A saved conflict branch completes the push.

If a network request fails or the Gateway returns HTTP 502, 503 or 504,
the Console retries the delta or signed push once with the same request
body and ID. If submission still fails, the affected edits pause. New uploads
skip them until you choose **Retry changes**. You can also cancel a failed edit. If only publication
remains, **Retry push** reuses the original candidate and any completed
signature without uploading files again. **Dismiss retry** clears the pending
push in this tab. It cannot undo a publication already accepted by the Gateway.

Keep the tab open until publication finishes. Reloading, closing the page
or signing out discards pending work. Other tabs cannot recover it. If a
write was interrupted, check main and the conflict branches before repeating
the edit. Published commits remain on the Gateway. The Console does not
read or replay write logs from earlier releases.

The Console rejects implicit UnixFS file-to-directory and directory-to-file
replacements. Delete the existing entry explicitly before changing its type.
Before a transaction is prepared, a local path conflict marks only the
affected change as failed. The remaining changes can proceed together.
An HTTP 413 rejection of the delta marks all changes in that batch as
failed. Use **Cancel failed change** to dismiss an affected edit. You can
submit it again after resolving the cause.

### Branches and commit signatures

The file browser shows a count of conflict branches saved in this Bucket,
including branches from other devices. A saved branch can remain after
its changes have been handled locally. Open **Branches** to inspect main,
named branches and conflict snapshots. Version history starts at the signed
head and loads up to five versions at a time along the verified first parent,
including for merges. Opening a branch does not scan files. Expand a version to see
its changes against its base. The latest commit can also be compared with main.
The Gateway requires write access to read directory updates. Studio checks
the base and resulting roots in a separate WASM writer. It requests deltas
for changed directories and can receive a full directory when the server
cannot supply an incremental update. Added or deleted rooted subtrees are
shown as one directory. A comparison displays up to 10,000 changed entries.
Writers can create a branch from the selected branch head.
Inspecting or naming a branch leaves the editing target on main and preserves
the original conflict snapshot. The browser signs commits with Web Crypto
Ed25519. IndexedDB stores non-exportable private keys per Gateway, tenant
and author. Older installations get a new fingerprint the first time they
use the tenant-specific store. Finish pending pushes before upgrading.
Without IndexedDB a key lasts only for the page session. Preserve site data
until all pending writes have completed. Missing signing support stops a push.
The Console verifies client commits signed with native Ed25519 or SSH
Ed25519. SSH signatures use the `malt-commit` namespace, SHA-512 and an
empty reserved field. Automatic merges require a native Ed25519 signature
from the merge key advertised by the authenticated Gateway.

### Key providers and encrypted Buckets

Ordinary Buckets use UnixFS. Signing works with the built-in provider by
default. To switch to [MALT Extension](https://github.com/DeWebProtocol/malt-extension/tree/e95476f9493c38fda995145beffcf68cb828680b#build-and-install),
install it and choose **Profile → Key provider**. The preference is local
to this browser and account. Finish pending writes before changing it.
If the extension declines a request or disconnects, reopen the Bucket.
The Console never retries a failed signature with another provider.

A trusted host can provide a `kmsProvider(scope)` factory prop on `MaltApp`
and an optional `kmsProviderName`. Each call must return a new provider
connection or a vault implementing `publicKey` and `signCommit`. The Console
imports `kms` from `@dewebprotocol/malt/kms` in the same pinned package as
the writer and verifier. It binds the KMS connection to the account already
authenticated by the Gateway. Keep untrusted applications and uploads off
this origin. Scripts executing in Console
share its privileges. The extension binds each grant to Gateway, tenant,
principal, app and Bucket and checks the active login independently.

Encrypted Buckets are created inside MALT Extension. The Console only
displays metadata and lets the user open the extension file manager.
Neither keys nor decrypted content are returned to the Console. The API
key for that tab and the recovery key for each encrypted Bucket serve
different purposes. Use an existing API key or ask the Gateway operator to
issue one. Console login alone cannot unlock encrypted files.
Ask the Gateway operator about Bucket deployment requirements.

### Device identity

Each browser push includes a short browser and OS family name. Branch
details show the signing key fingerprint computed from the signed public
key. The Gateway supplies the login method and any device name. Names can
repeat or change, and one key can be used on several machines.

**Profile → Signing devices** lists keys observed on published commits.
Use **Label a public key** to paste the JSON from `malt signing-key`,
an `ssh-ed25519` public key line, or
`ed25519` followed by the unpadded base64url public key. Private labels
can be removed at any time. A key needs no label to push. Native and SSH
encodings of one Ed25519 public key have the same fingerprint.

**Profile → Device logins** lists separate login credentials. Confirm
**Revoke login** to disable a specific login. Existing commits remain
verifiable. The Gateway continues to enforce login and Bucket roles for
every push.

Reads use `/api/resolve/{root}/{path...}` with all query selectors in the URL,
then fetch immutable CID blocks directly from Nginx. Root/path binding, List
range evidence, and payload bytes are verified locally. A bounded memory cache
reuses complete already-verified snapshots; HTTP-cache hits and stored UI
badges alone are not trusted. Idle directory views follow verified updates
on main. A file preview or detached snapshot offers an explicit refresh.
Local changes, pending confirmations and retries keep their original base.
Eligible app openings request refs and a signed main commit with the graph
snapshot. A connection failure before response headers falls back to
`GET /v1/buckets/{bucket}/branches` and independent verification, just as
in Files mode. Denied access or a failed signature check stops the opening.
The browser keeps this snapshot in memory and sends `?since=<revision>` on
subsequent reads. The revision covers the entire set of refs, so newly
saved conflicts appear even if main stays unchanged. A Push response can
include a fresh `bucket_head` snapshot alongside the signed publication
receipt. The browser reuses that snapshot if it covers the receipt and
independently verifies a newer main. Missing or invalid snapshots trigger
a conditional read. A failed read never retries a completed Push.

For atomic app transactions Studio requests `Prefer: return=minimal` on
the first attempt and every retry. It retains the exact signed commit and
verifies it once against the returned commit ID, then checks the batch
receipt with the writer. A fast-forward updates main in the cached branch
list only when the signed base matches and both revisions advance by one.
Conflicts and gaps in the Bucket cursor require a fresh refs observation.
Replaying a saved transaction can return a newer cursor than the one at
publication.
An auto-merge that adds remote changes follows the same verified update
path as changes from another device.

While the page is visible, server-sent events announce the Bucket-wide
`fil_one_degraded` warning when the Gateway is retrying replication and the
`refs_revision` on connection and after changes to any branch. The browser
checks refs if the announced revision is newer than its snapshot. A pending
Push can satisfy its own notification. Checks every 30 seconds and on focus
or network recovery also cover missed events and unavailable streams.
Human-facing URLs remain
`/{bucketId}/{path...}`.

New and rematerialized folders use the native client's typed V2 manifest. Each
parent records its immediate UnixFS projections as
`{"name":"docs","type":"dir"}` or
`{"name":"report.docx","type":"file"}` independently of whether that child
targets a MALT Map, List, or CAS block. This lets a Map-backed object remain a
file while exposing non-UnixFS arcs such as `@comments`.

Studio defaults to Hierarchical (`rooted-v1`) for new Buckets. Each directory
has its own Map with one binding per immediate child.
Flat (`flat-v1`) stores every root-relative path and directory-manifest
target in one authenticated root Map and emits one root transition per queued
write transaction.
The Console requires an explicit layout in every Bucket response. The creation
form offers both layouts. Settings allows changes only when the Gateway
reports `layout_editable: true` on an unused Bucket.

V2 uses canonical JSON and codec `0x310002`; the empty manifest is still
`{"entries":[]}` and has CID
`bagbibrabciqnqankd6353tbtbjpdc4zxf2tk6sr5bdwfqb2epdufvjlah2jgmwa`. The
Console requires lossless UnixFS names. It rejects
dot segments, the reserved `@` prefix, NUL, separators, and boundary Unicode
whitespace or U+FEFF.

## Studio apps

See [the Studio runtime guide](RUNTIME.md) for the sandbox, SDK interface,
permission checks, storage adapters and compatibility tests.

The Obsidian workspace is paused in hosted Studio. The desktop companion
can serve it at `/?app=obsidian` with the desktop meta tag. It owns creation
of a dedicated encrypted Bucket. Confirm the local account before pairing.

The local workspace uses same-origin `POST /__obsidian` with an ephemeral
desktop access code and omitted browser credentials. Only the companion
serves that route. The workspace creates and renames Vaults against the
application root, edits Markdown against the selected Vault root, and
issues or revokes desktop pairings. An editor with unsaved changes retains
its draft when another writer publishes a new root. Attachments are opened
in Obsidian. The independent package API below remains limited to its own
data permissions.

Open **App Store** from the Buckets page or go to `/app-store`.
Browse **MALT apps** and **Third-party apps** separately. Search by
name, publisher or tag, then select an app.
Review its access and choose **Install**. Studio creates a Bucket with the
app’s name. Select an installed app to open it, or choose **New instance**
and give the extra instance a distinct name. Each instance has separate
records and its own release binding. The collection shows the app icon
and name, adding instance labels when there are several.

Use **Create Bucket** for files. Empty writable Buckets also offer
**Install app**. Use **Local preview** to test a `.studio.json` file.
Only approve apps
you trust. Use non-sensitive data because anyone with a content CID can
read the corresponding unencrypted bytes.

Apps fill the workspace below the Studio header. Use **View app data**
in the header or **Open in Files** on a Bucket card to browse UnixFS.
Opening Files directly skips app launch. Use **Open app** at the Bucket
root to return.

Studio follows verified main by default and keeps drafts on their original
base. If a save conflicts, Studio keeps both versions. You can stay on
main or inspect the saved copy without publishing it. In Files, open
**Branches**, choose a branch and expand a version to **Open read-only**.
**Return to main** resumes normal editing for writers.

Studio verifies the release lock (`app.json`), the bound package and the
JSON records in `data/` at the selected root.
Launch approval is local to this browser, Gateway, account, Bucket and
package digest. A digest binds the reviewed package bytes. It does not
identify the publisher. The approved app runs in a sandboxed iframe with
an opaque origin. Keep the embedding document's `frame-src blob:` policy
in place. It blocks network frame requests, including navigation away from
the initial `srcdoc`, while permitting local blob URLs for PDF previews.
Studio asks before opening external HTTPS links in a separate tab.
The host sends a snapshot over a private message port
and accepts bounded edits to relative JSON record paths. It checks the
current role, manifest permissions and snapshot before submitting edits
through the existing signed write queue. Store apps write records under
`data/`. Only legacy embedded packages use `app/revision.json`.

Studio checks the catalog on opening a store app and when returning to a
long-lived tab. Compatible updates appear as a notification when the
current main is writable and editing has stopped. **Later** defers that
release for this tab. **Update** changes the shared Bucket's `app.json`
and reopens the app with its existing data. For an explicit release
selection or migration review, use **App versions** at the root in Files.

The Vite bundle includes the package format and runtime. For local development,
run `npm run setup` and `npm run build` in `../studio-apps` before starting
the Console dev server to serve the catalog at `/studio-apps/catalog.json`.

The Gateway release script ships Todo by default. New installations show
the latest published release of each app. Existing Buckets still resolve
their pinned versions, including previously installed Counter releases.
Set `VITE_STUDIO_APP_CATALOG` to an independently hosted catalog URL when
running the script to skip packaging apps and publish updates separately.
Reopening a store app requires a catalog check even on a package cache hit.

See the [Studio app developer guide](../studio-apps/README.md) and
[中文开发者指南](../studio-apps/docs/zh-CN.md) for minimal examples,
the SDK, package validation and automatic publication.

## Development

```bash
npm ci
npm test
npm run dev
```

The development server proxies `/api` to `http://127.0.0.1:8080` by default.
For browsing, point it at a filesystem-CAS Nginx edge. Nginx serves the
public CAS. An edge configured with the production `/api` prefix needs that
prefix in the target, as below (the Vite proxy strips the incoming prefix).
`MALT_GATEWAY_DEV_TARGET` is never compiled into a production release.

```bash
MALT_GATEWAY_DEV_TARGET=http://127.0.0.1:9090/api npm run dev
```

Production builds need no Gateway URL variable:

```bash
npm run build
```

`VITE_MALT_DOCS_URL` is optional and controls only the external **Verify
page** link. The Console consumes the exact `@dewebprotocol/malt` commit pinned
in `package.json` and `package-lock.json`. The package owns the stable browser
API, TypeScript declarations, Worker lifecycle, internal Rust/WASM ABI,
reproducible assets, and its exact MALT Core release binding.

The Console uses the SDK's prebuilt WASM. The package's Vite integration
copies its coordinated verifier/writer asset sets and places them below their
full `SHA256SUMS` digests. From the malt-web root,
`node scripts/check-console-malt-ts.mjs` verifies that the installed `malt-ts` version is
`v0.0.x`, is pinned by an immutable public commit archive, and binds the same
Core release recorded in `studio/malt-core.lock.json`.

Generic verifier/writer conformance, raw Worker RPC, provenance, and WASM build
tests live in `DeWebProtocol/malt-ts`. Studio covers product integration including
same-origin asset deployment, active-release checks, account/Bucket UI,
IndexedDB cache policy, UnixFS application behavior, and Product E2E.

`npm run test:studio-browser` uses installed Google Chrome in headless mode.
It builds the real app host and SDK, runs Vue Router and React Router in the
sandbox, and checks that history traversal preserves unsaved input and the
SDK channel. Playwright intercepts all requests locally, including the
external link confirmation test. No Gateway account or server is needed.

Run `npm run test:verifier-wasm` from `studio/`. This checks
the native authentication corpus against the SHA-256 digest in the installed
SDK lock, then runs the Console Root parser and SDK verifier against valid
and invalid proofs.

`npm run test:writer-wasm` runs UnixFS directory reuse regressions against the
installed package's real KZG and IPA writers. Product E2E runs it after the
Console build. It covers swapping and sharing persisted directory states,
failed submission retries, restored snapshots, evicted handles, and exact
receipts when the final Root reuses an existing directory candidate. Persisted
candidates retain their original lineage; only newly generated Roots are added
to the batch, with the selected final candidate retained for its receipt.

Both WASM checks execute the SDK's public asynchronous Worker APIs in Node.
They use the package's verified local assets. The KZG test also checks that
the precomputed table loads successfully. Run
`node tests/wasm/studio-release.mjs` to compare a full Studio release with the
Root produced by the Bucket writer.

Gateway releases select an exact malt-web commit and package its Studio
build for same-origin deployment. The Gateway records both revisions in
the release manifest. Local development uses the current working tree.

At runtime every Console page starts verifier warm-up in the background without
blocking account or Bucket-list loading. One portable Worker registers both
typed KZG and IPA verification schemes, so resolve, read, Map-proof, mixed-backend,
and artifact verification share one verifier instance and one WASM request.
Pending startup is cancellation-aware: leaving the Console releases its cached
verifier, terminates the Worker, and prevents a pending start guard from
creating it afterward. The verifier and writer Workers load the same Rust
Core module through their respective versioned asset URLs. Each Worker has
its own WebAssembly instance.

The committer is separate and backend-routed. Page startup imports its small
router without blocking account discovery. Once a writable Bucket's observed
head is loaded, the Console derives KZG or IPA from that typed root and starts
the matching writer for the first read. An empty Bucket selects KZG. A write
started before readiness shows a writer-preparation state and does not report
itself as uploading until initialization completes. Both backends use
`malt-writer.wasm`. KZG loads its digest-addressed precomputation table in the
background. IPA supports `direct`, `compact`, and `fast` profiles. In automatic
mode, a browser reporting at most 4 GiB of device memory or at most
four logical processors uses `direct`; other and unknown configurations use
`compact`. `fast` is opt-in and is honored only when the browser reports at
least 8 GiB and eight logical processors.

On a cold load, Writer constructs an ArcSet from its bindings and compares
the computed Root against the requested Root before retaining its handle.
Hierarchical loads only the directories needed for reads or edits. A warm Writer requests
a delta relative to its old Root and applies it locally. Missing or unsuitable
bases fall back to full bindings. The target Root must match in both cases.
For a writable selected head, the Reader waits for the verified ArcSet and
follows its bindings to fetch directory manifests and file payloads. Each
block is still checked against its CID. Chunked files also require metadata
and range proofs. Read-only access, detached roots and unavailable Writer
state use independently verified path proofs. Downloading
a proof for a local binding fetches and verifies portable evidence on demand.

Only one committer may be active or initializing. A live writer session prevents
switching backend, so KZG and IPA do not expose independent parallel readiness.
IPA initialization may fall back from `fast` to `compact` to `direct` (or from
`compact` to `direct`), but never to KZG. Cancellation aborts release guards and
makes the owner stop awaiting the pending load. Browser WebAssembly compilation
itself is not cancellable once started, but cancellation prevents a late Worker
start and disposes a runtime that finishes after its owner has left or changed
the preference. The first write to an empty Bucket bootstraps its canonical
empty map inside the selected committer. Gateway materializes and verifies the
submitted updates before storing them.
File uploads expose the real write pipeline as pending UI states: preparing and
reading local files, uploading file and directory-manifest CAS blocks,
computing the backend-specific root commitment, submitting and validating the
materialization receipt, publishing the root, and finally refreshing and
locally verifying the uploaded directory. A completion message is shown only
after that final refresh succeeds.
Passive cookie-session discovery does not take the global
interaction lock. A restored session at `/buckets` stops at the interactive
Bucket list. A direct `/{bucketId}/{path...}` URL opens that Bucket only after
the current account's Bucket list confirms access, then fetches its current
head; an unavailable Bucket is replaced with `/buckets`. While content
verification is pending, unverified file actions stay locked while safe Bucket
navigation and the account menu remain available.
Official release builds stamp the entry bundle with the Gateway commit and
publish verifier and writer assets in checksum-derived directories.
By default Studio loads those binaries from its own origin. Set
`VITE_MALT_STATIC_ORIGIN` at build time to a trusted HTTPS origin with no
path to serve versioned WASM and the adjacent KZG precomputation table.
The build checks both SDK binaries and emits one shared copy at
`/writer/<WASM SHA-256>/malt-writer.wasm`. Cache this path, the digest-named
table and hashed JS/CSS with `public, max-age=31536000, immutable`. Keep
the HTML and service worker revalidatable. Do not put authenticated API
responses on this static origin.
That origin must serve the same files under the same paths, allow cross-origin
reads from Studio and return `application/wasm` for WebAssembly and
`application/octet-stream` for the table. Keep the complete versioned files
on Studio as well. Studio checks each CDN download against the pinned SDK
SHA-256 digest. A failed request, redirect, incorrect type, integrity failure
or timeout selects the same path on Studio for that file for the rest of
the page lifetime. The download deadline is 3 seconds for each WASM file
and 5 seconds for the larger table. KZG requests both files in parallel.
IPA and Writers initialized in the app view skip the table. Worker scripts,
the writer controller and `/api` stay on
the Studio origin.

With a static origin configured, a small same-origin startup module loads
the entry JS and CSS with build-time integrity hashes. A service worker
tries the CDN for up to 3 seconds for JS and 1.5 seconds for CSS.
It returns verified bytes at the original URLs so module imports and Worker
URLs still resolve against Studio. Unsupported browsers and installations
with another service worker use the original URLs directly. Serve
`/studio-static.js` as JavaScript from the Studio root. The service worker
does not store responses or handle navigation, API calls or unmarked files.
Before starting or recovering the verifier Worker, or loading a deferred
syntax-highlighting bundle, the Console revalidates the active entrypoint and
reloads if an atomic deployment replaced the release behind an older open tab.

Passkeys require HTTPS in production. Gateway derives the WebAuthn RP ID and
allowed origin from its `public_url`, which must be the origin without `/api`.
