import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SCENARIO, parseScenario, planScenario, railStateFromAccounts } from '../src/lib/presenter.ts';
import { isRailState } from '../src/lib/treasury-rail.ts';

const unit = 10n ** 18n;
const account = (id, saldo, nombre = `Operativa ${id}`) => ({ id, nombre, saldo: String(saldo) });
const total = (accounts, steps) => {
  const balances = new Map(accounts.map(a => [a.id, BigInt(a.saldo)]));
  for (const step of steps) {
    if (step.kind === 'transfer') { balances.set(step.from, balances.get(step.from) - step.amount); balances.set(step.to, balances.get(step.to) + step.amount); }
    if (step.kind === 'deposit') balances.set(step.to, balances.get(step.to) + step.amount);
    if (step.kind === 'withdraw') balances.set(step.from, balances.get(step.from) - step.amount);
  }
  return balances;
};

test('el escenario por defecto es el del README: central 9,5 y Palermo 0,5', () => {
  assert.deepEqual([...DEFAULT_SCENARIO], [[0, 95n * unit / 10n], [1, unit / 2n]]);
  assert.deepEqual([...parseScenario('')], [...DEFAULT_SCENARIO]);
  assert.deepEqual([...parseScenario('{"0":"10","2":"1.25"}')], [[0, 10n * unit], [2, 125n * unit / 100n]]);
  assert.throws(() => parseScenario('{"0":"-1"}'));
  assert.throws(() => parseScenario('[]'));
});

test('mueve entre las operativas del escenario antes de depositar o retirar', () => {
  const accounts = [account(0, 6n * unit), account(1, 4n * unit), account(2, 7n * unit)];
  const steps = planScenario(accounts, DEFAULT_SCENARIO);
  assert.deepEqual(steps, [
    { kind: 'transfer', from: 1, to: 0, amount: 35n * unit / 10n },
    { kind: 'deposit', to: 0, amount: 0n },
  ].filter(step => step.amount > 0n));
  const after = total(accounts, steps);
  assert.equal(after.get(0), 95n * unit / 10n);
  assert.equal(after.get(1), unit / 2n);
  assert.equal(after.get(2), 7n * unit, 'no toca las operativas fuera del escenario');
});

test('deposita lo que falta y retira lo que sobra', () => {
  const short = [account(0, 2n * unit), account(1, 0n)];
  assert.deepEqual(planScenario(short, DEFAULT_SCENARIO), [
    { kind: 'deposit', to: 0, amount: 75n * unit / 10n },
    { kind: 'deposit', to: 1, amount: unit / 2n },
  ]);
  const rich = [account(0, 20n * unit), account(1, 3n * unit)];
  const steps = planScenario(rich, DEFAULT_SCENARIO);
  assert.deepEqual(steps, [
    { kind: 'withdraw', from: 0, amount: 105n * unit / 10n },
    { kind: 'withdraw', from: 1, amount: 25n * unit / 10n },
  ]);
});

test('si ya está en posición no hace nada, y falla si falta una operativa', () => {
  assert.deepEqual(planScenario([account(0, 95n * unit / 10n), account(1, unit / 2n)], DEFAULT_SCENARIO), []);
  assert.throws(() => planScenario([account(0, unit)], DEFAULT_SCENARIO), /operativa 1/);
});

test('el plan B arma un estado válido para el simulador, con huecos inactivos', () => {
  const state = railStateFromAccounts([
    { id: 0, nombre: 'Caja central', saldo: String(9n * unit), minimo: '0', objetivo: '0' },
    { id: 2, nombre: 'Belgrano', saldo: String(unit), minimo: String(2n * unit), objetivo: String(unit) },
  ]);
  assert.ok(isRailState(state));
  assert.equal(state.operativas[1].activa, false);
  assert.equal(state.operativas[2].objetivo, String(2n * unit), 'el objetivo nunca queda debajo del mínimo');
});
