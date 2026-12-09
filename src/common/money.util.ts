export function round2(value: number): number {
	return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Format an amount for display, e.g. formatMoney(8500, 'USD') -> 'USD 8,500.00'. */
export function formatMoney(amount: number, currency: string): string {
	const fixed = round2(amount).toFixed(2);
	const [whole, frac] = fixed.split('.');
	const withSep = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	return `${currency} ${withSep}.${frac}`;
}

/** U+2212 MINUS SIGN: typographically matches the plus sign, unlike the hyphen-minus. */
const MINUS = '\u2212';

/**
 * Format a signed change, e.g. +USD 500.00, −USD 200.00, USD 0.00 (zero has no sign).
 * The sign is decided after rounding to cents, so -0.001 shows as USD 0.00, not −USD 0.00.
 */
export function formatSignedMoney(amount: number, currency: string): string {
	const rounded = round2(amount);
	if (rounded === 0) return formatMoney(0, currency);
	const sign = rounded > 0 ? '+' : MINUS;
	return `${sign}${formatMoney(Math.abs(rounded), currency)}`;
}
