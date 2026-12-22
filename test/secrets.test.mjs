// Passwords, PINs, card numbers and security codes must be hidden before anything is saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBody, cleanResponse, cleanHeaders } from '../extension/lib/rules.js';

test('request data', () => {
  const { text } = readBody('{"user":"pat","password":"hunter2","card":{"pin":1234,"cvv":987,"cardNumber":4111111111111111}}', 'application/json');
  assert.deepEqual(JSON.parse(text), { user: 'pat', password: '{{password}}', card: { pin: '{{pin}}', cvv: '{{cvv}}', cardNumber: '{{cardNumber}}' } });
  assert.equal(readBody('{"pass":12,"fail":0,"id":12345678901234567890}').text, '{"pass":12,"fail":0,"id":12345678901234567890}', 'unchanged when nothing is secret');
  assert.deepEqual(readBody('user=pat&password=hunter2', 'application/x-www-form-urlencoded').fields[1], { key: 'password', value: '{{password}}' });
});

test('replies from the website', () => {
  assert.deepEqual(JSON.parse(cleanResponse('{"id":7,"tempPassword":"hunter2","cards":[{"cvv":123}]}')), { id: 7, tempPassword: '(hidden)', cards: [{ cvv: '(hidden)' }] });
  assert.equal(cleanResponse('{"id":12345678901234567890}'), '{"id":12345678901234567890}');
  assert.equal(cleanResponse('<p>hello</p>'), '<p>hello</p>');
  assert.equal(cleanResponse(''), '');
});

test('headers', () => {
  assert.deepEqual(cleanHeaders({ 'X-Password': 'hunter2', Accept: '*/*' }), { 'X-Password': '{{xPassword}}', Accept: '*/*' });
});
