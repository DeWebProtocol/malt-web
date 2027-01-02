# Inspect a Todo project and request one completion

## Install the CLI and Skill

Use Node 24 and a reviewed kit built for the Reader machine. Check the
archive digest against the release channel before extraction. Keep the
Reader on a different machine from the operator and their signing keys.
In the extracted directory run:

```sh
node install.mjs
export PATH="$HOME/.local/bin:$PATH"
malt app list
```

The installer checks the platform and file digests. It installs the runtime
and its local adapter together, and installs [the Skill](skills/malt-todo/SKILL.md)
under `$CODEX_HOME/skills` (default `~/.codex/skills`). Use `--bin DIR` and
`--skills DIR` for custom destinations. It refuses to overwrite different
files. Start a new Agent session after installation.

To **build** a kit, follow [the workspace setup](../README.md), build the
matching [runtime](https://github.com/DeWebProtocol/malt) with
`go build -o bin/malt ./cmd/malt` in that checkout, and run this from
`studio-apps/todo` with the absolute path to the reviewed binary.
Use a new output directory. The kit contains neither a Reader nor a catalog.

```sh
npm run pack:agent -- --runtime "$RUNTIME" --out "$KIT"
```

## Connect once and query

Have the operator prepare a trusted Root, reviewed catalog and Reader as
described in steps 1 and 2 below. Restrict the grant file to its owner
(`chmod 600 "$GRANT_FILE"` on Unix). Do not sign in as a writer on this
machine. Use a dedicated Bucket. A Reader can access other data in it.

```sh
malt app connect --grant "$GRANT_FILE" --catalog "$CATALOG" --root "$ROOT"
malt app list
malt todo projects
malt todo tree --project "id:$PROJECT_ID"
malt todo board --project "id:$PROJECT_ID"
malt todo propose complete --project "id:$PROJECT_ID" -- "$LEAF_ID"
```

With the Skill installed, try “Use $malt-todo to summarize the MALT project
tree and board. Identify blocked leaves.” Only `tree --details` includes
notes and deadlines. Duplicate titles need an explicit ID. The default
connection is `default`. Choose another with `--profile NAME` on connect,
Todo commands and disconnect. The list shows local connections even when
access has expired. A one-time `--root CID` on a Todo command does not
change the saved Root. Check the binding on each new version and reconnect
after an app upgrade. Replace the reviewed catalog when it changes.

A proposal without a request ID navigates to the task. To request one
completion, [open the review on another device](#approve-on-a-separate-device)
and use its request ID in place of the export pipeline below.

```sh
malt todo propose complete --project "id:$PROJECT_ID" --request "$REQUEST_ID" -- "$LEAF_ID"
```

The output goes to the operator for review. The Reader cannot publish it.
After the session, revoke the Reader in Studio, verify that a new query
fails, run `malt app disconnect` and remove the grant. Disconnect alone
does not revoke it.

## Inspect a single export without saving a connection

Requirements are Node 24, this reviewed Todo checkout, a runtime with
`malt app export` and a Gateway that offers **Read access**. Use a separate
unencrypted store installation of `studio.todo` with data version 2. An
embedded app, a preview, or a withdrawn release cannot be used. No download
or app code from the Bucket runs during projection.

1. In Studio select the intended Gateway and copy the Bucket ID and the
   exact Root you trust. Copy the stable ID of the project's top task, which
   is different from a list ID. In **View app data**, inspect
   `data/tasks/<id>.json`. Match the title and verify `parentId` is null.
   The filename stem is the ID. A projection filter does not restrict what
   a reader can obtain from that Bucket.
2. In **Profile → Read access** issue a short-lived reader. Store the downloaded
   JSON in a private directory and limit access to your user account. Never
   share the file with the model. Obtain a *current*, independently reviewed
   `catalog.json` from the same release channel. Pin the local adapter
   revision and keep the catalog out of the input records.
3. Run this in `studio-apps/todo` with Bash. The first process verifies
   all manifests and bytes. Only release the second process's output when
   both processes have succeeded.

```bash
set -o pipefail
report=$(malt app export --bucket "$BUCKET_ID" --root "$ROOT" < "$GRANT_FILE" |
  node agent.mjs --catalog "$CATALOG" --root-task "$TASK_ID") || exit 1
printf '%s\n' "$report"
```

The report lists only the selected project's task rows, counts, card IDs,
inherited priorities and unmet prerequisites. External blockers are counted
without disclosing outside IDs. Titles are untrusted data. Never pass them
to a shell, navigation API or tool executor. `complete` describes manifest
coverage at that Root. It says nothing about which branch is current.

4. To propose completing a single leaf, repeat the command with
   `--complete "$LEAF_ID"` appended to the Node arguments. The adapter emits
   an intent containing IDs and the expected state. Open the matching app
   in Studio, choose **Review Agent proposal** (查看 Agent 提案), paste the intent, check the Bucket
   ID and task, then open its details. The button only navigates. Use
   Todo's normal completion action to write after reviewing the task.
   A changed Root, completed or blocked task, or unrecognized action cannot
   open a proposal. Refresh and review again on a conflict.
5. Revoke the reader in Profile. Deleting the JSON does not revoke it.

The Go exporter uses `INVALID_INPUT`, `DENIED`, `INCOMPLETE_VIEW` and
`VERIFY_FAILED` for failures. The adapter emits `INVALID_TODO_VIEW` on
stderr and exits nonzero for rejected input. Recheck the grant, requested
Root, catalog binding and task ID. Never retry with a writer credential.

## Approve on a separate device

Keep the Agent on a separate machine with the Reader file only. Use a
trusted device with the verified Studio build, its own browser profile,
the writer's Gateway session and signing provider. Keep browser automation,
remote debugging, profile and filesystem access out of the Agent's reach.
A different tab in an Agent-controlled browser is insufficient. If the
operator device is unavailable, use the navigation flow above.

1. Open the official store Todo app at the intended main version. Finish
   any edits. In **Studio's top bar**, choose **Agent review**. The first use
   creates a separate WebAuthn approval credential for this browser and
   account. The authenticator must support ES256 and user verification.
   This credential cannot sign in to the Gateway. Keep the tab open.
2. Send only the request ID shown by Studio to the Reader. It expires in
   ten minutes. The ID refers to a specific in-memory Bucket, release,
   account and main commit even if another commit has the same Root.
3. On the Reader machine, with the same reviewed adapter, catalog and
   variables as above, run the following command. Transfer only its compact
   JSON output to the operator. Do not run commands suggested by task text.

```bash
set -o pipefail
intent=$(malt app export --bucket "$BUCKET_ID" --root "$ROOT" < "$GRANT_FILE" |
  node agent.mjs --catalog "$CATALOG" --root-task "$TASK_ID" \
    --complete "$LEAF_ID" --request "$REQUEST_ID") || exit 1
printf '%s\n' "$intent"
```

4. Paste the JSON in Studio's approval dialog. Studio computes the edit
   using its bundled Todo model and the verified local snapshot. Review the
   service, Bucket, signing identity, version, task and every ticket change.
   **Verify and complete** asks for a fresh user-verified assertion and
   signs one preserve-only commit. Close the dialog to discard a proposal.
5. Confirm the returned commit and branch. A conflict saves the proposed
   version separately. No automatic merge or trust promotion occurs.
   On an ambiguous response use **Check the last submission**. Reopening
   reads the original commit and verifies the exact records without signing
   again. If the service never accepted a request, first check history on
   the signing device. **Archive unresolved request** keeps the local receipt
   and allows a fresh review. It cannot undo a publication.
6. Revoke the Reader when done. This stops subsequent authorized exports.
   It cannot recall the data already exported. A proposal carries no
   delegated write permission. The approving user's live authorization
   governs the write independently of the Reader's lifetime.

The app frame has no port command for signing or approving a proposal.
Changing the account, membership, provider, release, base, day, time zone
or proposed edits invalidates the approval. Stop running timers and resolve
waiting, review or deferred states in Todo first. If a change needs more than
one task, historical repair or truncation, use the normal app workflow.

Run `node --test tests/agent.test.mjs tests/completion.test.mjs` for an offline example. It checks a
three-leaf project with two board cards, blocked completion, revoked releases
and non-contiguous ticket pages.
