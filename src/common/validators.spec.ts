import { FormControl } from '@angular/forms';
import { notBlankValidator } from './validators';

describe('notBlankValidator', () => {
	const check = (value: string | null) => notBlankValidator(new FormControl(value));

	it('flags whitespace-only text', () => {
		expect(check('   ')).toEqual({ blank: true });
		expect(check('\n\t ')).toEqual({ blank: true });
	});

	it('leaves empty values to Validators.required and accepts real text', () => {
		expect(check('')).toBeNull();
		expect(check(null)).toBeNull();
		expect(check('  Too expensive ')).toBeNull();
	});
});
