---
layout: topic
title: Privacy
headline: How end-to-end encryption works
intro: MALT Extension encrypts files on your device. If you alone hold the recovery key, neither MALT nor the app developer can read those files.
action: Set up encrypted files
link: /extension#manage-encrypted-files
---

## 1. Create a key on your device

Open the encrypted file manager in MALT Extension. Your API key lets
you sign in. Generate a separate recovery key for your encrypted storage
and keep a safe copy. Signing in again cannot recover a lost key.

## 2. Encrypt before uploading

The extension encrypts your files and the directory that lists their
names and paths. The storage service sees encrypted bytes, sizes,
opaque file IDs, account and storage metadata, and version activity.

For each encrypted workspace, the extension uses HKDF to derive an
AES-GCM key from the recovery secret and the tenant and Bucket identifiers.

## 3. Unlock inside the extension

On another device, connect to the same Gateway and enter your recovery
key in the extension. It verifies the encrypted data and decrypts it
locally. Studio can open the extension tab, but it receives neither your
key nor the decrypted files. Downloads stay on disk after you lock the tab.

## Which data does this protect?

End-to-end encryption covers files in the extension’s encrypted storage.
**Ordinary Studio files and app records are not end-to-end encrypted.**
An app can read its own records. Publishing an app gives its developer
no automatic account access. On the hosted service, anyone with a
content ID can fetch the corresponding unencrypted bytes.
Use non-sensitive data for ordinary records.

[What the hosted service can read](/service#snapshot-reads-and-payloads)
