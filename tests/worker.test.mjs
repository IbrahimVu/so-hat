import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture, key, password} from './helpers.mjs';

test('legacy edit headers can no longer mutate books or create anonymous profiles', async () => {
  const f = fixture();
  const result = await f.call('/profiles/abcdefgh12', {profile: {name: 'Changed'}}, null, 'PUT', {'X-Edit-Key': key});
  assert.equal(result.status, 401);
  assert.equal((await f.call('/profiles', {profile: {name: 'Anonymous'}})).status, 401);
  assert.equal(f.writes, 0);
});

test('claim verifies the existing HMAC, preserves every byte of public data and seals the legacy key', async () => {
  const f = fixture();
  const before = f.files.get('community/abcdefgh12/profile.json');
  assert.equal((await f.call('/auth/claim', {id: f.doc.id, key: 'wrong-key-fixture-123456789', username: 'alice', password})).status, 403);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  const result = await f.call('/auth/claim', {id: f.doc.id, key, username: 'Alice', password});
  assert.equal(result.status, 200);
  assert.equal(result.body.account.username, 'alice');
  assert.deepEqual(result.body.account.profileIds, [f.doc.id]);
  assert.equal(f.files.get('community/abcdefgh12/profile.json'), before);
  assert.equal(f.writes, 0);
  assert.equal((await f.call('/auth/legacy', {id: f.doc.id, key})).body.error, 'already_claimed');
  assert.equal((await f.call('/auth/claim', {id: f.doc.id, key, username: 'thief', password})).status, 409);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  const user = f.sql.prepare('SELECT * FROM users').get();
  assert.match(user.password_hash, /^scrypt\$/);
  assert.ok(!JSON.stringify(user).includes(password));
  const own = await f.call('/profiles/' + f.doc.id, null, result.body.token);
  assert.equal(own.status, 200); assert.ok(!('kh' in own.body.profile));
  assert.equal(result.headers.get('cache-control'), 'no-store');
});

test('concurrent claims have one winner and leave no orphan account', async () => {
  const f = fixture();
  const results = await Promise.all(['alice', 'bob'].map(username => f.call('/auth/claim', {id: f.doc.id, key, username, password})));
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM ownership').get().n, 1);
});

test('sign-in enforces ownership, expiry, sign-out and allowed origins', async () => {
  const f = fixture();
  const alice = await f.call('/auth/claim', {id: f.doc.id, key, username: 'alice', password});
  const bob = await f.call('/auth/register', {username: 'bob', password});
  assert.equal((await f.call('/profiles/' + f.doc.id, null, bob.body.token)).status, 403);
  assert.equal((await f.call('/auth/login', {username: 'alice', password: 'not right'})).status, 401);
  assert.equal((await f.call('/auth/me', null, alice.body.token, 'GET', {Origin: 'https://evil.test'})).status, 403);
  const login = await f.call('/auth/login', {username: 'ALICE', password});
  assert.equal(login.status, 200);
  await f.call('/auth/logout', {}, login.body.token);
  assert.equal((await f.call('/auth/me', null, login.body.token)).status, 401);
  f.sql.exec('UPDATE sessions SET expires_at = 0');
  assert.equal((await f.call('/auth/me', null, alice.body.token)).status, 401);
});

test('recovery rotates its code, replaces the password and revokes old sessions', async () => {
  const f = fixture();
  const registered = await f.call('/auth/register', {username: 'alice', password});
  const {token, recoveryCode} = registered.body;
  assert.equal((await f.call('/auth/recover', {username: 'alice', password, recoveryCode: 'invalid'})).status, 403);
  const recovered = await f.call('/auth/recover', {username: 'alice', password: 'New coffee password!', recoveryCode});
  assert.equal(recovered.status, 200);
  assert.notEqual(recovered.body.recoveryCode, recoveryCode);
  assert.equal((await f.call('/auth/me', null, token)).status, 401);
  assert.equal((await f.call('/auth/me', null, recovered.body.token)).status, 200);
  assert.equal((await f.call('/auth/recover', {username: 'alice', password, recoveryCode})).status, 403);
  assert.equal((await f.call('/auth/login', {username: 'alice', password})).status, 401);
  assert.equal((await f.call('/auth/login', {username: 'alice', password: 'New coffee password!'})).status, 200);
});

test('concurrent recovery consumes a code once without revoking the winning session', async () => {
  const f = fixture();
  const registered = await f.call('/auth/register', {username: 'alice', password});
  const results = await Promise.all(['New password one!', 'New password two!'].map(password =>
    f.call('/auth/recover', {username: 'alice', password, recoveryCode: registered.body.recoveryCode})));
  assert.deepEqual(results.map(x => x.status).sort(), [200, 403]);
  const winner = results.find(r => r.status === 200);
  assert.equal((await f.call('/auth/me', null, winner.body.token)).status, 200);
});

test('one account can claim another old book without creating duplicate credentials', async () => {
  const f = fixture();
  const account = await f.call('/auth/register', {username: 'alice', password});
  const claimed = await f.call('/auth/claim', {id: f.doc.id, key}, account.body.token);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.body.account.id, account.body.account.id);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM users').get().n, 1);
});

test('new books are authenticated and creation retries return the same book', async () => {
  const f = fixture();
  const registered = await f.call('/auth/register', {username: 'alice', password});
  const input = {requestId: 'one-creation-request-id', profile: {name: 'Sổ mới'}, beans: []};
  const created = await f.call('/profiles', input, registered.body.token);
  assert.equal(created.status, 201);
  const again = await f.call('/profiles', input, registered.body.token);
  assert.equal(again.body.id, created.body.id);
  const doc = JSON.parse(f.files.get('community/' + created.body.id + '/profile.json'));
  assert.equal(doc.kh, ''); assert.equal(doc.name, 'Sổ mới');
  const removed = await f.call('/profiles/' + created.body.id, null, registered.body.token, 'DELETE');
  assert.equal(removed.status, 200);
  assert.equal((await f.call('/auth/me', null, registered.body.token)).body.account.profileIds.length, 0);
  assert.equal((await f.call('/profiles', input, registered.body.token)).status, 409);
});

test('wrong sign-ins are rate limited before unbounded password work', async () => {
  const f = fixture();
  for (let i = 0; i < 10; i++) assert.equal((await f.call('/auth/login', {username: 'unknown', password})).status, 401);
  assert.equal((await f.call('/auth/login', {username: 'unknown', password})).status, 429);
  assert.equal((await f.call('/auth/register', {username: 'ab', password})).status, 400);
  assert.equal((await f.call('/auth/register', {username: 'alice', password: 'short'})).status, 400);
});
