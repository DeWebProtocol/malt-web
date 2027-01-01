# Studio SDK dependency

The applications and standalone starters consume the same npm tarball
from [malt-ts/studio-sdk](https://github.com/DeWebProtocol/malt-ts/blob/3ea151b3860b52c4c8b02c3369979545b6bf5b64/studio-sdk/README.md).
Keep client code, declarations, tests and API documentation in malt-ts.
The Studio host and development mock live in malt-web.

The 0.0.5 archive was built with npm 11.6.2 from commit `3ea151b3860b52c4c8b02c3369979545b6bf5b64`.
SHA-256 is `8640fb2aea10c70b676bd2bae5e3d276486f2be65562bf01cadd05825c8fd2e7`.

Keep the previous 0.0.4 archive from commit
`1f87e43f2db100a67a0e3b21e377f22b7047babf` intact for reproducibility.
Its SHA-256 is `484321d035547bba380da6c1c1626062b23f8a557c69abe8f12e74dd7db912ae`.

To refresh, run `npm pack` inside the reviewed Studio package in malt-ts.
Check its file list, replace the archive here, update the template and the
application dependencies and regenerate both npm locks. Run the setup,
tests and catalog build in studio-apps. Test a generated starter as well.
No npm registry publication is required.

The archive is unmodified. The upstream repository supplies the
[MIT](LICENSE) and [Apache 2.0](LICENSE-APACHE) license texts alongside its SDK.
