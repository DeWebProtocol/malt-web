# MALT UnixFS Application Model

UnixFS is an application model above typed authentication and immutable payload
objects. The local runtime and managed Console own file/directory meaning;
Core owns label-to-coordinate derivation, coordinates, tree proofs and Root
layouts. The application owns reserved labels and payload discovery.

`malt add --target malt` produces MALT-authenticated structure. The separate
`--target merkle-dag` mode imports IPFS-compatible UnixFS blocks and returns a
DAG CID; its link replay does not claim a MALT proof.

## Choosing a layout

| CLI layout | Authenticated relations |
| --- | --- |
| `--layout flat-v1` | Complete-path labels in one Prefix Root; paths may target payloads or directory manifests directly |
| `--layout rooted-v1` | Immediate-child labels per directory and explicit component traversal between Prefix Roots |

Studio defaults to Hierarchical (`rooted-v1`) for new ordinary Buckets,
including **My Bucket** on the hosted Gateway. Flat (`flat-v1`) remains
available and is required for encrypted Buckets. Standalone imports use
Flat by default. Clients read the selected layout from Bucket metadata.

To change an unused Bucket, open **Buckets → Settings**, choose **Layout**
and click **Save settings**. The hosted Gateway locks the layout when
uploads, staged data or branch history exist. Deleting files retains history.

For example, Flat can resolve `docs/guide.txt` with one path label. Hierarchical
first looks up `docs`, then resolves `guide.txt` in that directory's Root.

## Manifests and payloads

Directory manifests use canonical V2 JSON with explicit `name` and `type`
fields. The current runtime rejects historical name-only V1 encodings and raw
manifest fallback; it never infers file/directory type from a Root layout.

If traversal ends at a Prefix Root, content reading explicitly selects its
ordinary application label `@payload`, encoded as `"QHBheWxvYWQ="`. A flat path
that directly targets a payload or manifest needs no extra payload query. Core treats these bytes like every other label.

Chunked files use Positional authentication for count, an opaque metadata CID
and ordered chunk CIDs. The root payload CID binds canonical
`malt.unixfs.chunks/1` JSON containing `chunk_size` and `total_size` as decimal
strings. The reader verifies those bytes and checks the geometry against the
authenticated count before translating byte intervals into element-index queries.
It then verifies range evidence, fetches and checks chunk bytes and lengths,
and slices the requested interval. A proof alone does not authenticate a
displayed byte buffer. Encrypted UnixFS also checks the CID-bound ciphertext
width against its encrypted manifest.

## MALT Target Symlink Directory Boundary

With `malt add --target malt --layout rooted-v1`, a symlink whose target is a
directory can be followed and materialized as an authenticated Prefix boundary.
Flat mode rejects followed directory symlinks before uploading blocks. This lets symlinked
directory mounts become explicit authenticated subroots. A symlink to a file
is likewise followed and imported as its target payload.

The separate `--target merkle-dag` compatibility path does not follow local
symlinks. It preserves each link as an IPFS UnixFS symlink node containing the
link target text.

## Merkle-DAG UnixFS Terminology

For Merkle-DAG UnixFS compatibility imports and baselines, avoid overloading
`layout`. The native CLI selects this target with `--target merkle-dag`.

File chunk-tree layout:

```text
file-layout=balanced|trickle
```

Directory materialization strategy:

```text
dir-layout=basic|hamt|adaptive
```

HAMT is a directory/map-relation baseline. It is not a large-file content
layout. Large-file range reads compare Merkle/UnixFS chunk structure with MALT
Positional chunk structure.
