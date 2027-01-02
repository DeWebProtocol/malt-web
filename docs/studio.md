---
tour:
  - name: Files
    image: files
    text: Browse folders and upload files to a Bucket, a workspace with its own version history.
  - name: Buckets
    image: buckets
    text: Organize projects in separate Buckets and open encrypted files in MALT Extension.
  - name: Verification
    image: proof
    text: Inspect the current snapshot and request a portable proof to check in the browser.
---
# Get started with MALT Studio

[Open Studio](https://gateway.deweb.world) and sign in. Choose **App Store**
to install an app, or **Create Bucket** to organize ordinary files. A Bucket
is a workspace for one app instance or a collection of files.

For sensitive files, use [MALT Extension](/extension#manage-encrypted-files).
Ordinary files and Studio app records are not end-to-end encrypted.
Anyone with a content ID can retrieve the corresponding unencrypted bytes
on the [hosted service](/service#snapshot-reads-and-payloads).

<!-- tool -->

## Try an app

1. In **App Store**, select an app and review the publisher and requested access.
2. Choose **Install** and open the app from your collection.
3. Use **View app data** to inspect its records. Choose **Open app** to return.
4. To keep two separate sets of records, choose **New instance** and give it a name.

Each instance runs in an isolated frame in your browser. The app can read
its own records and request edits if you have write access. Installing it
does not give the publisher your account credentials.

## Share one Bucket

These controls require a Gateway with account sharing enabled. Try them
with a separate, unencrypted Bucket containing sample data. Anyone you
authorize may see **every project and earlier version** in it.

- **Invite a person.** Ask them to copy their account ID from **Profile →
  Sharing** on the same Gateway. Select your Bucket, choose **Manage access**
  and invite them as a reader or writer. Writers can publish changes. The
  recipient has seven days to accept under **Invitations to me**. After
  acceptance, access continues until removal. Use the same panel to change
  a role, withdraw an invitation or remove a member.
- **Connect a tool.** In **Profile → Read access**, choose **Manage tokens**,
  check the Bucket ID, enter a label and choose an expiry. Download the
  credential once and keep the file private. To rotate, create a replacement,
  test it and revoke the previous token. Revocation stops future access
  through that credential. It cannot recall copies or hide public CIDs.
- **Change sign-in methods.** Check another password or passkey works before
  unlinking Google. Revoke a lost device separately. Removing a key label
  only removes its display name. Keep your encryption recovery material safe.

## Approve a Todo task {#approve-a-todo-task}

Keep your signed-in Studio device separate from the Agent. Give the Agent
a time-limited Reader for the dedicated Bucket. In the official Todo app,
choose **Agent review** in Studio's top bar and set up the local approval
key. Send the request ID to the Agent. Paste its proposal into the same
dialog within ten minutes.

Check the account, task, version and daily ticket before choosing **Verify
and complete**. Your device verifies your presence and signs this edit only.
If someone else changed the task, Studio preserves a conflict copy instead
of overwriting main. If the connection drops, check the previous submission
before proposing another change. The review inside Todo itself only opens
a task. Only Studio can approve a proposal.

## Find a version

In Bucket settings, open **Preferences**. **Latest version** shows the tip
first. **Show history** in **Branches** reveals earlier versions. This
setting leaves storage usage and conflict copies unchanged. When a save
creates a conflict branch, open **Branches**, select the saved copy and
inspect the changed paths. Compare with main before copying over any edits.
Keep the original until you have reopened and checked the result.

A Gateway name such as `team/reports` is local to the selected service. Use
**Find a Bucket by name** and check the returned ID against the one you
expect before opening. A retired name cannot be reused.

Review the publisher, version and access again before updating an app.
Finish pending edits first. **Forget app approvals** removes the local
launch permission and keeps your data. Foreground notices require an open,
active app. Closing it stops delivery.

## Inspect a file

Open a file’s menu and select **Proof**. When a portable proof is available,
choose **Download proof JSON**. The [verification tool](/tools/verify)
lets you check the proof on your device. This check concerns the contents
of a snapshot. For privacy, use [encrypted files](/extension).

## Build an app

Start with the [Studio app tutorial](/docs/apps) to work with sample records
locally before installing anything in Studio.
