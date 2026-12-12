import { Pipe, PipeTransform } from '@angular/core';

/** A run of text; `keep` marks a hyphenated code (e.g. "SKU-A") that must not wrap at its hyphen. */
export interface TextPart {
	text: string;
	keep: boolean;
}

/** Letters/digits joined by hyphens: "SKU-A", "AGR-1", "re-read". */
const HYPHENATED = /[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+/g;

/**
 * Splits `text` into plain runs and hyphenated codes, in order, so a template can render each code
 * with `white-space: nowrap`. Browsers may wrap after a hyphen, which splits "SKU-A" into "SKU-" / "A".
 * Joining the parts' text always gives back `text`. Pure.
 */
export function splitKeepTogether(text: string): TextPart[] {
	const parts: TextPart[] = [];
	let last = 0;
	for (const match of text.matchAll(HYPHENATED)) {
		const start = match.index ?? 0;
		if (start > last) parts.push({ text: text.slice(last, start), keep: false });
		parts.push({ text: match[0], keep: true });
		last = start + match[0].length;
	}
	if (last < text.length) parts.push({ text: text.slice(last), keep: false });
	return parts;
}

/** Template form of `splitKeepTogether`. Pure pipe: Angular re-runs it only when the text changes. */
@Pipe({ name: 'keepTogether', standalone: true })
export class KeepTogetherPipe implements PipeTransform {
	transform(text: string): TextPart[] {
		return splitKeepTogether(text);
	}
}
