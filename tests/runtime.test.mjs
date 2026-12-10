import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {Miniflare, createFetchMock} from 'miniflare';

test('the actual Workers runtime supports scrypt, D1 claims, single-use recovery and session revocation', {timeout:30000}, async t => {
  const mock = createFetchMock();mock.disableNetConnect();
  const origin='https://ibrahimvu.github.io', pepper='runtime-only-pepper', key='runtime-legacy-key-1234567890';
  const doc={id:'abcdefgh12',name:'Runtime journal',beans:[],createdAt:1,updatedAt:1,kh:createHmac('sha256',pepper).update(key).digest('hex')};
  mock.get('https://api.github.com').intercept({path:'/repos/test/journal/contents/community/abcdefgh12/profile.json?ref=main'}).reply(200,JSON.stringify(doc)).persist();
  const mf=new Miniflare({scriptPath:new URL('../worker/worker.mjs',import.meta.url).pathname,modules:true,
    compatibilityDate:'2026-07-01',compatibilityFlags:['nodejs_compat'],fetchMock:mock,d1Databases:['DB'],
    bindings:{GITHUB_TOKEN:'test-only',PEPPER:pepper,REPO:'test/journal',BRANCH:'main',ALLOWED_ORIGIN:origin}});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  for (const sql of readFileSync(new URL('../worker/schema.sql',import.meta.url),'utf8').split(';').filter(sql=>sql.trim())) await db.prepare(sql).run();
  async function call(path,body,token) {
    const response=await mf.dispatchFetch('http://worker.test'+path,{method:body==null?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body==null?{}:{body:JSON.stringify(body)})});
    return {status:response.status,body:await response.json()};
  }
  const registered=await call('/auth/claim',{id:doc.id,key,username:'runtime.owner',password:'Runtime coffee password!'});
  assert.equal(registered.status,200);
  assert.deepEqual(registered.body.account.profileIds,[doc.id]);
  const login=await call('/auth/login',{username:'runtime.owner',password:'Runtime coffee password!'});
  assert.equal(login.status,200);
  assert.equal((await call('/auth/legacy',{id:doc.id,key})).status,409);
  const recovered=await call('/auth/recover',{username:'runtime.owner',password:'New runtime password!',recoveryCode:registered.body.recoveryCode});
  assert.equal(recovered.status,200);
  assert.equal((await call('/auth/me',null,login.body.token)).status,401);
  assert.equal((await call('/auth/me',null,recovered.body.token)).status,200);
  assert.equal((await call('/auth/recover',{username:'runtime.owner',password:'Another password!',recoveryCode:registered.body.recoveryCode})).status,403);
  await call('/auth/logout',{},recovered.body.token);
  assert.equal((await call('/auth/me',null,recovered.body.token)).status,401);
});
