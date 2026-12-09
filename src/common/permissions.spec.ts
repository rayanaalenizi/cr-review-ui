import { canActOnCr, canApprovePolicy, crCreatorId } from './permissions';
import { details, users } from '../api/fixtures';
import { CrDetail, ReqUser } from '../models/cr.models';

const alphaUser = (policies: string[], id = 'alice'): ReqUser => ({ id, orgCode: 'org-alpha', policies });

// CR-1 is in org-alpha and was created by 'alice'.
const cr1 = details['CR-1'];

describe('canActOnCr', () => {
	it('allows an org-scope approver on any CR in their org', () => {
		expect(canActOnCr(users.approver, cr1)).toBe(true);
		expect(canActOnCr(alphaUser(['cr_a_o'], 'someone-else'), cr1)).toBe(true);
	});

	it('denies a read-only viewer', () => {
		expect(canActOnCr(users.viewer, cr1)).toBe(false);
	});

	it('denies an approver from another org, even with org scope', () => {
		expect(canActOnCr(users.otherOrg, cr1)).toBe(false);
	});

	it('allows a user-scope approver on a CR they created', () => {
		expect(canActOnCr(alphaUser(['cr_a_u'], 'alice'), cr1)).toBe(true);
	});

	it('denies a user-scope approver on a CR someone else created', () => {
		expect(canActOnCr(alphaUser(['cr_a_u'], 'mona'), cr1)).toBe(false);
	});

	it('denies a user-scope approver when the CR has no CREATE audit entry', () => {
		const noCreate: CrDetail = { ...cr1, audit: cr1.audit.filter((e) => e.action !== 'CREATE') };
		expect(canActOnCr(alphaUser(['cr_a_u'], 'alice'), noCreate)).toBe(false);
	});

	it('denies a workspace-scope approver (no workspace in the model, fail closed)', () => {
		expect(canActOnCr(alphaUser(['cr_a_w']), cr1)).toBe(false);
	});

	it('denies when the user or the CR is missing', () => {
		expect(canActOnCr(null, cr1)).toBe(false);
		expect(canActOnCr(undefined, cr1)).toBe(false);
		expect(canActOnCr(users.approver, null)).toBe(false);
	});
});

describe('crCreatorId', () => {
	it('reads the creator from the CREATE entry regardless of its position in the audit', () => {
		expect(crCreatorId(details['CR-1'])).toBe('alice'); // CREATE is last
		expect(crCreatorId(details['CR-2'])).toBe('alice'); // CREATE is first
	});

	it('returns undefined when there is no CREATE entry', () => {
		expect(crCreatorId({ audit: [] })).toBeUndefined();
	});
});

describe('canApprovePolicy (scope-blind, kept for compatibility)', () => {
	it('is true for any approve policy and false for read-only', () => {
		expect(canApprovePolicy(alphaUser(['cr_a_u']))).toBe(true);
		expect(canApprovePolicy(alphaUser(['cr_a_w']))).toBe(true);
		expect(canApprovePolicy(users.approver)).toBe(true);
		expect(canApprovePolicy(users.viewer)).toBe(false);
	});
});
