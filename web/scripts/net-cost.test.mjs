import test from 'node:test';
import assert from 'node:assert/strict';
import { netCost } from '../src/lib/net-cost.ts';

test('por banco cada salto paga el 1,2 %; con el rail se paga al entrar y al salir más la rampa', () => {
  assert.deepEqual(netCost({ volume: 50_000_000, hops: 3, rampBps: 50 }), { bank: 1_800_000, rail: 850_000, difference: 950_000 });
});

test('con un solo salto el rail no conviene: la diferencia es negativa', () => {
  const result = netCost({ volume: 10_000_000, hops: 1, rampBps: 50 });
  assert.equal(result.bank, 120_000);
  assert.ok(result.difference < 0);
});

test('entradas fuera de rango no rompen el cálculo', () => {
  assert.deepEqual(netCost({ volume: -5, hops: 0, rampBps: -10 }), { bank: 0, rail: 0, difference: 0 });
  assert.equal(netCost({ volume: 1_000_000, hops: 2.7, rampBps: 0 }).bank, 24_000);
});
