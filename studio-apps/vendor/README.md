# Studio SDK dependency

The applications and standalone starters consume the same npm tarball
from [malt-ts/studio-sdk](https://github.com/DeWebProtocol/malt-ts/blob/a54fd7b9a966fdf172a179988bd6cbc2a8533cc5/studio-sdk/README.md).
Keep client code, declarations, tests and API documentation in malt-ts.
The Studio host and development mock live in malt-web.

The 0.0.5 archive was built with npm 11.6.2 from commit `a54fd7b9a966fdf172a179988bd6cbc2a8533cc5`.
SHA-256 is `e4462bede56f39f90961dab9bb17a9e3c0a26f2f9d33f112251b5400f8ddbb43`.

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
