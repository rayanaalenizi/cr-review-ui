import { AbstractControl, ValidationErrors } from '@angular/forms';

/**
 * Fails with `{ blank: true }` when the value is a string of only whitespace. `Validators.required`
 * accepts "   ", so the two are used together: required catches empty, this catches blank.
 */
export function notBlankValidator(control: AbstractControl): ValidationErrors | null {
	const value = control.value;
	return typeof value === 'string' && value.length > 0 && value.trim().length === 0 ? { blank: true } : null;
}
