import test from 'node:test';
import assert from 'node:assert/strict';
import { blockWindows, decodeVaultLog, jsonSafe, normalizeExplorerLog, planSync } from '../src/lib/vault-events.ts';

// Eventos reales del vault de Fuji (0xa0BA…11EE), tal como los devuelve la API de Routescan.
const roleGranted = {
  address: '0xa0ba81f704c74b0607628e91771da7ac5b4b11ee',
  topics: [
    '0x2f8788117e7eff1d82e926ec794901d17c78024a50270940304540a733656f0d',
    '0x0000000000000000000000000000000000000000000000000000000000000000',
    '0x0000000000000000000000003fe726c3abed225e5f2d48048d77136a2ffd4f6d',
    '0x0000000000000000000000003fe726c3abed225e5f2d48048d77136a2ffd4f6d',
  ],
  data: '', blockNumber: '0x39e106b', timeStamp: '0x6aef59f1', logIndex: '0x',
  transactionHash: '0x9bb9d2a5c6720a4fb44b4bf7ac4c012e43f713fe720163dfb974cf70813edeb1',
};
const operativaCreada = {
  address: '0xa0ba81f704c74b0607628e91771da7ac5b4b11ee',
  topics: ['0x647b1cf658cf198ce1aefe5f3157020e0865046234f899ce145b870392dbb9b6', '0x0000000000000000000000000000000000000000000000000000000000000000'],
  data: '0x000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000c43616a612063656e7472616c0000000000000000000000000000000000000000',
  blockNumber: '0x39e106b', timeStamp: '0x6aef59f1', logIndex: '0x2',
  transactionHash: '0x9bb9d2a5c6720a4fb44b4bf7ac4c012e43f713fe720163dfb974cf70813edeb1',
};
// El préstamo intercompany del README: 4 mARGt de la operativa 1 a Caja central.
const transferencia = {
  address: '0xa0ba81f704c74b0607628e91771da7ac5b4b11ee',
  topics: [
    '0xc9269db2bff0bbf34b57009fafc8e51e17c3451d3ddc715da57976d0bd96f6cc',
    '0x0000000000000000000000000000000000000000000000000000000000000001',
    '0x0000000000000000000000000000000000000000000000000000000000000000',
  ],
  data: '0x0000000000000000000000000000000000000000000000003782dace9d90000000000000000000000000000000000000000000000000000000000000000000400000000000000000000000000000000000000000000000000000000000000028464c583a62376165366332342d656263322d346436632d623662372d613732623330306137643262000000000000000000000000000000000000000000000000',
  blockNumber: '0x39e297b', timeStamp: '0x6aef8487', logIndex: '0x',
  transactionHash: '0xc7f2d92f022d56b5868be55b4c7b16e13408402b2e7333253f07691c1e5c98fd',
};

test('explorer logs are normalized despite the "0x" index and empty data quirks', () => {
  const log = normalizeExplorerLog(roleGranted);
  assert.equal(log.blockNumber, BigInt(60690539));
  assert.equal(log.logIndex, 0);
  assert.equal(log.data, '0x');
  assert.equal(log.blockTime.toISOString(), '2026-11-07T17:03:45.000Z');
  assert.equal(normalizeExplorerLog(operativaCreada).logIndex, 2);
});

test('real vault events decode with the app ABI', () => {
  const role = decodeVaultLog(normalizeExplorerLog(roleGranted));
  assert.equal(role.eventName, 'RoleGranted');
  assert.equal(role.args.account.toLowerCase(), '0x3fe726c3abed225e5f2d48048d77136a2ffd4f6d');

  assert.deepEqual(decodeVaultLog(normalizeExplorerLog(operativaCreada)).args, { id: '0', nombre: 'Caja central', minimo: '0', objetivo: '0' });

  const loan = decodeVaultLog(normalizeExplorerLog(transferencia));
  assert.equal(loan.eventName, 'TransferenciaInterna');
  assert.deepEqual(loan.args, { desde: '1', hacia: '0', monto: '4000000000000000000', concepto: 'FLX:b7ae6c24-ebc2-4d6c-b6b7-a72b300a7d2b' });
  assert.doesNotThrow(() => JSON.stringify(loan.args));
});

test('unknown events are kept without a name instead of being dropped', () => {
  const unknown = decodeVaultLog({ ...normalizeExplorerLog(transferencia), topics: [`0x${'ab'.repeat(32)}`] });
  assert.equal(unknown.eventName, null);
  assert.equal(unknown.args, null);
  assert.equal(unknown.transactionHash, transferencia.transactionHash);
});

test('jsonSafe turns nested bigints into strings', () => {
  assert.deepEqual(jsonSafe({ a: BigInt(1), b: [BigInt(2), { c: BigInt(3) }], d: 'x' }), { a: '1', b: ['2', { c: '3' }], d: 'x' });
});

test('sync planning: explorer for history, RPC for the last blocks, cursor kept behind the tip', () => {
  const deployBlock = BigInt(1000);
  const tail = BigInt(100);
  const fresh = planSync({ cursor: null, deployBlock, latest: BigInt(5000), tail });
  assert.deepEqual(fresh, { explorer: { from: BigInt(1000), to: BigInt(4900) }, rpc: { from: BigInt(4901), to: BigInt(5000) }, safeCursor: BigInt(4900) });

  const later = planSync({ cursor: BigInt(4900), deployBlock, latest: BigInt(5300), tail });
  assert.deepEqual(later, { explorer: { from: BigInt(4901), to: BigInt(5200) }, rpc: { from: BigInt(5201), to: BigInt(5300) }, safeCursor: BigInt(5200) });

  // Al día: solo la cola por RPC, y el cursor no avanza.
  const caughtUp = planSync({ cursor: BigInt(5200), deployBlock, latest: BigInt(5300), tail });
  assert.deepEqual(caughtUp, { explorer: null, rpc: { from: BigInt(5201), to: BigInt(5300) }, safeCursor: BigInt(5200) });

  // Vault recién desplegado, dentro de la cola.
  assert.deepEqual(planSync({ cursor: null, deployBlock, latest: BigInt(1050), tail }), { explorer: null, rpc: { from: BigInt(1000), to: BigInt(1050) }, safeCursor: BigInt(999) });
  assert.deepEqual(planSync({ cursor: null, deployBlock, latest: BigInt(900), tail }), { explorer: null, rpc: null, safeCursor: BigInt(999) });
});

test('block windows respect the RPC range limit', () => {
  assert.deepEqual(blockWindows(BigInt(1), BigInt(250), BigInt(100)), [
    { from: BigInt(1), to: BigInt(100) }, { from: BigInt(101), to: BigInt(200) }, { from: BigInt(201), to: BigInt(250) },
  ]);
  assert.deepEqual(blockWindows(BigInt(5), BigInt(5), BigInt(100)), [{ from: BigInt(5), to: BigInt(5) }]);
  assert.deepEqual(blockWindows(BigInt(6), BigInt(5), BigInt(100)), []);
});
