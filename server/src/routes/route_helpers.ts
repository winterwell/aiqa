import { FastifyReply } from 'fastify';
import { AuthenticatedRequest, checkAccess, isSuperAdmin } from '../server_auth.js';
import { getOrganisation } from '../db/db_sql.js';
import SearchQuery from '../common/SearchQuery.js';

/**
 * Common access check for developer endpoints
 */
export function checkAccessDeveloper(request: AuthenticatedRequest, reply: FastifyReply): boolean {
  return checkAccess(request, reply, ['developer']);
}

/**
 * Common access check for developer/admin endpoints
 */
export function checkAccessDeveloperOrAdmin(request: AuthenticatedRequest, reply: FastifyReply): boolean {
  return checkAccess(request, reply, ['developer', 'admin']);
}

/**
 * Membership check for routes that get the organisation from somewhere other
 * than the ?organisation= query param (the path, the body, or a stored record),
 * which the authenticate middleware does not check.
 * API keys: only the key's own organisation. JWT users: members, or super admins.
 * Returns false and sends 403 if not allowed.
 */
export async function checkMemberOf(
	request: AuthenticatedRequest,
	reply: FastifyReply,
	organisationId: string | null | undefined
): Promise<boolean> {
	if (organisationId) {
		if (request.authenticatedWith === 'api_key') {
			if (request.organisation === organisationId) return true;
		} else if (request.userId) {
			const org = await getOrganisation(organisationId);
			if (org?.members?.includes(request.userId)) return true;
			if (await isSuperAdmin(request.userId)) return true;
		}
	}
	reply.code(403).send({ error: 'Not a member of this organisation' });
	return false;
}

const ROLE_RANK = { trace: 0, developer: 1, admin: 2 } as const;
export type Role = keyof typeof ROLE_RANK;

/**
 * May the caller give out this role (e.g. on an API key)? Only up to their own
 * role, so a developer cannot mint an admin key. Returns false and sends 400/403 if not.
 */
export function checkCanGrantRole(request: AuthenticatedRequest, reply: FastifyReply, role: unknown): boolean {
	if (typeof role !== 'string' || !(role in ROLE_RANK)) {
		reply.code(400).send({ error: `role must be one of: ${Object.keys(ROLE_RANK).join(', ')}` });
		return false;
	}
	const callerRank = request.role ? ROLE_RANK[request.role] : -1;
	if (ROLE_RANK[role as Role] > callerRank) {
		reply.code(403).send({ error: `Cannot grant role '${role}' above your own role '${request.role}'` });
		return false;
	}
	return true;
}

/**
 * Copy of an update body without fields that must not change via PUT:
 * the id, and the owning organisation (which would move the record to another org).
 */
export function withoutOwnershipFields<T extends Record<string, any>>(body: T): Omit<T, 'id' | 'organisation'> {
	const { id, organisation, ...rest } = body || ({} as T);
	return rest;
}

/**
 * Check if user has access to organisation (super admin or member).
 * Returns { isSuper, isMember, org } if access granted, null if denied (and reply sent).
 */
export async function checkOrganisationAccess(
	request: AuthenticatedRequest,
	reply: FastifyReply,
	organisationId: string
): Promise<{ isSuper: boolean; isMember: boolean; org: any } | null> {
	if (!request.userId) {
		reply.code(401).send({ error: 'User ID not found in authenticated request' });
		return null;
	}

	const isSuper = await isSuperAdmin(request.userId);
	const org = await getOrganisation(organisationId);
	if (!org) {
		reply.code(404).send({ error: 'Organisation not found' });
		return null;
	}

	const isMember = org.members.includes(request.userId);
	if (!isSuper && !isMember) {
		reply.code(403).send({ error: 'Access denied. Must be super admin or organisation member' });
		return null;
	}

	return { isSuper, isMember, org };
}

/**
 * Get price per month for a plan type.
 */
export function getPlanPrice(planType: 'free' | 'pro' | 'enterprise', noPaymentNeeded: boolean, customPrice?: number): number {
	if (planType === 'enterprise' && customPrice !== undefined) {
		return customPrice;
	}
	if (noPaymentNeeded || planType === 'free') {
		return 0;
	}
	const priceMap: Record<string, number> = {
		free: 0,
		pro: parseFloat(process.env.STRIPE_PRICE_PRO || '29'),
	};
	return priceMap[planType] || 0;
}

/**
 * Get organisation ID from query params with validation
 */
export function getOrganisationId(request: AuthenticatedRequest, reply: FastifyReply, errorMessage = 'organisation query parameter is required'): string | null {
  const organisationId = (request.query as any).organisation as string | undefined;
  if (!organisationId) {
    reply.code(400).send({ error: errorMessage });
    return null;
  }
  return organisationId;
}

/**
 * Parse search query from request
 */
export function parseSearchQuery(request: AuthenticatedRequest): SearchQuery | null {
  const query = (request.query as any).q as string | undefined;
  return query ? new SearchQuery(query) : null;
}

/**
 * Handle 400 for bad request
 */
export function send400(reply: FastifyReply, errorMessage: string): boolean {
  reply.code(400).send({ error: errorMessage });
  return false;
}
/**
 * Handle 404 for resource not found
 */
export function send404(reply: FastifyReply, resourceName: string): boolean {
  reply.code(404).send({ error: `${resourceName} not found` });
  return false;
}

/**
 * Validate UUID format (RFC 4122)
 */
export function validateUuid(id: string, reply: FastifyReply): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    reply.code(400).send({ error: 'Invalid UUID format' });
    return false;
  }
  return true;
}

