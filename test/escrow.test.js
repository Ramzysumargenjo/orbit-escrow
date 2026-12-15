'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { Keypair } = require('@stellar/stellar-sdk');
const { validateEscrow, notBefore } = require('../src/escrow');

const a = Keypair.random().publicKey();
const b = Keypair.random().publicKey();
const ok = { amountXlm: '10', releaseAt: 1000, reclaimAt: 2000, recipient: a, payer: b };

test('valid escrow passes', () => assert.equal(validateEscrow(ok), true));
test('rejects zero/negative amount', () => {
  assert.throws(() => validateEscrow({ ...ok, amountXlm: '0' }));
  assert.throws(() => validateEscrow({ ...ok, amountXlm: '-5' }));
});
test('rejects >7 decimal places', () =>
  assert.throws(() => validateEscrow({ ...ok, amountXlm: '1.12345678' })));
test('rejects reclaim before release', () =>
  assert.throws(() => validateEscrow({ ...ok, releaseAt: 2000, reclaimAt: 1000 })));
test('rejects same payer/recipient', () =>
  assert.throws(() => validateEscrow({ ...ok, recipient: b })));
test('rejects bad public key', () =>
  assert.throws(() => validateEscrow({ ...ok, recipient: 'GXXX' })));
test('notBefore builds a NOT(beforeAbsoluteTime) predicate', () => {
  const p = notBefore(1234567890);
  assert.equal(p.constructor.name, 'ClaimPredicateNot');
  assert.equal(p.value.constructor.name, 'ClaimPredicateBeforeAbsoluteTime');
});
