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

## Inspect a file

Open a file’s menu and select **Proof**. When a portable proof is available,
choose **Download proof JSON**. The [verification tool](/tools/verify)
lets you check the proof on your device. This check concerns the contents
of a snapshot. For privacy, use [encrypted files](/extension).

## Build an app

Start with the [Studio app tutorial](/docs/apps) to work with sample records
locally before installing anything in Studio.
