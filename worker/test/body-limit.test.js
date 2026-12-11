import test from 'node:test';
import assert from 'node:assert/strict';
import { readBody, MAX_BODY_BYTES } from '../src/lib/http.js';

const req = (body, headers = {}) => new Request('https://x/api/leads', { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });

test('requests over the size limit are refused before they are read', async () => {
  await assert.rejects(readBody(req('{}', { 'Content-Length': String(MAX_BODY_BYTES + 1) })), (e) => e.status === 413);
  await assert.rejects(readBody(req(JSON.stringify({ a: 'x'.repeat(MAX_BODY_BYTES) }))), (e) => e.status === 413);
});

test('normal and broken JSON bodies still read as before', async () => {
  assert.deepEqual(await readBody(req('{"a":1}')), { a: 1 });
  assert.deepEqual(await readBody(req('not json')), {});
  assert.deepEqual(await readBody(req('')), {});
  assert.deepEqual(await readBody(req('null')), {});
});
