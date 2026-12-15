'use strict';
/**
 * One-command end-to-end demo on Stellar TESTNET (free, Friendbot-funded):
 *   npm run demo
 * Creates a payer + recipient, locks 10 testnet XLM in an OrbitEscrow
 * that unlocks in ~15s, waits, then the recipient claims it.
 * Prints tx hashes judges can verify on a testnet explorer.
 * Keys are generated in memory and never written to disk.
 */
const { Keypair } = require('@stellar/stellar-sdk');
const { fundTestnet, createEscrow, claimEscrow, escrowStatus } = require('./escrow');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const explorer = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;

(async () => {
  const payer = Keypair.random();
  const recipient = Keypair.random();
  console.log('payer    ', payer.publicKey());
  console.log('recipient', recipient.publicKey());
  console.log('funding both via Friendbot (testnet, free)…');
  await fundTestnet(payer.publicKey());
  await sleep(5000); // Friendbot rate-limits bursts from one IP
  await fundTestnet(recipient.publicKey());

  const now = Math.floor(Date.now() / 1000);
  const releaseAt = now + 15;          // recipient may claim after this
  const reclaimAt = now + 7 * 24 * 3600; // payer may reclaim after this
  console.log('creating escrow…');
  const esc = await createEscrow({
    payerSecret: payer.secret(), recipient: recipient.publicKey(),
    amountXlm: '10', releaseAt, reclaimAt, memo: 'OrbitEscrow demo',
  });
  console.log('\nescrow created');
  console.log('  balanceId', esc.balanceId);
  console.log('  tx       ', esc.txHash, '\n           ', explorer(esc.txHash));
  console.log('  status   ', JSON.stringify(await escrowStatus(esc.balanceId)));

  const waitS = Math.max(0, releaseAt - Math.floor(Date.now() / 1000)) + 2;
  console.log(`\nwaiting ${waitS}s for release time…`);
  await sleep(waitS * 1000);

  const claim = await claimEscrow({ claimerSecret: recipient.secret(), balanceId: esc.balanceId });
  console.log('recipient claimed');
  console.log('  tx       ', claim.txHash, '\n           ', explorer(claim.txHash));
  console.log('  status   ', JSON.stringify(await escrowStatus(esc.balanceId)), '(exists:false = fully claimed)');
  console.log('\nDEMO OK — escrow locked, time-gated, and claimed on Stellar testnet.');
})().catch((e) => {
  console.error('DEMO FAILED:', e.response?.data?.extras?.result_codes || e.message);
  process.exit(1);
});
