import test from 'node:test';
import assert from 'node:assert/strict';
import { passedChecks, reconciliationChecks, settlementMsFrom } from '../src/lib/intercompany-api.ts';

test('el tiempo de confirmación que manda el navegador se acepta solo si es razonable', () => {
  assert.equal(settlementMsFrom(1420.6), 1421);
  assert.equal(settlementMsFrom(0), 0);
  assert.equal(settlementMsFrom(600_001), null);
  assert.equal(settlementMsFrom(-1), null);
  assert.equal(settlementMsFrom('1500'), null);
  assert.equal(settlementMsFrom(Number.NaN), null);
});

test('una operación conciliada pasó los cinco chequeos, en orden', () => {
  assert.deepEqual(passedChecks('confirmed'), reconciliationChecks.map(check => check.id));
});

test('una revertida pasó todo menos el evento', () => {
  assert.deepEqual(passedChecks('reverted'), ['signer', 'vault', 'calldata', 'block']);
});

test('con la transacción vista pero sin recibo, solo los chequeos de la transacción', () => {
  assert.deepEqual(passedChecks('transaction'), ['signer', 'vault', 'calldata']);
  assert.deepEqual(passedChecks('none'), []);
});
