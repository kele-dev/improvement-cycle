// Proleptic Gregorian calendar. Accept any safe integer, including year zero.
export function isLeapYear(year) {
	if (!Number.isSafeInteger(year)) throw new TypeError('Year must be a safe integer');
	return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
