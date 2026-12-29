# Studio release review

Use this operator CLI to review a third-party application and add an approved
release to a Studio catalog. Run the commands from `studio-apps/` after
installing the locked Console dependencies in `../studio/` and running
`npm ci` in `studio-apps/` for the icon renderer. The packager
uses the same MALT Writer as the browser.

## Trust boundary

The CLI runs under one dedicated operator account. Keep its private directory
outside the website and all source checkouts. Restrict its parent directory
and backups to the same operator. On Windows, use a private account ACL. On
Unix the queue checks ownership and mode 0700. Do not expose the CLI or its
arguments directly to authors or web requests.

The operator verifies the publisher's stable account ID and acceptance of
the configured terms before intake. The CLI records that assertion.
It does not authenticate an author, provide a public upload endpoint, or
manage payments. Only the configured OS account operates the queue, and
submissions under its designated publisher ID cannot be self-approved.
Keep one queue per catalog and use a single publishing process.

## Review a submission

For hosted submissions, open **Administration → Review apps**. Verify
publisher identity and repository rights independently. A public link
alone does not grant those rights. The web decision is for source intake
only. After approval, use the recorded publisher ID and check out the
exact linked commit in isolation. Do not resolve a branch or tag again.
Compare the root manifest and listing with the review. If there is no
listing, provide `{"tagIds":[]}` separately. Confirm terms acceptance
before using the CLI and retain the submission ID with the build record.

Prepare a read-only source directory from a trusted intake process. The
input must be a stable, isolated directory with no writers during intake.
Supply `listing.json` separately. The CLI accepts directories only. It
rejects symlinks, hardlinks, hidden paths, existing build output, installed
dependencies, oversized inputs, reserved IDs and unrecognized tags.
Do not submit credentials. Source intake is bounded to 64 MiB and 4,096
entries. A listing is limited to 64 KiB.

```sh
# Configure the reviewing operator's publisher ID, current terms and allowed tags.
node review/cli.mjs /private/studio init review-admin terms-1 books,productivity

# Record the verified publisher and accepted terms. Use the returned submissionId.
node review/cli.mjs /private/studio submit alice terms-1 /intake/books /intake/listing.json
node review/cli.mjs /private/studio build "$SUBMISSION"
node review/cli.mjs /private/studio list
```

The source directory contains `manifest.json`, optional `initial.json`,
and the app files. A static app must have a single root `index.html`.
All its JS and CSS files are included. Bundle external resources and keep
non-runtime scripts out of the source tree. A minimal listing is
`{"tagIds":["books"],"releaseNotes":"Initial release"}`. If supplied, the
listing description must match the manifest.

If the source contains `icon.svg` or `icon.png` beside the manifest, inspect
the rendered `candidate.png` alongside the application. Verify its appearance
and publisher identity. The review digest covers the icon digest. Approval
and publication recheck the PNG bytes. Keep the original source private.

Check the frozen `source/`, `listing.json` and `candidate.studio.json` in
the private submission directory. Inspect the manifest, data version,
publisher, tag IDs, release notes and actual candidate contents. Preview
only in an isolated Studio session with disposable test data. Treat all
submitted code as untrusted. Copy the reviewed `reviewDigest` from the
build record. This binds the exact input hashes, publisher, terms, build
identity, toolchain, release metadata, MALT Root and candidate SHA-256.

```sh
# Approve exactly the candidate that was inspected.
node review/cli.mjs /private/studio approve "$SUBMISSION" "$REVIEW_DIGEST" "Checked source and tested upgrade"
# A separate publishing step rechecks the decision and bytes.
node review/cli.mjs /private/studio publish "$SUBMISSION" /public/studio-apps
```

The destination must be an existing operator-managed directory outside
the queue, containing the current live catalog and immutable releases or
empty for a new catalog. Keep it persistent across Console deployments.
Publishing checks the original decision, validates the MALT Root again,
and writes the approved bytes before replacing the catalog. It never
rebuilds the application. If publication fails, retry the same approved
submission against the same directory. After an interrupted process, check
that no writer remains before clearing any stale `.busy` or `.publishing`
lock. An already published version cannot be replaced. To return a pending
submission instead, run `node review/cli.mjs /private/studio reject "$SUBMISSION" "reason"`.
A rejected submission remains recorded, and its original owner may resubmit.

## Offline npm builder

Static intake needs no Docker. To enable npm builds, pass a pinned Docker
image ID such as `sha256:<64 lowercase hex digits>` as the final argument to
`init`. Prepare this image on an isolated Linux amd64 builder with Node 24,
npm 11, a shell, and an operator-curated offline cache at `/opt/npm-cache`.
Include no credentials, private application files or publishing tools.
The runtime never pulls an image or fetches dependencies. Provision the
cache separately from verified lockfiles.

The job runs `npm ci --include=dev` and `npm run build` without network
access. The container has a read-only filesystem and source mount, a
non-root UID, a 512 MiB temporary workspace, one CPU, 768 MiB memory,
128 processes, and a two-minute deadline. Only bounded entries from
`dist/` are imported and the host checks the original manifest and initial
records. Missing image, Docker, dependencies, lockfile or build script
fails the job. The tool will never run author npm scripts on the host.
Use a dedicated, disposable builder for untrusted code.

Run `node --test review/cli.test.mjs` for static publication, identity and
review gates, input changes and rejection of unsafe build outputs.
