# MALT Web

This public repository owns the website, Studio frontend and Studio app tools.
Keep hosted service policy, credentials and deployment configuration in the
owning service repository. Never publish private review inputs.

- Use Node 24 and npm. Keep each project’s package lock independent.
- Develop the React site and Studio on `react`. Keep `main` for the published
  site and `vue` as the comparison and fallback branch until acceptance.
  Publishing Pages and deploying Studio are separate operations.
- The React site lives in `site/` and renders Markdown from `docs/`. From the root run `npm ci`, `npm test`
  and `BASE_PATH=/malt-web/ npm run build`, then run
  `BASE_PATH=/malt-web/ npm run test:site-browser`. Only main publishes to Pages.
- Edit the shared Go and Rust Gateway UI in `studio/`. From there run
  `npm ci`, `npm test`, `npm run build`, `npm run test:studio-browser`,
  `npm run test:verifier-wasm` and `npm run test:writer-wasm`.
  Keep frame transport in `studio/src/apps/sandbox.js`. Route application
  requests through the shared contract in `studio-apps/dev/runtime.js`.
  Read `studio/RUNTIME.md` before changing app capabilities, port messages
  or session policy. Run `npm --prefix ../studio-apps/dev test` for mock changes.
  Check its pinned browser SDK with `node ../scripts/check-console-malt-ts.mjs`.
- For `studio-apps/` install Studio dependencies first, then run `npm run setup`,
  `npm test` and `npm run build` in `studio-apps/`. Keep upstream SDK archives
  and license notices intact. SDK implementation belongs in `malt-ts`.
- Studio selects `@dewebprotocol/malt` in `studio/package.json` and its npm
  lock. Keep the browser SDK pin separate from the vendored Studio SDK.
- Each Gateway branch selects a reviewed web commit in `malt-web.lock` and
  serves Studio alongside `/api`. Edit the UI here and update Gateway pins
  only for requested releases. Run the relevant Gateway E2E tests before
  deployment and verify both branches when adopting a shared revision.
