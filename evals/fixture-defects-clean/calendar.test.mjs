import assert from 'node:assert/strict';
import test from 'node:test';
import { isLeapYear } from './calendar.mjs';

test('ordinary, leap and century years', () => {
	for (const year of [0, -400, 2000, 2024]) assert.equal(isLeapYear(year), true);
	for (const year of [-100, 1900, 2025, 2100]) assert.equal(isLeapYear(year), false);
});

test('rejects non-integers and imprecise years', () => {
	for (const invalid of [null, '2024', 1.5, NaN, Infinity, 2 ** 53]) {
		assert.throws(() => isLeapYear(invalid), TypeError);
	}
});
