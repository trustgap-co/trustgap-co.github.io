import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';
import { weekOf } from '../src/core/checkstats.js';

describe('safety check: most-met this week', () => {
  test('counts characters per week and lists the top ones', async () => {
    const t = boot();
    for (const v of ['pressure', 'pressure', 'pressure', 'fake_alert', 'deposit', 'deposit']) {
      assert.equal((await t.post('/api/check/met', { villain: v })).status, 200);
    }
    const top = (await t.get('/api/check/top')).data;
    assert.equal(top.total, 6);
    assert.deepEqual(top.top, [{ villain: 'pressure', count: 3 }, { villain: 'deposit', count: 2 }, { villain: 'fake_alert', count: 1 }]);
    // Only known characters; nothing else is stored.
    assert.equal((await t.post('/api/check/met', { villain: '<script>' })).status, 400);
    assert.deepEqual(Object.keys((await t.db('SELECT * FROM check_stats LIMIT 1'))[0]).sort(), ['count', 'villain', 'week']);
  });

  test('weeks start on Monday, Lagos time', () => {
    assert.equal(weekOf(new Date('2026-11-09T10:00:00Z')), '2026-11-09'); // Monday
    assert.equal(weekOf(new Date('2026-11-15T22:30:00Z')), '2026-11-09'); // Sunday 23:30 in Lagos
    assert.equal(weekOf(new Date('2026-11-15T23:30:00Z')), '2026-11-16'); // already Monday 00:30 in Lagos
  });
});
