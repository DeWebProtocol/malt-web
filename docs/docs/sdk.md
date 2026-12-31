# JavaScript and TypeScript SDK

Building an app inside Studio? Use the [Studio SDK API](/docs/studio-sdk) to access the current installation. The examples below are for clients managing their own sessions.

The [MALT SDK](https://github.com/DeWebProtocol/malt-ts) puts Bucket
sessions, key management and local authentication in one package.
These examples use the same SDK revision as the public verifier.
Studio selects its SDK independently. Install the following revision to try the examples.

```sh
npm install https://github.com/DeWebProtocol/malt-ts/archive/e8a63e12a2ebabe46a2e6f9b17f6a0874bc846bf.tar.gz
```

```ts
import { bucket, writer, verifier, kms, provider } from '@dewebprotocol/malt'
```

| Module | Use it to |
| --- | --- |
| `bucket` | List or create ordinary Buckets, open a session and inspect branches |
| `writer` | Start a WASM writer with `writer.create()` to compute candidate Roots |
| `verifier` | Check a result against your own request with `verifier.verify()` |
| `kms` | Select a built-in, extension or custom signing provider |
| `provider` | Choose where to read Bucket data or connect to a local daemon |

For a verification-only tool, import `{ verifier }` from
`@dewebprotocol/malt/verifier`. Each module has a matching subpath.
Importing the package starts no Worker and opens no signing session.

## Try a local Bucket

Run this in a trusted browser application. The in-memory provider holds
test metadata and branch information for this example. It makes no
Gateway requests and does not persist files.

```ts
import { bucket, kms, provider } from '@dewebprotocol/malt'

const data = provider.memory()
const docs = await bucket.create({ provider: data, name: 'Docs' })
const session = await bucket.open(docs.id, {
  provider: data,
  kms: kms.builtin()
})
try {
  console.log(await session.branches())
} finally {
  await session.close()
}
```

## Connect to a managed Bucket

In a trusted Studio host on the configured Gateway origin, sign in and
install [MALT Extension](/extension). Replace `bkt_example` with an ordinary
Bucket ID your account can read.

```ts
import { bucket, kms, provider } from '@dewebprotocol/malt'

const data = provider.gateway(window.location.origin)
const signer = kms.extension()
try {
  const session = await bucket.open('bkt_example', {
    provider: data,
    kms: signer,
    appId: 'unixfs',
    access: 'read'
  })
  try {
    const head = await session.head()
    console.log(head.revision)
  } finally {
    await session.close()
  }
} finally {
  signer.disconnect()
}
```

The extension checks the configured Studio origin, account, application,
Bucket and access. Only request `access: 'write'` when the application needs
to sign a commit or create a branch. A returned head describes the
Gateway's current view. Verify evidence against a Root your application
has selected before trusting it.

Encrypted files stay in the extension's [file manager](/extension#manage-encrypted-files).
See the [SDK reference](https://github.com/DeWebProtocol/malt-ts/tree/e8a63e12a2ebabe46a2e6f9b17f6a0874bc846bf#application-modules)
for custom key adapters, host authorization and the daemon control API.
