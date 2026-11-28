import tap from 'tap';
import { checkCanGrantRole, checkMemberOf, withoutOwnershipFields } from '../dist/routes/route_helpers.js';

/** Minimal stand-in for FastifyReply, recording what was sent. */
function fakeReply() {
  return {
    statusCode: undefined as number | undefined,
    body: undefined as any,
    code(status: number) { this.statusCode = status; return this; },
    send(body: any) { this.body = body; return this; },
  };
}

// The JWT branch of checkMemberOf needs the database, so only the API key
// branch (which must never look further than the key's own organisation) is covered here.
tap.test('checkMemberOf - an API key only reaches its own organisation', async t => {
  const key = { authenticatedWith: 'api_key', organisation: 'org-a', role: 'developer', apiKey: {} } as any;
  t.ok(await checkMemberOf(key, fakeReply() as any, 'org-a'), 'own organisation');

  const reply = fakeReply();
  t.notOk(await checkMemberOf(key, reply as any, 'org-b'), 'other organisation');
  t.equal(reply.statusCode, 403);

  const missing = fakeReply();
  t.notOk(await checkMemberOf(key, missing as any, undefined), 'no organisation given fails closed');
  t.equal(missing.statusCode, 403);
});

tap.test('checkMemberOf - a request with no user and no key is refused', async t => {
  const reply = fakeReply();
  t.notOk(await checkMemberOf({ authenticatedWith: 'jwt' } as any, reply as any, 'org-a'));
  t.equal(reply.statusCode, 403);
});

tap.test('checkCanGrantRole - up to your own role only', t => {
  const developer = { role: 'developer' } as any;
  t.ok(checkCanGrantRole(developer, fakeReply() as any, 'trace'));
  t.ok(checkCanGrantRole(developer, fakeReply() as any, 'developer'));

  const reply = fakeReply();
  t.notOk(checkCanGrantRole(developer, reply as any, 'admin'), 'developer cannot mint an admin key');
  t.equal(reply.statusCode, 403);

  t.ok(checkCanGrantRole({ role: 'admin' } as any, fakeReply() as any, 'admin'), 'admin can grant admin');

  const bad = fakeReply();
  t.notOk(checkCanGrantRole({ role: 'admin' } as any, bad as any, 'superuser'), 'unknown role');
  t.equal(bad.statusCode, 400);

  const noRole = fakeReply();
  t.notOk(checkCanGrantRole({} as any, noRole as any, 'trace'), 'a caller without a role grants nothing');
  t.end();
});

tap.test('withoutOwnershipFields - drops id and organisation only', t => {
  t.same(withoutOwnershipFields({ id: 'x', organisation: 'org-b', name: 'n', tags: ['t'] }), { name: 'n', tags: ['t'] });
  t.same(withoutOwnershipFields(undefined as any), {}, 'tolerates a missing body');
  t.end();
});
