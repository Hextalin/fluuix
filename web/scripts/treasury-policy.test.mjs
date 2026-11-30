import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DESTINATION, defaultPolicy, parseLegacyReserves, policyFromRows, policyToJson, policyToRows, rowFromInput,
} from '../src/lib/treasury-policy.ts';
import {
  canPredict, loanCandidate, mostUrgent, preventiveBounds, proposalStillValid, scenarios, thresholdFromHundredths,
} from '../src/lib/treasury-automation.ts';
import { predictThreshold, referenceThreshold } from '../src/lib/server/treasury-model.ts';
import { parseArgt } from '../src/lib/treasury-rail.ts';

const units = value => BigInt(parseArgt(value, true));
const central = { id: 0, nombre: 'Caja central', saldo: parseArgt('9,5') };
const palermo = { id: 1, nombre: 'Local Palermo', saldo: parseArgt('0,5') };
const belgrano = { id: 2, nombre: 'Local Belgrano', saldo: parseArgt('1') };

test('without stored rows the policy is the Palermo demo: same thresholds, reserve and loan as before', () => {
  const policy = policyFromRows([]);
  assert.equal(policy.source, 'default');
  assert.deepEqual(policy.destinations, [DEFAULT_DESTINATION]);
  assert.equal(DEFAULT_DESTINATION.minimum, units('0,25'));
  assert.equal(DEFAULT_DESTINATION.target, units('2'));
  assert.equal(DEFAULT_DESTINATION.vetoSeconds, 180);
  assert.deepEqual([...policy.reserves], [[0, units('5')]]);
  const loan = loanCandidate([central, palermo], policy.reserves, thresholdFromHundredths(75), policy.destinations[0]);
  assert.equal(loan.amount, parseArgt('1,5'));
  assert.equal(loan.rateBps, 500);
});

test('legacy env reserves still extend the default policy and reject the old invalid inputs', () => {
  const extra = parseLegacyReserves('{"2":"5","3":"0.5"}');
  assert.deepEqual([...extra], [[2, units('5')], [3, units('0,5')]]);
  assert.deepEqual([...defaultPolicy(extra).reserves], [[0, units('5')], [2, units('5')], [3, units('0,5')]]);
  assert.equal(parseLegacyReserves(undefined).size, 0);
  for (const raw of ['{"1":"5"}', '{"2":5}', '{"2":"1,5"}', '[]', 'nope']) assert.throws(() => parseLegacyReserves(raw));
});

test('stored rows replace the default, support several monitored accounts and round-trip', () => {
  const rows = [
    { account_id: 2, monitored: true, minimum: units('1').toString(), target: units('3').toString(), max_loan: units('1').toString(), rate_bps: 1250, veto_seconds: 60, funding_reserve: null },
    { account_id: 0, monitored: false, minimum: null, target: null, max_loan: null, rate_bps: null, veto_seconds: null, funding_reserve: units('4').toString() },
    { account_id: 1, monitored: true, minimum: units('0,25').toString(), target: units('2').toString(), max_loan: units('2').toString(), rate_bps: 500, veto_seconds: 180, funding_reserve: units('0,1').toString() },
  ];
  const policy = policyFromRows(rows);
  assert.equal(policy.source, 'database');
  assert.deepEqual(policy.destinations.map(d => d.accountId), [1, 2]);
  assert.deepEqual([...policy.reserves].sort(), [[0, units('4')], [1, units('0,1')]]);
  assert.deepEqual(policyFromRows(policyToRows(policy)), policy);
  const json = policyToJson(policy);
  assert.equal(json.destinations[1].target, units('3').toString());
  assert.doesNotThrow(() => JSON.stringify(json));
});

test('API input is validated and amounts use the Argentine format', () => {
  assert.deepEqual(rowFromInput({ accountId: 2, monitored: true, minimum: '250.000', target: '1.000.000', maxLoan: '500.000,5', ratePercent: '12,5', vetoSeconds: 300 }), {
    account_id: 2, monitored: true, minimum: units('250.000').toString(), target: units('1.000.000').toString(),
    max_loan: units('500.000,5').toString(), rate_bps: 1250, veto_seconds: 300, funding_reserve: null,
  });
  assert.equal(rowFromInput({ accountId: 0, monitored: false, fundingReserve: '0' }).funding_reserve, '0');
  const valid = { accountId: 2, monitored: true, minimum: '1', target: '2', maxLoan: '1', ratePercent: '10', vetoSeconds: 60 };
  for (const [input, message] of [
    [{ ...valid, accountId: 0 }, /caja central/],
    [{ ...valid, target: '1' }, /mayor al mínimo/],
    [{ ...valid, vetoSeconds: 10 }, /veto/],
    [{ ...valid, ratePercent: '101' }, /tasa/],
    [{ ...valid, maxLoan: '0' }, /préstamo máximo/],
    [{ accountId: 3, monitored: false }, /reserva/],
    [{ ...valid, accountId: -1 }, /operativa/],
  ]) assert.throws(() => rowFromInput(input), message);
});

test('loans follow the destination policy: cap, rate and the funding preference', () => {
  const policy = { accountId: 2, minimum: units('1,5'), target: units('3'), maxLoan: units('1'), rateBps: 1250, vetoSeconds: 60 };
  const reserves = new Map([[0, units('9')], [3, units('1')]]);
  const other = { id: 3, nombre: 'Distribuidora SA', saldo: parseArgt('4') };
  // La central no alcanza a prestar sin romper su reserva: presta la operativa con más excedente.
  const loan = loanCandidate([central, palermo, belgrano, other], reserves, policy.minimum, policy);
  assert.deepEqual(loan, { sourceId: 3, sourceName: 'Distribuidora SA', destinationId: 2, destinationName: 'Local Belgrano', amount: units('1').toString(), rateBps: 1250 });
  assert.ok(proposalStillValid([central, palermo, belgrano, other], reserves, policy.minimum, loan, policy.target));
  assert.ok(!proposalStillValid([central, palermo, { ...belgrano, saldo: parseArgt('2,5') }, other], reserves, units('3'), loan, policy.target));
  assert.equal(loanCandidate([central, belgrano], reserves, policy.minimum, { ...policy, target: units('1') }), null);
});

test('the preventive range goes from the minimum to half the target', () => {
  assert.deepEqual(preventiveBounds(DEFAULT_DESTINATION), { floor: 25, ceiling: 100 });
  assert.equal(referenceThreshold({ floor: 25, ceiling: 100 }), 75);
  assert.ok(canPredict(DEFAULT_DESTINATION, units('0,5'), scenarios.surge));
  assert.ok(!canPredict(DEFAULT_DESTINATION, units('1'), scenarios.surge));
  assert.ok(!canPredict(DEFAULT_DESTINATION, units('0,2'), scenarios.surge));
  assert.ok(!canPredict(DEFAULT_DESTINATION, units('0,5'), scenarios.normal));
  assert.equal(preventiveBounds({ ...DEFAULT_DESTINATION, minimum: units('1'), target: units('2') }), null);
  const big = { ...DEFAULT_DESTINATION, minimum: units('1.000.000'), target: units('6.000.000') };
  assert.deepEqual(preventiveBounds(big), { floor: 100000000, ceiling: 300000000 });
});

test('the model is bounded by the destination range and the pitch threshold scales with it', async (t) => {
  const bounds = { floor: 100, ceiling: 400 };
  assert.deepEqual(await predictThreshold(scenarios.surge, '0', 'demo', bounds), { thresholdHundredths: 300, basis: 'both' });
  const previousKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test';
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });
  let answer = { thresholdHundredths: 250, basis: 'sales' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(answer) }] }] }));
  assert.deepEqual(await predictThreshold(scenarios.surge, '0', 'normal', bounds), answer);
  answer = { thresholdHundredths: 75, basis: 'sales' };
  assert.equal(await predictThreshold(scenarios.surge, '0', 'normal', bounds), null);
});

test('the most urgent destination is the lowest balance relative to its threshold', () => {
  const base = { policy: DEFAULT_DESTINATION, loan: { amount: '1' } };
  const a = { ...base, account: { id: 1, nombre: 'A', saldo: '50' }, threshold: BigInt(100) };
  const b = { ...base, account: { id: 2, nombre: 'B', saldo: '200' }, threshold: BigInt(1000) };
  const c = { ...base, account: { id: 3, nombre: 'C', saldo: '10' }, threshold: BigInt(100), loan: null };
  assert.equal(mostUrgent([a, b, c]).account.id, 2);
  assert.equal(mostUrgent([a, b, c], { requireLoan: false }).account.id, 3);
  assert.equal(mostUrgent([c]), undefined);
  assert.equal(mostUrgent([{ ...a, account: { ...a.account, id: 4 } }, a]).account.id, 1);
});
