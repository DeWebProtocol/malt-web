# MALT Extension

Use the [Gateway Console](https://gateway.deweb.world) on its own for ordinary
UnixFS Buckets. Install MALT Extension to keep signing keys in the extension
or to manage **end-to-end encrypted Buckets**. Encrypted files open in a
separate extension tab.

## Install the developer preview

You need Chromium 137 or later, Node.js 24 and npm. Download the
[extension source](https://github.com/DeWebProtocol/malt-extension/archive/e95476f9493c38fda995145beffcf68cb828680b.zip)
and extract it. In the extracted project directory, run

```sh
npm ci --ignore-scripts
npm run build
npm test
```

Open `chrome://extensions`, enable **Developer mode**, select **Load
unpacked** and choose the generated `dist` directory. Pin the extension to
your toolbar.

The default Gateway is `https://gateway.deweb.world`. For a private deployment,
follow the [Gateway configuration guide](https://github.com/DeWebProtocol/malt-extension/tree/e95476f9493c38fda995145beffcf68cb828680b#configure-the-gateway).
In **Gateway settings**, enter the HTTPS origin and choose **Save Gateway**.
Switching Gateways disconnects active sessions and locks encrypted tabs.

## Sign changes in Console

1. Finish pending writes. In Console, open **Profile → Key provider** and
   choose **Use extension**.
2. Open an ordinary Bucket. Check the Gateway, account, tenant, app, Bucket
   and requested access before approving. Read access allows browsing.
   Write access also allows signing.
3. Approve the connection once or remember the grant. To revoke it later,
   open **Bucket permissions** in the extension.

The signed commit identifies the key used. The Gateway checks the account
and Bucket permissions separately. If you decline, Console stops that
operation. It will not switch to a different signer.

## Manage encrypted files

1. Select **Open encrypted files** in the extension. Check the Gateway
   address, enter your account's **Gateway API key** and choose **Connect**.
   If you need an API key, contact your Gateway operator.
2. For a new Bucket, select **New Bucket**, enter a name and choose
   **Create**. Select **Generate recovery key**. Save a secure copy before
   choosing **Initialize Bucket**.
3. For an existing Bucket, select its name, enter that Bucket's **recovery
   key** and choose **Unlock**. You can also select an encrypted Bucket
   in Console to open the extension with that Bucket preselected.
4. Select **Lock Bucket** when finished. **Disconnect** or close the tab
   to end the API-key session. Decrypted downloads remain on your device.

::: warning Keep the recovery key
Your API key authenticates the account. Only the Bucket recovery key
unlocks the files. Losing it can make the files unrecoverable.
:::

File names and paths are encrypted within the directory manifest. The
Gateway can see the Bucket name, ciphertext sizes and version activity.
The extension keeps recovery keys and decrypted contents out of Console.
