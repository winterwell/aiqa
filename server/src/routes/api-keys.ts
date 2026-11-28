import { FastifyInstance } from 'fastify';
import {
  createApiKey,
  getApiKey,
  listApiKeys,
  updateApiKey,
  deleteApiKey,
} from '../db/db_sql.js';
import { authenticate, AuthenticatedRequest, checkAccess } from '../server_auth.js';
import { checkAccessDeveloper, checkCanGrantRole, checkMemberOf, getOrganisationId, parseSearchQuery, Role, send404 } from './route_helpers.js';

/**
 * Register API key endpoints with Fastify
 */
export async function registerApiKeyRoutes(fastify: FastifyInstance): Promise<void> {
  // Security: Members of body.organisation only (checkMemberOf), and the key's role cannot exceed the caller's. Only accepts hash (not plaintext).
  fastify.post('/api-key', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloper(request, reply)) return;
    const body = (request.body || {}) as any;
    if (!(await checkMemberOf(request, reply, body.organisation))) return;
    const role = body.role || 'developer';
    if (!checkCanGrantRole(request, reply, role)) return;
    const hash = body.hash ?? body.key_hash;
    const keyEnd = body.keyEnd ?? body.key_end;

    // Ensure we only accept hash, not key (security: frontend should hash before sending)
    if (body.key) {
      reply.code(400).send({ error: 'Cannot accept plaintext key. Send hash instead.' });
      return;
    }

    if (!hash) {
      reply.code(400).send({ error: 'hash is required' });
      return;
    }

    const apiKey = await createApiKey({
      organisation: body.organisation,
      name: body.name,
      hash,
      keyEnd,
      role,
    });

    return apiKey;
  });

  // Security: Members of the key's organisation only (checkMemberOf).
  fastify.get('/api-key/:id', {preHandler: authenticate}, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloper(request, reply)) return;
    const { id } = request.params as { id: string };
    const apiKey = await getApiKey(id);
    if (!apiKey) {
      send404(reply, 'API key');
      return;
    }
    if (!(await checkMemberOf(request, reply, apiKey.organisation))) return;
    return apiKey;
  });

  // Security: Authenticated users only. Organisation membership verified by authenticate middleware. Results filtered by organisationId in database (listApiKeys).
  fastify.get('/api-key', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloper(request, reply)) return;
    const organisationId = request.organisation;
    if (!organisationId) {
      reply.code(400).send({ error: 'organisation query parameter is required' });
      return;
    }
    const searchQuery = parseSearchQuery(request);
    const apiKeys = await listApiKeys(organisationId, searchQuery);
    return apiKeys;
  });

  // Security: Members of the key's organisation only (checkMemberOf). Only name and role can change,
  // and role cannot exceed the caller's - so a key cannot be moved to another organisation or re-keyed.
  fastify.put('/api-key/:id', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloper(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await getApiKey(id);
    if (!existing) {
      send404(reply, 'API key');
      return;
    }
    if (!(await checkMemberOf(request, reply, existing.organisation))) return;
    const body = (request.body || {}) as any;
    const updates: { name?: string; role?: Role } = {};
    if (body.name !== undefined) updates.name = body.name;
    if (body.role !== undefined) {
      if (!checkCanGrantRole(request, reply, body.role)) return;
      updates.role = body.role;
    }
    const apiKey = await updateApiKey(id, updates);
    if (!apiKey) {
      send404(reply, 'API key');
      return;
    }
    return apiKey;
  });

  // Security: Members of the key's organisation only (checkMemberOf).
  fastify.delete('/api-key/:id', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccess(request, reply, ['developer', 'admin'])) return;
    const { id } = request.params as { id: string };

    // Get the API key to find its organisation
    const apiKey = await getApiKey(id);
    if (!apiKey) {
      send404(reply, 'API key');
      return;
    }
    if (!(await checkMemberOf(request, reply, apiKey.organisation))) return;
    
    const deleted = await deleteApiKey(id);
    if (!deleted) {
      send404(reply, 'API key');
      return;
    }
    return { success: true };
  });
}

