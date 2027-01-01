# MALT Web

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

MALT Web hosts three independently built frontend projects.

| Directory | Purpose | Delivery |
| --- | --- | --- |
| [site/](site/) and [docs/](docs/) | React website, Markdown documentation and public proof tools | GitHub Pages |
| [studio/](studio/) | React application for accounts, Buckets, files and Studio apps | Gateway serves the bundle alongside `/api` |
| [studio-apps/](studio-apps/) | App tools, templates, Todo and the Counter development example | Verified catalog or standalone packages |

Website: [dewebprotocol.github.io/malt-web](https://dewebprotocol.github.io/malt-web/).

MALT is a general arc-granularity data-authentication system for graph-shaped
relations. Vector-commitment backends authenticate arcs, immutable payloads
remain in content-addressed storage (CAS), and untrusted execution components
locate and serve proofs. UnixFS is one application model over that core. The
user-controlled local runtime supports `flat-v1` and `rooted-v1`
UnixFS layouts. Layout selection and payload handling remain runtime
application concerns.

## Studio development

Use Node 24 and npm. Each project has its own dependency lock. From this
repository root, start Studio with a Gateway listening on `127.0.0.1:8080`.

```sh
cd studio
npm ci
npm run dev
```

See the [Studio guide](studio/README.md#development) for the API proxy, tests
and production build. The [app guide](studio-apps/README.md) covers local
catalogs. Gateway pins a full malt-web commit for its own releases. A change
to Studio alone does not publish the website or deploy a production service.

## Website and Studio releases

The React website and Studio share `main`. GitHub Pages publishes the website.
Each Gateway selects its own Studio revision. Keep the Vue and React router
fixtures for third-party app compatibility. See [Studio runtime](studio/RUNTIME.md)
for the SDK contract and capability checks.

## Website source and verifier pin

Current source uses explicit typed authentication through
`malt.authentication/5`, with Prefix and Positional trees. Retired Map/List,
Resolve/Read and Artifact compatibility adapters are removed. Applications
select every traversal input as opaque label bytes, including the ordinary
`@payload` label where required by their layout. Core also offers optional
`sdk/object` Map/List/Immutable constructors over these current contracts.

The public verifier uses the supported `@dewebprotocol/malt/verifier` API and
copies WASM assets from the exact malt-ts commit pinned in `package-lock.json`.
`verifier-source.json` binds the SDK commit, its Core source identity, the
verifier asset-set digest, and the portable corpus digest. Run
`npm run sync:verifier` after deliberately updating those pins; this website
does not compile WASM or manage its own browser runtime. The current pin is
SDK `0.0.9-rc.7` at `e8a63e12a2ebabe46a2e6f9b17f6a0874bc846bf`, bound to
Core `v0.0.13` at `913a2022849ba492cae89520f0349737875a3a6d`. The portable
`authentication-v1.json` corpus is copied unchanged from that Core release.

The Resolve tool calls the current Gateway typed query route. The Verify tool
imports proof JSON locally and verifies only a query whose Root and request the
user confirms; it does not establish freshness or verify downloaded payload
bytes. See [the tool documentation](docs/tools/verify.md).

## Prerequisites

- Node.js 24
- npm (comes with Node.js)

## Development

```sh
npm install
npm run dev
```

The dev server starts at `http://127.0.0.1:5173`.

## Build

```sh
npm run build
npm run test:site-browser
```

Preview the production build locally:

```sh
npm run preview
```

## Deployment

GitHub Actions checks site changes in pull requests and on `main`. Successful
site builds on `main` publish the static artifact to
[GitHub Pages](https://dewebprotocol.github.io/malt-web/). Pages uses
the Actions publishing source and the `github-pages` environment. The public
site's base path is `/malt-web/`; local development defaults to `/`.

To reproduce the deployed path locally:

```sh
BASE_PATH=/malt-web/ npm run build
BASE_PATH=/malt-web/ npm run preview
```

The managed Gateway Console has its own deployment in the Gateway repository.

## Test

Run documentation, browser-query, local import, asynchronous state, and actual
WASM conformance checks:

```sh
npm test
```

## Documentation Ownership

Protocol behavior, verifier-facing schemas, wire-format notes, compatibility
policy, and MIPs live in
[`DeWebProtocol/malt-core/docs`](https://github.com/dewebprotocol/malt-core/tree/main/docs).
Reproducible benchmark runners, comparison adapters, plans, and research-grade
result generation live in
[`DeWebProtocol/malt-evaluation`](https://github.com/dewebprotocol/malt-evaluation).
This site summarizes concepts, tutorials, and public narrative, and links back
to the implementation repository for source-of-truth technical details.
Managed-service behavior and production deployment are defined by
[`DeWebProtocol/gateway`](https://github.com/DeWebProtocol/gateway).

## Related Repositories

- [`DeWebProtocol/malt-core`](https://github.com/dewebprotocol/malt-core) — application-neutral authentication SDK, normative contracts, MIPs, and verifier
- [`DeWebProtocol/malt-ts`](https://github.com/dewebprotocol/malt-ts) — supported TypeScript/JavaScript API, browser Workers, and WASM assets bound to an exact published Core release
- [`DeWebProtocol/gateway`](https://github.com/dewebprotocol/gateway) (private) — optional untrusted hosted executor, Bucket/CAS gateway, Console deployment, and managed-service integration
- [`DeWebProtocol/malt`](https://github.com/dewebprotocol/malt) — user-controlled MALT local runtime, CLI/daemon, trusted-root policy, UnixFS, and Merkle DAG compatibility; its Go module remains `github.com/dewebprotocol/malt-client` during the initial refactor
- [`DeWebProtocol/malt-evaluation`](https://github.com/dewebprotocol/malt-evaluation) (private) — the `malt-eval-next` experiment protocol, explicit Core/product measurement boundaries, replay accounting, and result provenance
- [`DeWebProtocol/malt-web`](https://github.com/dewebprotocol/malt-web) — website, Studio, app tools and public proof verification
- [`DeWebProtocol/.github`](https://github.com/dewebprotocol/.github) — organization profile and community defaults

## License

MALT Web, Studio and the example apps use the [MIT license](LICENSE).
Dependencies retain their upstream licenses. See the [vendored SDK
notice](studio-apps/vendor/README.md) for the bundled package.
