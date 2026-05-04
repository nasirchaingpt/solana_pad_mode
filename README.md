# Claim fee mode UI

Small static page to **read** and **update** `pool_metadata.claim_fee_mode` (`setClaimFeeMode`) using **Phantom**.

## Requirements

- Phantom browser extension
- Pool **owner** wallet in Phantom (only the owner can update)
- Serve files over **HTTP** (the app loads `./idl/pre_sale_pool.json` with `fetch`)

## Run locally

From this folder:

```bash
npx --yes serve .
```

Open the URL shown (e.g. `http://localhost:3000`), pick **Devnet** or **Mainnet**, enter **pool index**, click **Load pool**, then **Update mode** if you are the owner.

## Program ID

Default: `4qf8JRbx1FZiFs8EiNyhEc7fYdrHxAp19EJTALnMhv2A` (see `app.js`).

If you deploy elsewhere, edit `PROGRAM_ID` in `app.js` and refresh the IDL copy in `idl/pre_sale_pool.json` from `target/idl/pre_sale_pool.json` after `anchor build`.
# solana_pad_mode
