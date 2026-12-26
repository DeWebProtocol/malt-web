# MALT Web

This public repository owns the website, Studio frontend and Studio app tools.
Keep hosted service policy, credentials and deployment configuration in the
owning service repository. Never publish private review inputs.

- Use Node 24 and npm. Keep each project’s package lock independent.
- The VitePress site lives in `docs/`. From the root run `npm ci`, `npm test`
  and `BASE_PATH=/malt-web/ npm run build`. Only the site goes to Pages.
- Edit the shared Go and Rust Gateway UI in `studio/`. From there run
  `npm ci`, `npm test`, `npm run build`, `npm run test:studio-browser`,
  `npm run test:verifier-wasm` and `npm run test:writer-wasm`.
  Check its pinned browser SDK with `node ../scripts/check-console-malt-ts.mjs`.
- For `studio-apps/` install Studio dependencies first, then run `npm run setup`,
  `npm test` and `npm run build` in `studio-apps/`. Keep upstream SDK archives
  and license notices intact. SDK implementation belongs in `malt-ts`.
- Gateway selects a reviewed commit for same-origin deployment. Keep the
  browser API at `/api` and leave the backend pins unchanged unless updating
  a Gateway release. Verify the relevant Gateway E2E before deployment.
