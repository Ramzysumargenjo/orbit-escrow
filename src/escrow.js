'use strict';
/**
 * OrbitEscrow core — milestone escrow on Stellar using native claimable
 * balances with time predicates. No custom contract, no custodian:
 *
 *   payer ──createClaimableBalance──▶ [ locked XLM ]
 *                                        ├─ recipient may claim at/after releaseAt
 *                                        └─ payer may reclaim at/after reclaimAt
 *
 * Both rights are enforced by the Stellar protocol itself
 * (ClaimPredicate = NOT(beforeAbsoluteTime(t))), so the demo server
 * never holds funds and cannot move them after creation.
 *
 * Horizon access uses node:https directly (no axios, no fetch):
 * GET account/balances, POST /transactions with the signed envelope XDR.
 */
const {
  Keypair, TransactionBuilder, Operation, Claimant,
  Networks, BASE_FEE, Asset, Memo, Account,
} = require('@stellar/stellar-sdk');

const HORIZON_TESTNET = 'https://horizon-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const https = require('node:https');

/** Minimal HTTPS JSON request. Resolves {status, data, text}. */
function httpsJson(url, { method = 'GET', body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      host: u.hostname, path: u.pathname + u.search, method, timeout: 120000,
      headers: body ? { 'content-type': 'application/x-www-form-urlencoded',
                        'content-length': Buffer.byteLength(body) } : {},
    }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; });
      res.on('end', () => {
        let data = {}; try { data = JSON.parse(d); } catch { /* keep {} */ }
        resolve({ status: res.statusCode, data, text: d });
      });
    });
    req.on('timeout', () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
    req.end(body || undefined);
  });
}

/** Predicate that becomes true at/after unix time `t` (seconds). */
function notBefore(t) {
  return Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(String(t)));
}

function validateEscrow({ amountXlm, releaseAt, reclaimAt, recipient, payer }) {
  const amt = Number(amountXlm);
  if (!Number.isFinite(amt) || amt <= 0) throw new Error('amountXlm must be > 0');
  if (amt > 1000) throw new Error('demo cap: amountXlm must be <= 1000');
  if (!/^\d+(\.\d{1,7})?$/.test(String(amountXlm))) {
    throw new Error('amountXlm: max 7 decimal places');
  }
  for (const [name, v] of [['recipient', recipient], ['payer', payer]]) {
    try { Keypair.fromPublicKey(v); } catch { throw new Error(`${name} is not a valid Stellar public key`); }
  }
  if (recipient === payer) throw new Error('recipient and payer must differ');
  if (!Number.isInteger(releaseAt) || !Number.isInteger(reclaimAt)) {
    throw new Error('releaseAt/reclaimAt must be unix seconds (integer)');
  }
  if (reclaimAt <= releaseAt) throw new Error('reclaimAt must be after releaseAt');
  return true;
}

async function horizonJson(path, opts = {}) {
  const r = await httpsJson(`${HORIZON_TESTNET}${path}`, opts);
  if (r.status < 200 || r.status >= 300) {
    const codes = r.data.extras && r.data.extras.result_codes;
    const err = new Error(codes ? JSON.stringify(codes)
      : `Horizon HTTP ${r.status}: ${JSON.stringify(r.data).slice(0, 400)}`);
    err.status = r.status; err.data = r.data;
    throw err;
  }
  return r.data;
}

async function loadAccount(publicKey) {
  const a = await horizonJson(`/accounts/${publicKey}`);
  return new Account(publicKey, a.sequence);
}

/** Submit a signed tx; if the response is lost, poll by hash instead of resubmitting blindly. */
async function submitTx(tx) {
  const hash = Buffer.from(tx.hash()).toString('hex');
  try {
    const data = await horizonJson('/transactions', {
      method: 'POST',
      body: new URLSearchParams({ tx: tx.toXDR() }).toString(),
    });
    return { hash: data.hash, ledger: data.ledger };
  } catch (e) {
    if (e.status) throw e; // Horizon answered: real rejection
    for (let i = 0; i < 6; i++) {
      await sleep(5000);
      try {
        const data = await horizonJson(`/transactions/${hash}`);
        if (data.successful) return { hash: data.hash, ledger: data.ledger };
        throw new Error(`tx ${hash} landed but failed`);
      } catch (e2) { if (e2.status !== 404) throw e2; }
    }
    throw e;
  }
}

async function fundTestnet(publicKey) {
  let lastErr;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const r = await httpsJson(`${FRIENDBOT}/?addr=${encodeURIComponent(publicKey)}`);
      if (r.status >= 200 && r.status < 300) return r.data;
      if (/already|exists|op_already_exists/i.test(r.text)) return { alreadyFunded: true };
      throw new Error(`friendbot HTTP ${r.status}: ${r.text.slice(0, 200)}`);
    } catch (e) {
      lastErr = e;
      await sleep(attempt * 5000);
    }
  }
  throw lastErr;
}

/**
 * Create the escrow. `payerSecret` is used in-memory only to sign;
 * callers must never persist or log it.
 * Returns { balanceId, txHash, ledger }.
 */
async function createEscrow({ payerSecret, recipient, amountXlm, releaseAt, reclaimAt, memo }) {
  const payer = Keypair.fromSecret(payerSecret);
  validateEscrow({ amountXlm, releaseAt, reclaimAt, recipient, payer: payer.publicKey() });
  const account = await loadAccount(payer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.createClaimableBalance({
      asset: Asset.native(),
      amount: String(amountXlm),
      claimants: [
        new Claimant(recipient, notBefore(releaseAt)),
        new Claimant(payer.publicKey(), notBefore(reclaimAt)),
      ],
    }))
    .addMemo(Memo.text((memo || 'OrbitEscrow').slice(0, 28)))
    .setTimeout(180)
    .build();
  tx.sign(payer);
  const res = await submitTx(tx);
  const q = await horizonJson(
    `/claimable_balances?sponsor=${payer.publicKey()}&order=desc&limit=5`);
  const mine = q._embedded.records.find(
    (b) => b.amount === Number(amountXlm).toFixed(7) &&
           b.claimants.some((c) => c.destination === recipient));
  return { balanceId: mine ? mine.id : null, txHash: res.hash, ledger: res.ledger };
}

/** Claim (recipient) or reclaim (payer) — same op, predicate decides. */
async function claimEscrow({ claimerSecret, balanceId }) {
  if (!/^[0-9a-f]{72}$/i.test(balanceId || '')) throw new Error('balanceId must be 72 hex chars');
  const claimer = Keypair.fromSecret(claimerSecret);
  const account = await loadAccount(claimer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.claimClaimableBalance({ balanceId }))
    .setTimeout(180)
    .build();
  tx.sign(claimer);
  const res = await submitTx(tx);
  return { txHash: res.hash, ledger: res.ledger };
}

/** Public status lookup — no keys needed. */
async function escrowStatus(balanceId) {
  try {
    const b = await horizonJson(`/claimable_balances/${balanceId}`);
    return { exists: true, amount: b.amount, asset: b.asset,
             sponsor: b.sponsor, claimants: b.claimants };
  } catch (e) {
    if (e.status === 404) return { exists: false };
    throw e;
  }
}

module.exports = { notBefore, validateEscrow, fundTestnet, createEscrow, claimEscrow, escrowStatus, HORIZON_TESTNET };
