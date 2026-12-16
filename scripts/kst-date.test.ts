/**
 * Test of the date that translation:create stamps into translation_date.
 *
 * Run: pnpm exec tsx --test scripts/kst-date.test.ts. `pnpm test:scripts` runs it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kstDate } from './lib/kst-date';

test('kstDate gives the Korean calendar date on both sides of midnight', () => {
	assert.equal(kstDate(new Date('2026-12-16T14:59:59Z')), '2026-12-16');
	assert.equal(kstDate(new Date('2026-12-16T15:00:00Z')), '2026-12-17');
	assert.equal(kstDate(new Date('2026-12-31T16:12:00Z')), '2027-01-01');
});
