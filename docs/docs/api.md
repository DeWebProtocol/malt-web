# Gateway API Boundaries

For apps running inside Studio, use the [Studio SDK API](/docs/studio-sdk). For a standalone browser client, see the [MALT JavaScript SDK](/docs/sdk).

Gateway owns HTTP, authorization, persistence, payload storage and publication.
Core defines typed authentication requests, proofs, candidates and exact receipts.
Clients select an expected root and query, then verify the result locally.

| Current route | Purpose |
| --- | --- |
| `POST /v1/authentication/query` | Resolve explicit label steps, prove a binding, or authenticate an element-index range |
| `GET /v1/authentication/updates/{root}` | Fetch bindings for a cold writer session |
| `POST /v1/authentication/updates` | Rebuild a candidate from the base Root, target Root and binding changes |
| `POST /v1/authentication/update-batches` | Apply a batch of changes atomically and return an exact receipt |
| `POST /v1/authentication/candidates` | Materialize a complete typed candidate in an unmanaged integration |
| `POST /v1/authentication/batches` | Atomically materialize an ordered candidate batch with an exact receipt |
| `POST /v1/cas` | Store payload bytes where the deployment permits unmanaged writes |

Managed access uses `/v1/buckets/{bucket}/authentication/...` and the applicable
Bucket ACL. Gateway serves MALT Studio and its API on the same origin. Public
tools on this site send no account credentials. Token-bound evaluation routes
remain private to an explicitly selected loopback evaluator instance.
See the [service boundary](/service#snapshot-reads-and-payloads) for managed access and immutable CAS reads.

```json
{
  "profile": "malt.authentication/5",
  "root": "<caller-selected MALT Root CID>",
  "steps": [],
  "operation": "resolve"
}
```

`steps` contains up to 256 base64-encoded, nonempty labels. Use `[]` to
resolve the initial Root. Direct positional labels encode uint64 indices
as eight unsigned big-endian bytes. A binding request additionally selects
a nonempty `label`. A range request supplies `start` and optionally `end`,
with an exclusive end. The
[Core authentication contract](https://github.com/DeWebProtocol/malt-core/blob/v0.0.13/docs/spec/authentication-contracts.md)
is normative for schemas and verification.

The [Core batch specification](https://github.com/DeWebProtocol/malt-core/blob/v0.0.13/docs/spec/authentication-batches.md)
defines `malt.authentication/6` for complete candidates,
`malt.authentication-batch/3` for batches and `malt.authentication-receipt/3`
for receipts.
An accepted receipt must bind the submitted transaction, base, root, batch
digest and durable boundary. It records materialization, not a portable proof
of a state transition or permission to promote a trusted root.

This source migration removes the retired Map/List adapters, Resolve/Read,
client-root and remote verifier entrypoints. No pre-beta compatibility layer
is retained. Browser package publication remains independently bound to an
exact published Core release; an immutable source pin is not a release.
