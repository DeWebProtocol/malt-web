# Public Service Boundary

MALT Core authenticates relationships relative to a caller-selected Root and
query. The optional Gateway supplies storage, execution and managed service
access. The local runtime and browser clients verify the evidence and returned
payload bytes.

## Website and Studio

The [MALT Web repository](https://github.com/DeWebProtocol/malt-web)
contains the React site in `site/`, the guides in `docs/` and
[MALT Studio](https://gateway.deweb.world) in `studio/`. The website
publishes to GitHub Pages. Gateway selects a reviewed Studio build and
serves it on the same origin as `/api`. The website and Studio independently
select their [browser SDK](https://github.com/DeWebProtocol/malt-ts) versions.

Use the built-in signer for ordinary UnixFS Buckets, or install
[MALT Extension](/extension) to keep signing keys in the extension.
The extension also creates and opens encrypted Buckets. Studio can
display their metadata and launch the file manager. Only the extension
handles the recovery key and decrypted files.

For an application integration, see the [JavaScript SDK](/docs/sdk).
The local [MALT runtime](https://github.com/DeWebProtocol/malt) is another
client: it owns the CLI/daemon, local trust state, UnixFS behavior and
verification.

## Managed Access

Studio provides account sign-in, Bucket selection, file browsing
and uploads. Gateway owns identity, authorization, quotas, service administration
and branch publication. Bucket permissions and service-administrator access
are separate authorities.

Shared authentication, CAS and dataset capabilities follow the runtime's
[public Node API](https://github.com/DeWebProtocol/malt/blob/701fd7f92ce8ba5358e5416319af1aa7e59049fb/docs/node-api.md).
Gateway services apply the caller's permissions and Bucket lifecycle to each
operation. Reader permits queries and reads; candidate export, materialization
and publication require Writer.

A materialization receipt acknowledges persistence at the selected service.
Publishing a branch or observing its head does not accept that Root on behalf
of the client. Concurrent publication may preserve a candidate on a conflict
branch; the application must check the result bound to its original request.

## Snapshot Reads and Payloads

Studio keeps its selected browsing snapshot separate from a newly
observed head. When the workspace is idle and has no local edits, Studio
can verify and follow a newer head automatically. If verification fails,
the current snapshot stays open. Studio checks proofs against the selected
Root and exact query and checks blocks against authenticated CIDs. Browser HTTP cache hits alone do not establish
verification.

Managed Bucket proof queries require authorization. In the current managed
edge design, immutable payloads are separately readable by CID through
`GET|HEAD /api/v1/cas/{cid}`. Store ciphertext or intentionally public bytes
on that public delivery path. Bucket ACL changes affect later authorized
service calls, but cannot recall a public CID download, cached response or
bytes already held by a client. Complete shared-snapshot and cache revocation
policy remains deferred.

The private Gateway repository defines the immutable read contract and deployment procedures.
A source commit or successful build does not establish which version a live
deployment runs.

## Ownership

| Surface | Owner |
| --- | --- |
| Protocol, Root formats, proofs and local authentication | MALT Core |
| Browser API, Workers and distributed WASM | malt-ts |
| Extension signing and encrypted file manager | malt-extension |
| Public website, explanations and proof tools | malt-web |
| Studio interface and app tools | malt-web |
| Managed service, account and Bucket policy | Gateway |
| Local accepted roots, CLI/daemon and UnixFS | MALT runtime |
| Reproducible experiments and result provenance | malt-evaluation |

See [Runtime and Repository Boundaries](/docs/runtime) for the implementation
map and [Gateway API Boundaries](/docs/api) for typed HTTP requests.
