import test from 'node:test';
import assert from 'node:assert/strict';
import { caretAfterFormat, formatAmountDraft, shortAddress } from '../src/lib/amount-format.ts';
import { parseArgt } from '../src/lib/treasury-rail.ts';

test('agrupa miles con puntos mientras se escribe', () => {
  assert.equal(formatAmountDraft('1250000'), '1.250.000');
  assert.equal(formatAmountDraft('1.250.000'), '1.250.000');
  assert.equal(formatAmountDraft('1250000,5'), '1.250.000,5');
  assert.equal(formatAmountDraft('999'), '999');
  assert.equal(formatAmountDraft(''), '');
});

test('limpia lo que no es un monto', () => {
  assert.equal(formatAmountDraft('abc12x3'), '123');
  assert.equal(formatAmountDraft('$ 1 500'), '1.500');
  assert.equal(formatAmountDraft('0001'), '1');
  assert.equal(formatAmountDraft('0'), '0');
});

test('respeta una sola coma decimal', () => {
  assert.equal(formatAmountDraft(',5'), '0,5');
  assert.equal(formatAmountDraft('1,2,3'), '1,23');
  assert.equal(formatAmountDraft('12,'), '12,');
  assert.equal(formatAmountDraft('1,' + '9'.repeat(25)), '1,' + '9'.repeat(18));
  assert.equal(formatAmountDraft('1,555', 2), '1,55');
});

test('lo formateado sigue siendo válido para parseArgt', () => {
  for (const raw of ['1250000', '1250000,50', '0,000000000000000001', '10000000']) {
    assert.doesNotThrow(() => parseArgt(formatAmountDraft(raw)));
  }
  assert.equal(parseArgt(formatAmountDraft('1500000,5')), parseArgt('1.500.000,5'));
});

test('el cursor queda después del mismo dígito', () => {
  assert.equal(caretAfterFormat('12345', 3, '12.345'), 4);
  assert.equal(caretAfterFormat('1.2345', 6, '12.345'), 6);
  assert.equal(caretAfterFormat('1.000,5', 7, '1.000,5'), 7);
  assert.equal(caretAfterFormat('', 0, ''), 0);
  assert.equal(caretAfterFormat('x', 1, ''), 0);
});

test('acorta direcciones sin perder el principio ni el final', () => {
  assert.equal(shortAddress('0xa0BA81F704C74b0607628e91771dA7AC5B4B11EE'), '0xa0BA…11EE');
  assert.equal(shortAddress('0x1234'), '0x1234');
});
