# MALT Design Overview

MALT defines a common data model for apps. Developers decide how to
represent information such as tasks, notes and photos. Each user keeps
their own records and can use their own storage or MALT’s storage service.

## From client/server to client/storage

In a typical client/server (C/S) app, the application server exposes
business operations such as completing a task. The server runs the app’s
rules and reads and writes the provider’s database.

In MALT’s client/storage model, the app runs those rules on the user’s
device. It writes the resulting records to the user’s **data pool** through
a common storage API. The pool holds the user’s data on their own storage
or on MALT storage. The Gateway manages access and storage. It needs
no task-specific endpoints.

A **root** identifies a snapshot. A **path** locates a record in that
snapshot. For example, completing a task changes the root while the path
`tasks/first.json` stays the same. In Studio, the host selects and verifies
the snapshot. The app uses paths relative to its own data directory.

[Compare the two models](/how-it-works) with tasks, notes and photos.

## Get started

- [Use Studio](/studio) to install an app and inspect your own records.
- [Build a Studio app](/docs/apps) to try the data model with a task list.
- [Encrypt files with MALT Extension](/extension) to keep their contents private.
  Ordinary Studio records are not end-to-end encrypted.
- [Choose a storage service](/storage) or explore the [local runtime](/docs/runtime).

## Developer references

- [Studio SDK API](/docs/studio-sdk) for apps that run inside Studio.
- [MALT JavaScript SDK](/docs/sdk) for standalone browser clients.
- [Gateway HTTP API](/docs/api) for clients that send requests directly.

## Implementation

MALT Core represents data as a graph of named relationships. Clients can
check that a server returned the expected records for a particular version
using [proofs](/docs/prooflists). File contents can live separately from
the relationships that organize them.

The current source path separates typed authentication in `malt-core`, service
persistence in `gateway`, and user-controlled trust, daemon and UnixFS behavior
in `malt`. The browser interface lives in `malt-web/studio`.
The exact source and release pins of each integration identify its executable
behavior; a source migration does not imply a published package release.

The local runtime deliberately supports both MALT-authenticated UnixFS and
IPFS-compatible Merkle DAG UnixFS import. Those are separate targets under one
runtime workflow: Merkle DAG compatibility does not change MALT Core semantics
or imply ProofList authentication for the returned DAG root.

## Core Claim

Merkle DAG systems commit traversal structure implicitly inside parent object
content. This is powerful for immutable content, but evolving structure can
force ancestor-dependent rewrites and retrieval-depth costs.

MALT changes the boundary:

- applications submit opaque label–target bindings and derive authentication coordinates
- a standalone authentication tree commits coordinates and verifies proofs
- Prefix and Positional layouts are selected by a Root descriptor
- KZG and IPA provide commitment backends
- `engine` and `traversal` compose those primitives through narrow materializer capabilities
- `malt.authentication/5` carries explicit queries and locally verified evidence
- retained writers produce candidates and exact materialization batches
- immutable payloads remain ordinary CAS data

MALT makes relation maintenance explicit and verifiable. Updates still change
affected authenticated ancestors when an application nests Roots; evaluation
must count that work along with payload, index and commitment costs.

## Three Separated Concerns

```text
Payload storage       Arc authentication          Execution and access
CAS objects + CIDs    typed arcs + VC proofs      layouts, ArcTable, caches,
        |              auth/tree               executors, gateways
        |                     ^                            |
        +--- payload CID -----+--- result + ProofList -----+
```

Core's public application-neutral APIs live in `sdk/authentication`, with
optional graph construction through `sdk/object`. Typed
coordinate derivation, the authentication tree, engine and graph traversal are separate
modules. Core contains no persistent ArcTable, CAS, HTTP server, daemon or UnixFS.

UnixFS composes these primitives through flat and rooted layouts.
Object Map/List constructors use the same authentication contracts; application
layout selection does not restore the retired semantic adapters.

## Read Interface

The verifier-facing read shape is:

```text
Authenticate(root, label steps, operation) -> authentication result
Verify(request, result) -> valid / invalid
```

The root is the caller's correctness handle. The server runtime may accelerate
resolution and proof assembly, but the reader checks the returned result
against the supplied root.

## Write Interface

Application planners prepare typed state, and the retained writer computes
local candidates before exact materialization:

```text
Prepare / Apply / Export -> candidate
MaterializeBatch(exact ordered candidates) -> durable receipt
```

The write receipt is operational metadata. It is not a correctness object and
does not make the server the owner of a head.

The [typed API boundary](/docs/api) separates candidate computation, atomic
materialization receipts and application-owned root acceptance.

## What MALT Does Not Own

MALT core does not choose the latest root, publish authoritative heads,
guarantee freshness, arbitrate multi-writer conflicts, provide global
availability, or define tenant and quota policy. Those are application or
deployment concerns built around MALT. Managed gateway service behavior belongs
in the separate `DeWebProtocol/gateway` repository.

The current source removes retired Map/List, Resolve/Read, client-root and
Artifact compatibility interfaces. It remains pre-beta; independent package
releases retain their own exact provenance requirements.

## Where to Go Next

- [Problem: Structure Embedded in Identity](/narrative/problem)
- [MALT Abstraction](/narrative/abstraction)
- [Root-Centric HTTP API](/docs/api)
- [ProofLists](/docs/prooflists)
- [MALT UnixFS Application Model](/docs/unixfs-layout)
