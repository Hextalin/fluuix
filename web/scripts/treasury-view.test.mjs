import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountHealth, activityFromEvents, addSettlement, balanceHistory, cashDays, compactAmount,
  intercompanyPositions, loanTotals, median,
} from '../src/lib/treasury-view.ts';

const unit = 10n ** 18n;
const op = (id, sourceId, destinationId, amount, extra = {}) => ({
  id, signer: '0x1', sourceId, destinationId, sourceName: ['Central', 'Palermo', 'Belgrano'][sourceId],
  destinationName: ['Central', 'Palermo', 'Belgrano'][destinationId], amount: String(amount), terms: { kind: 'loan', rateBps: 500 },
  note: '', status: 'confirmed', txHash: null, createdAt: '', confirmedAt: '', ...extra,
});
const event = (name, args, blockTime, index = 0) => ({ blockNumber: String(100 + index), logIndex: index, txHash: `0x${String(index).padStart(64, '0')}`, eventName: name, args, blockTime });

test('salud de una cuenta respecto al objetivo y al mínimo', () => {
  assert.deepEqual(accountHealth({ saldo: String(5n * unit), minimo: String(2n * unit), objetivo: String(10n * unit) }), { state: 'ok', progress: 50, minimumAt: 20 });
  assert.equal(accountHealth({ saldo: String(unit), minimo: String(2n * unit), objetivo: String(10n * unit) }).state, 'low');
  assert.equal(accountHealth({ saldo: String(20n * unit), minimo: '0', objetivo: String(10n * unit) }).progress, 100);
  assert.equal(accountHealth({ saldo: String(unit), minimo: '0', objetivo: '0' }).state, 'unset');
});

test('posiciones: solo préstamos confirmados, el que presta cobra y el que recibe debe', () => {
  const operations = [
    op('a', 0, 1, 3n * unit),
    op('b', 0, 1, 1n * unit),
    op('c', 1, 2, 1n * unit),
    op('d', 2, 0, 5n * unit, { terms: { kind: 'contribution' } }),
    op('e', 2, 0, 7n * unit, { status: 'pending' }),
  ];
  const positions = intercompanyPositions(operations);
  assert.equal(positions.get(0).net, 4n * unit);
  assert.equal(positions.get(1).net, -3n * unit);
  assert.equal(positions.get(2).net, -1n * unit);
  assert.deepEqual(positions.get(1).owes, [{ id: 0, name: 'Central', amount: 4n * unit }]);
  const total = [...positions.values()].reduce((sum, p) => sum + p.net, 0n);
  assert.equal(total, 0n);
  assert.deepEqual(loanTotals(operations), { count: 3, capital: 5n * unit });
});

test('mediana y registro de tiempos de liquidación', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  let list = addSettlement([], { hash: '0xa', seconds: 1.2 });
  list = addSettlement(list, { hash: '0xa', seconds: 1.4 });
  list = addSettlement(list, { hash: '0xb', seconds: Number.NaN });
  assert.deepEqual(list, [{ hash: '0xa', seconds: 1.4 }]);
  assert.equal(addSettlement(Array.from({ length: 20 }, (_, i) => ({ hash: `${i}`, seconds: 1 })), { hash: 'x', seconds: 2 }).length, 20);
});

test('actividad: cruza la referencia FLX con el registro y marca lo que vino de afuera', () => {
  const names = new Map([[0, 'Central'], [1, 'Palermo']]);
  const operations = [op('7c1e', 0, 1, unit)];
  const rows = activityFromEvents([
    event('TransferenciaInterna', { desde: '0', hacia: '1', monto: String(unit), concepto: 'FLX:7c1e' }, '2026-11-29T10:00:00Z', 1),
    event('TransferenciaInterna', { desde: '1', hacia: '0', monto: String(unit), concepto: 'ajuste' }, '2026-11-29T11:00:00Z', 2),
    event('PagoLote', { desde: '1', cantidad: '3', total: String(2n * unit), concepto: 'Proveedores' }, '2026-11-29T12:00:00Z', 3),
    event(null, null, null, 4),
    event('TransferenciaInterna', { desde: '1', hacia: '0', monto: String(unit), concepto: 'DEMO: escenario de presentación' }, '2026-11-29T13:00:00Z', 5),
  ], names, operations);
  assert.equal(rows[4].label, 'Preparación de la demo');
  assert.equal(rows[4].outside, false);
  assert.equal(rows[0].label, 'Préstamo intercompany');
  assert.equal(rows[0].operation.id, '7c1e');
  assert.equal(rows[0].outside, false);
  assert.equal(rows[1].outside, true);
  assert.deepEqual([rows[2].from, rows[2].to, rows[2].amount], ['Palermo', '3 destinatarios', String(2n * unit)]);
  assert.equal(rows[3].kind, 'other');
});

test('historia de saldos reconstruida hacia atrás', () => {
  const now = new Date('2026-11-30T15:00:00');
  const events = [
    event('Pago', { desde: '1', para: '0x2', monto: String(2n * unit) }, new Date('2026-11-30T10:00:00').toISOString(), 1),
    event('TransferenciaInterna', { desde: '0', hacia: '1', monto: String(3n * unit), concepto: 'FLX:x' }, new Date('2026-11-29T10:00:00').toISOString(), 2),
    event('Deposito', { operativa: '0', de: '0x9', monto: String(10n * unit) }, new Date('2026-11-28T10:00:00').toISOString(), 3),
  ];
  const total = balanceHistory(8n * unit, events, 4, now);
  assert.deepEqual(total.map(point => point.balance), [0n, 10n * unit, 10n * unit, 8n * unit]);
  const palermo = balanceHistory(1n * unit, events, 4, now, 1);
  assert.deepEqual(palermo.map(point => point.balance), [0n, 0n, 3n * unit, 1n * unit]);
});

test('días de caja: saldo sobre egresos a terceros, sin contar préstamos', () => {
  const now = new Date('2026-11-30T15:00:00Z');
  const events = [
    event('Pago', { desde: '1', para: '0x2', monto: String(30n * unit) }, '2026-11-20T10:00:00Z', 1),
    event('TransferenciaInterna', { desde: '1', hacia: '0', monto: String(100n * unit), concepto: 'x' }, '2026-11-21T10:00:00Z', 2),
    event('Pago', { desde: '1', para: '0x2', monto: String(999n * unit) }, '2026-09-01T10:00:00Z', 3),
  ];
  assert.equal(cashDays(1, 10n * unit, events, now), 10);
  assert.equal(cashDays(2, 10n * unit, events, now), null);
});

test('montos compactos para resúmenes', () => {
  // Intl separates the suffix with a no-break space.
  assert.equal(compactAmount(3_200_000n * unit), '3,2 M');
  assert.equal(compactAmount(950_000n * unit), '950 mil');
  assert.equal(compactAmount(15n * unit / 10n), '1,5');
  assert.equal(compactAmount(-1_500_000n * unit), '−1,5 M');
});
