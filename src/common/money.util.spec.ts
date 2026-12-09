import { deltaSign, formatMoney, formatSignedMoney, round2 } from './money.util';

describe('round2', () => {
	it('rounds to cents, including binary floating-point halves', () => {
		expect(round2(1.005)).toBe(1.01);
		expect(round2(0.1 + 0.2)).toBe(0.3);
	});
});

describe('formatMoney', () => {
	it('formats with the currency, thousands separators and two decimals', () => {
		expect(formatMoney(8500, 'USD')).toBe('USD 8,500.00');
		expect(formatMoney(1234567.5, 'EUR')).toBe('EUR 1,234,567.50');
	});
});

describe('formatSignedMoney', () => {
	it('prefixes a positive change with +', () => {
		expect(formatSignedMoney(500, 'USD')).toBe('+USD 500.00');
	});

	it('prefixes a negative change with a minus sign (U+2212)', () => {
		expect(formatSignedMoney(-200, 'USD')).toBe('\u2212USD 200.00');
	});

	it('shows zero without a sign', () => {
		expect(formatSignedMoney(0, 'USD')).toBe('USD 0.00');
		expect(formatSignedMoney(-0, 'USD')).toBe('USD 0.00');
	});

	it('decides the sign after rounding to cents', () => {
		expect(formatSignedMoney(-0.001, 'USD')).toBe('USD 0.00');
		expect(formatSignedMoney(0.004, 'USD')).toBe('USD 0.00');
	});

	it('keeps thousands separators on large negative changes', () => {
		expect(formatSignedMoney(-1234.5, 'USD')).toBe('\u2212USD 1,234.50');
	});
});

describe('deltaSign', () => {
	it('is up, down or zero, decided after rounding to cents like the signed text', () => {
		expect(deltaSign(500)).toBe('up');
		expect(deltaSign(-200)).toBe('down');
		expect(deltaSign(0)).toBe('zero');
		expect(deltaSign(-0.001)).toBe('zero');
		expect(deltaSign(0.004)).toBe('zero');
	});
});
