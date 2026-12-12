import { KeepTogetherPipe, splitKeepTogether } from './keep-together';

describe('splitKeepTogether', () => {
	it('marks hyphenated codes so they can be kept on one line', () => {
		expect(splitKeepTogether('Replace SKU-B supplier')).toEqual([
			{ text: 'Replace ', keep: false },
			{ text: 'SKU-B', keep: true },
			{ text: ' supplier', keep: false },
		]);
	});

	it('handles a code at the end and several codes', () => {
		expect(splitKeepTogether('Move SKU-A to AGR-12')).toEqual([
			{ text: 'Move ', keep: false },
			{ text: 'SKU-A', keep: true },
			{ text: ' to ', keep: false },
			{ text: 'AGR-12', keep: true },
		]);
	});

	it('returns one plain part when there is nothing to keep together', () => {
		expect(splitKeepTogether('Extend agreement term')).toEqual([{ text: 'Extend agreement term', keep: false }]);
	});

	it('returns no parts for an empty string', () => {
		expect(splitKeepTogether('')).toEqual([]);
	});

	it('always joins back to the original text', () => {
		for (const text of ['Add 1 unit of SKU-A', '-SKU-A-', 'a-b-c d', 'Price - SKU-B']) {
			expect(
				splitKeepTogether(text)
					.map((p) => p.text)
					.join(''),
			).toBe(text);
		}
	});

	it('is exposed as a pipe', () => {
		expect(new KeepTogetherPipe().transform('SKU-A')).toEqual([{ text: 'SKU-A', keep: true }]);
	});
});
