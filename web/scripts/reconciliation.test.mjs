import test from 'node:test';
import assert from 'node:assert/strict';
import { passedChecks, reconciliationChecks } from '../src/lib/intercompany-api.ts';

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
