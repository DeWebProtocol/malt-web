# Inspect a Todo project locally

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

Run `node --test tests/agent.test.mjs` for an offline example. It checks a
three-leaf project with two board cards, blocked completion, revoked releases
and non-contiguous ticket pages.
