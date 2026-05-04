/**
 * Phantom + Anchor UI for claim_fee_mode (setClaimFeeMode).
 * Serve this folder over HTTP (not file://) so ./idl/pre_sale_pool.json loads.
 */
import {
  Connection,
  PublicKey,
  Keypair,
} from "https://esm.sh/@solana/web3.js@1.98.0";
/**
 * esm.sh does not re-export `Wallet` as a named export for this package.
 * Use namespace import + a tiny wallet-shaped object for read-only fetch.
 */
import * as anchor from "https://esm.sh/@coral-xyz/anchor@0.29.0?bundle";

/** Must match deployed program */
const PROGRAM_ID = new PublicKey(
  "4qf8JRbx1FZiFs8EiNyhEc7fYdrHxAp19EJTALnMhv2A"
);

const $ = (id) => document.getElementById(id);

/** Avoid double-submit / duplicate identical txs (→ "already been processed"). */
let updateInFlight = false;

function setStatus(msg, kind = "") {
  const el = $("status");
  el.textContent = msg;
  el.className = "status muted" + (kind ? " " + kind : "");
}

async function sha256Utf8(str) {
  const enc = new TextEncoder();
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(str));
  return new Uint8Array(buf);
}

async function poolMetadataPda(programId, poolIndex) {
  const seed = await sha256Utf8(`POOL::METADATA::${poolIndex}`);
  return PublicKey.findProgramAddressSync([seed], programId)[0];
}

function readClaimFeeModeRaw(data) {
  if (!data || data.length < 179) return null;
  const b = data.readUInt8(178);
  return b === 0 || b === 1 ? b : null;
}

/** If Anchor decode fails, read owner pubkey at fixed offset (8 disc + 2 index). */
function readOwnerPubkeyRaw(data) {
  if (!data || data.length < 42) return null;
  return new PublicKey(data.subarray(10, 42));
}

function phantomWallet() {
  const sol = window.solana;
  if (!sol?.isPhantom) {
    throw new Error("Phantom not found. Install https://phantom.app/");
  }
  return {
    publicKey: sol.publicKey,
    signTransaction: sol.signTransaction.bind(sol),
    signAllTransactions: sol.signAllTransactions.bind(sol),
  };
}

/** Satisfies Anchor `Wallet` interface for `account.*.fetch` (no signing). */
function readOnlyWalletAdapter() {
  const kp = Keypair.generate();
  return {
    publicKey: kp.publicKey,
    signTransaction: async (tx) => tx,
    signAllTransactions: async (txs) => txs,
  };
}

async function loadIdl() {
  const res = await fetch(new URL("./idl/pre_sale_pool.json", import.meta.url));
  if (!res.ok) throw new Error("Failed to load IDL (serve folder over HTTP)");
  return await res.json();
}

function getConnection() {
  return new Connection($("cluster").value, "confirmed");
}

async function loadPool() {
  const idx = Number($("poolIndex").value);
  if (!Number.isInteger(idx) || idx < 0 || idx > 65535) {
    setStatus("Invalid pool index", "err");
    return;
  }

  setStatus("Loading…");
  $("result").classList.add("hidden");

  try {
    const conn = getConnection();
    const idl = await loadIdl();
    const ro = new anchor.AnchorProvider(conn, readOnlyWalletAdapter(), {
      commitment: "confirmed",
    });
    const program = new anchor.Program(idl, PROGRAM_ID, ro);
    const pda = await poolMetadataPda(program.programId, idx);

    const acc = await conn.getAccountInfo(pda, "confirmed");
    if (!acc) {
      setStatus("Pool metadata account not found for this index.", "err");
      return;
    }

    let md;
    try {
      md = await program.account.poolMetadata.fetch(pda);
    } catch {
      md = null;
    }

    const rawMode = readClaimFeeModeRaw(acc.data);
    const decoded =
      md &&
      (md.claimFeeMode === 0 || md.claimFeeMode === 1
        ? md.claimFeeMode
        : md.claim_fee_mode === 0 || md.claim_fee_mode === 1
          ? md.claim_fee_mode
          : null);
    const mode = decoded !== null && decoded !== undefined ? decoded : rawMode;

    $("outPda").textContent = pda.toBase58();
    const ownerPk =
      md?.owner instanceof PublicKey
        ? md.owner
        : readOwnerPubkeyRaw(acc.data);
    $("outOwner").textContent = ownerPk?.toBase58?.() ?? "—";
    $("outMode").textContent =
      mode === 0
        ? "0 — OFF (CLAIM_FEE_MODE_OFF)"
        : mode === 1
          ? "1 — ON (CLAIM_FEE_MODE_ON)"
          : `unknown (raw byte: ${rawMode ?? "n/a"})`;

    for (const r of document.querySelectorAll('input[name="mode"]')) {
      r.checked = Number(r.value) === mode;
    }

    $("result").classList.remove("hidden");
    setStatus("Loaded.", "ok");

    const w = window.solana?.publicKey;
    const btn = $("btnUpdate");
    const hint = $("ownerHint");
    if (!w || !ownerPk) {
      btn.disabled = true;
      hint.classList.remove("hidden");
      hint.textContent =
        "Connect Phantom as pool owner to enable Update.";
      return;
    }
    if (!ownerPk.equals(w)) {
      btn.disabled = true;
      hint.classList.remove("hidden");
      hint.textContent = `Connected wallet is not pool owner. Owner: ${ownerPk.toBase58()}`;
    } else {
      btn.disabled = false;
      hint.classList.add("hidden");
    }
  } catch (e) {
    console.error(e);
    setStatus(e.message || String(e), "err");
  }
}

async function connectPhantom() {
  const sol = window.solana;
  if (!sol?.isPhantom) {
    setStatus("Phantom not found.", "err");
    return;
  }
  try {
    const { publicKey } = await sol.connect();
    $("walletLabel").textContent = publicKey.toBase58();
    setStatus("Wallet connected.", "ok");
    if (!$("result").classList.contains("hidden")) await loadPool();
  } catch (e) {
    setStatus(e.message || "Connect cancelled", "err");
  }
}

async function updateMode() {
  if (updateInFlight) return;

  const idx = Number($("poolIndex").value);
  const modeRadio = document.querySelector('input[name="mode"]:checked');
  if (!modeRadio) {
    setStatus("Select a mode.", "err");
    return;
  }
  const mode = Number(modeRadio.value);
  if (mode !== 0 && mode !== 1) {
    setStatus("Invalid mode.", "err");
    return;
  }

  updateInFlight = true;
  setStatus("Sending transaction…");

  try {
    const conn = getConnection();
    const idl = await loadIdl();
    const wallet = phantomWallet();
    const provider = new anchor.AnchorProvider(conn, wallet, {
      commitment: "confirmed",
    });
    const program = new anchor.Program(idl, PROGRAM_ID, provider);
    const pda = await poolMetadataPda(program.programId, idx);

    const acc = await conn.getAccountInfo(pda, "confirmed");
    if (!acc) {
      setStatus("Pool metadata not found.", "err");
      return;
    }
    const onChain = readClaimFeeModeRaw(acc.data);
    if (onChain === mode) {
      setStatus("Pool is already in this mode — no transaction sent.", "ok");
      await loadPool();
      return;
    }

    const sig = await program.methods
      .setClaimFeeMode(idx, mode)
      .accounts({
        poolMetadata: pda,
        user: wallet.publicKey,
      })
      .rpc({ commitment: "confirmed", skipPreflight: false });

    setStatus(`Updated. Signature: ${sig}`, "ok");
    await loadPool();
  } catch (e) {
    console.error(e);
    const msg = (e?.message || String(e)).toLowerCase();
    if (msg.includes("already been processed")) {
      setStatus(
        "Duplicate submit: that exact transaction was already processed. Reloading on-chain state…",
        "ok"
      );
      try {
        await loadPool();
      } catch (e2) {
        console.error(e2);
      }
    } else {
      setStatus(e.message || String(e), "err");
    }
  } finally {
    updateInFlight = false;
  }
}

$("btnConnect").addEventListener("click", connectPhantom);
$("btnLoad").addEventListener("click", loadPool);
$("btnUpdate").addEventListener("click", updateMode);
$("cluster").addEventListener("change", () => {
  setStatus("RPC changed — load pool again.");
});
