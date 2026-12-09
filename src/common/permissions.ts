import { CrDetail, ReqUser } from '../models/cr.models';

/** Policy-string helpers. Policies are `cr_{action}_{scope}` (see README). */
export function hasPolicy(user: ReqUser, policy: string): boolean {
	return !!user && user.policies.includes(policy);
}

/**
 * Any approve-scope policy.
 *
 * Caution: this ignores scope and org. It answers "does the user hold some approve policy at all",
 * not "may the user approve THIS CR". Use `canActOnCr` to gate an action on a specific CR.
 */
export function canApprovePolicy(user: ReqUser): boolean {
	return ['cr_a_u', 'cr_a_w', 'cr_a_o'].some((p) => hasPolicy(user, p));
}

/** The user who created the CR, taken from its CREATE audit entry; undefined if there is none. */
export function crCreatorId(cr: Pick<CrDetail, 'audit'>): string | undefined {
	return cr.audit.find((entry) => entry.action === 'CREATE')?.byUserId;
}

/**
 * Whether `user` may act (approve or reject) on `cr`, judged by policy scope. Status is NOT checked
 * here; callers combine this with the CR's status.
 *
 * - The user must exist and belong to the CR's org.
 * - `cr_a_o` (org): any CR in the user's org.
 * - `cr_a_u` (user): only CRs the user created, per the CREATE audit entry. No CREATE entry means we
 *   cannot prove ownership, so deny.
 * - `cr_a_w` (workspace): deliberately grants nothing. The model has no workspace on the user or the
 *   CR, so we cannot prove the CR is in the user's workspace. Fail closed rather than guess.
 *
 * Reject uses the same authority as approve: the policy convention has no separate reject action.
 */
export function canActOnCr(user: ReqUser | null | undefined, cr: Pick<CrDetail, 'orgCode' | 'audit'> | null | undefined): boolean {
	if (!user || !cr || cr.orgCode !== user.orgCode) return false;
	if (hasPolicy(user, 'cr_a_o')) return true;
	if (hasPolicy(user, 'cr_a_u')) {
		const creatorId = crCreatorId(cr);
		return creatorId !== undefined && creatorId === user.id;
	}
	return false;
}
