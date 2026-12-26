# Studio starters

From this folder run `node create.mjs reading vue`. The final argument accepts
`js`, `ts`, `vue` or `react`. Use a new directory. All variants run the same
reading counter with the SDK, native controls and a local Vite mock.

```sh
cd reading
npm install
npm test
npm run dev
```

Open the development URL at `/__studio/`. Enter another tab on the same origin
to observe changes. For a read-only preview append `?mode=preview`. Stop the
server, run `npm run build` and use the generated `dist/` assets together
with the root `manifest.json` and `initial.json`. Change the example ID and
listing before distribution. Commit the generated lockfile for subsequent
`npm ci --include=dev` installs. Keep the `tagIds` field in `listing.json` and
choose tags recognized by the catalog. For [review](../review/README.md),
copy the source, `vendor/` and lockfile into a clean submission directory.
Leave out dotfiles (including `.gitignore`), `node_modules/` and `dist/`.

These are local starters. The generator copies the pinned SDK tarball and the
development host package files into `vendor/` to work without a registry release. Do not
use production data or secrets in the development project. The mock has no
Gateway access or signed MALT node. The TypeScript starter uses Vite's
transpiler. Run a separate type check if the project requires one.
