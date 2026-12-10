import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import worker from '../worker/worker.mjs';

export const origin = 'https://ibrahimvu.github.io';
export const key = 'legacy-edit-key-fixture-123456789';
export const password = 'Coffee journal 2026!';

export function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  class Statement {
    constructor(query, args = []) {this.query = query; this.args = args;}
    bind(...args) {return new Statement(this.query, args);}
    first() {return sql.prepare(this.query).get(...this.args) ?? null;}
    all() {return {results: sql.prepare(this.query).all(...this.args)};}
    run() {return {meta: sql.prepare(this.query).run(...this.args)};}
  }
  const DB = {
    prepare: query => new Statement(query),
    async batch(statements) {
      sql.exec('BEGIN');
      try {const result = statements.map(s => s.run()); sql.exec('COMMIT'); return result;}
      catch (e) {sql.exec('ROLLBACK'); throw e;}
    },
  };
  const env = {DB, GITHUB_TOKEN: 'test-only', PEPPER: 'test-only-pepper', REPO: 'test/journal', BRANCH: 'main', ALLOWED_ORIGIN: origin};
  const doc = {id: 'abcdefgh12', name: 'Sổ cũ', bio: 'Gu cà phê', avatar: 'community/abcdefgh12/img/avatar-old.jpg',
    beans: [{id: 'bean123456', name: 'Cà phê Cầu Đất', photo: 'community/abcdefgh12/img/bean-old.jpg', price: 200000, unit: '250g', roast: 3, brew: ['Phin'], flavors: ['Socola']}],
    createdAt: 123456, updatedAt: 654321, kh: createHmac('sha256', env.PEPPER).update(key).digest('hex')};
  let files = new Map([['community/abcdefgh12/profile.json', JSON.stringify(doc)], ['community/index.json', JSON.stringify({profiles: [{id: doc.id, name: doc.name}]})]]);
  let head = 'head0', sequence = 0, writes = 0;
  const trees = new Map(), commits = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'api.github.com', 'Tests must never call live services');
    const path = url.pathname.replace('/repos/test/journal', '');
    const body = options.body ? JSON.parse(options.body) : null;
    const reply = (value, status = 200) => new Response(typeof value === 'string' ? value : JSON.stringify(value), {status});
    if (!options.method || options.method === 'GET') {
      if (path.startsWith('/contents/')) return files.has(path.slice(10)) ? reply(files.get(path.slice(10))) : reply({}, 404);
      if (path === '/git/ref/heads/main') return reply({object: {sha: head}});
      if (path.startsWith('/git/commits/')) return reply({tree: {sha: 'base-tree'}});
      if (path.startsWith('/git/trees/')) return reply({tree: [...files.keys()].map(path => ({path, type: 'blob'}))});
    }
    writes++;
    if (path === '/git/trees') {const sha = 'tree' + ++sequence; trees.set(sha, body.tree); return reply({sha});}
    if (path === '/git/commits') {const sha = 'commit' + ++sequence; commits.set(sha, body.tree); return reply({sha});}
    if (path === '/git/refs/heads/main') {
      const next = new Map(files);
      for (const item of trees.get(commits.get(body.sha))) {
        if (item.sha === null) next.delete(item.path); else if (item.content != null) next.set(item.path, item.content);
      }
      files = next; head = body.sha; return reply({object: {sha: head}});
    }
    throw new Error('Unmocked GitHub request ' + path);
  };
  async function call(path, body, token, method = body == null ? 'GET' : 'POST', extraHeaders = {}) {
    const request = new Request('https://worker.test' + path, {method,
      headers: {Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': 'test-ip', ...(token ? {Authorization: 'Bearer ' + token} : {}), ...extraHeaders},
      ...(body == null ? {} : {body: JSON.stringify(body)})});
    const response = await worker.fetch(request, env);
    return {status: response.status, body: await response.json(), headers: response.headers};
  }
  return {call, env, sql, doc, get files() {return files;}, get writes() {return writes;}};
}

