import { scrypt as deriveScrypt, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";

/**
 * Sổ Hạt — Cloudflare Worker nhận hồ sơ cộng đồng.
 *
 * Tài khoản và phiên đăng nhập lưu riêng trong D1; nội dung sổ công khai lưu ở GitHub.
 * Link cũ chỉ được dùng một lần tại /auth/claim để chuyển sổ sang tài khoản.
 *
 * Biến môi trường (Settings → Variables and Secrets):
 *   GITHUB_TOKEN     (Secret)  Fine-grained token, chỉ repo so-hat, Contents: Read and write
 *   PEPPER           (Secret)  Chuỗi ngẫu nhiên dài, dùng để băm mã sửa hồ sơ
 *   REPO             (Text)    ví dụ: ibrahimvu/so-hat
 *   BRANCH           (Text)    ví dụ: main
 *   ALLOWED_ORIGIN   (Text)    ví dụ: https://ibrahimvu.github.io
 *   TURNSTILE_SECRET (Secret, tuỳ chọn) Secret key của Cloudflare Turnstile để chống spam
 *   DB              (D1 binding) Tạo bảng từ schema.sql. Bật nodejs_compat.
 */

const LIMITS = { name: 60, bio: 600, beans: 300, newImages: 6, imageBytes: 1_300_000, body: 10_000_000 };

const VERSION = "2026-12-04-accounts";

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      ...(allowedOrigin(origin, env) && origin ? {"Access-Control-Allow-Origin": origin} : {}),
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Edit-Key",
      "Access-Control-Max-Age": "600", "Vary": "Origin", "Cache-Control": "no-store",
    };
    const reply = (obj, status = 200) => new Response(JSON.stringify(obj), {
      status, headers: {...cors, "Content-Type": "application/json; charset=utf-8"},
    });
    if (req.method === "OPTIONS") return new Response(null, {status: allowedOrigin(origin, env) ? 204 : 403, headers: cors});
    try {
      const url = new URL(req.url);
      if (req.method === "GET" && url.pathname === "/") return reply(await health(env));
      if (!env.GITHUB_TOKEN || !env.REPO || !env.PEPPER || !env.DB) throw new HttpError(503, "not_configured");
      if (!origin || !allowedOrigin(origin, env)) throw new HttpError(403, "origin");
      if (url.pathname.startsWith("/auth/")) return reply(await authRoute(req, env, url.pathname));
      const m = url.pathname.match(/^\/profiles(?:\/([a-z0-9]{10}))?\/?$/);
      if (!m) throw new HttpError(404, "not_found");
      const user = await requireSession(env, req);
      const id = m[1];
      if (req.method === "POST" && !id) {
        const body = await readBody(req);
        if (env.TURNSTILE_SECRET && !(await turnstileOk(env, body.turnstile, req))) throw new HttpError(400, "captcha");
        return reply(await createOwnedProfile(env, user, body), 201);
      }
      if (id) {
        await requireOwnership(env, user.id, id);
        const old = await readJson(env, `community/${id}/profile.json`, branch(env));
        if (!old) throw new HttpError(404, "not_found");
        if (req.method === "GET") return reply({profile: publicDoc(old)});
        if (req.method === "PUT") return reply({profile: await writeProfile(env, id, await readBody(req), old, old.kh || "", false)});
        if (req.method === "DELETE") {
          await deleteOwnedProfile(env, id, old);
          await env.DB.prepare("UPDATE ownership SET deleted_at = ? WHERE profile_id = ? AND user_id = ?").bind(Date.now(), id, user.id).run();
          return reply({deleted: true});
        }
      }
      throw new HttpError(405, "method");
    } catch (e) {
      if (e instanceof HttpError) return reply({error: e.code, github_status: e.gh}, e.status);
      console.error("so-hat-worker", e.name || "Error");
      return reply({error: "server"}, 500);
    }
  },
};

// Open the Worker's address in a browser to see this report. It never shows secret values.
async function health(env) {
  const vars = {
    DB: !!env.DB, GITHUB_TOKEN: !!env.GITHUB_TOKEN, PEPPER: !!env.PEPPER, REPO: env.REPO || null,
    BRANCH: env.BRANCH || "main (mặc định)", ALLOWED_ORIGIN: originList(env), TURNSTILE_SECRET: !!env.TURNSTILE_SECRET,
  };
  const problems = [];
  if (!env.DB) problems.push("Thiếu D1 binding DB. Xem worker/README.md.");
  if (!env.GITHUB_TOKEN) problems.push("Thiếu GITHUB_TOKEN (Secret).");
  if (!env.PEPPER) problems.push("Thiếu PEPPER (Secret).");
  if (!env.REPO) problems.push("Thiếu REPO, ví dụ ibrahimvu/so-hat.");
  else if (!/^[\w.-]+\/[\w.-]+$/.test(env.REPO)) problems.push("REPO phải có dạng tài-khoản/tên-repo, không có https:// hay dấu / ở cuối.");
  if (!originList(env).length) problems.push("Thiếu ALLOWED_ORIGIN, ví dụ https://ibrahimvu.github.io");
  let github = "chưa kiểm tra";
  if (env.GITHUB_TOKEN && env.REPO) {
    try {
      const r = await fetch(`https://api.github.com/repos/${env.REPO}`, { headers: { "Authorization": `Bearer ${env.GITHUB_TOKEN}`, "Accept": "application/vnd.github+json", "User-Agent": "so-hat-worker", "X-GitHub-Api-Version": "2022-11-28" } });
      if (r.status === 401) { github = "Token sai hoặc đã hết hạn"; problems.push("GITHUB_TOKEN không hợp lệ (401)."); }
      else if (r.status === 404) { github = "Không thấy repo"; problems.push("Token không truy cập được repo, hoặc REPO sai tên (404)."); }
      else if (!r.ok) { github = "Lỗi " + r.status; problems.push("GitHub trả lỗi " + r.status + "."); }
      else { const j = await r.json(); github = j.permissions && j.permissions.push ? "Ghi được vào repo" : "Chỉ đọc được, chưa có quyền ghi"; if (!(j.permissions && j.permissions.push)) problems.push("Token thiếu quyền Contents: Read and write."); }
    } catch (e) { github = "Không gọi được GitHub"; problems.push("Không gọi được GitHub API."); }
  }
  return { service: "so-hat-worker", version: VERSION, ok: problems.length === 0, problems, github, vars };
}

class HttpError extends Error {
  constructor(status, code, detail) { super(code); this.status = status; this.code = code; this.detail = detail; }
}

function originList(env) {
  return String(env.ALLOWED_ORIGIN || "").split(",").map(s => s.trim()).filter(Boolean).map(s => {
    try { return new URL(s).origin.toLowerCase(); } catch { return s.replace(/\/+$/, "").toLowerCase(); }
  });
}
function allowedOrigin(origin, env) {
  const list = originList(env);
  return list.length > 0 && list.includes(String(origin).toLowerCase());
}

async function readBody(req, maximum = LIMITS.body) {
  if (+req.headers.get("Content-Length") > maximum) throw new HttpError(413, "too_large");
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, "bad_json");
  const parts = []; let size = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximum) { await reader.cancel(); throw new HttpError(413, "too_large"); }
    parts.push(value);
  }
  const data = new Uint8Array(size); let offset = 0;
  for (const part of parts) { data.set(part, offset); offset += part.byteLength; }
  try {
    const body = JSON.parse(new TextDecoder().decode(data));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw new HttpError(400, "bad_json"); }
}

async function turnstileOk(env, token, req) {
  if (!token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  const ip = req.headers.get("CF-Connecting-IP"); if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  return !!j.success;
}

/* ---------------- secrets ---------------- */
function randomId(len) {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789", b = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(b, x => a[x % 36]).join("");
}
function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function hashKey(env, key) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.PEPPER), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(key));
  return Array.from(new Uint8Array(sig), x => x.toString(16).padStart(2, "0")).join("");
}
function sameHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------------- private accounts (D1) ---------------- */
const SESSION_MS = 12 * 60 * 60 * 1000;
const PASSWORD_OPTIONS = {N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024};
const usernameOf = value => typeof value === "string" ? value.trim().toLowerCase() : "";
function credentials(body) {
  const username = usernameOf(body.username);
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) throw new HttpError(400, "username_invalid");
  if (typeof body.password !== "string" || body.password.length < 10 || body.password.length > 128) throw new HttpError(400, "password_invalid");
  return {username, password: body.password};
}
async function passwordHash(env, password, salt = newKey()) {
  const input = await hashKey(env, "password:" + password);
  const key = await new Promise((resolve, reject) => deriveScrypt(input, salt, 32, PASSWORD_OPTIONS, (err, value) => err ? reject(err) : resolve(value)));
  return `scrypt$${salt}$${key.toString("hex")}`;
}
async function passwordMatches(env, password, stored) {
  const [, salt, expected] = String(stored).split("$");
  if (!salt || !/^[a-f0-9]{64}$/.test(expected || "")) return false;
  const actual = (await passwordHash(env, password, salt)).split("$")[2];
  return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}
async function rateLimit(env, scope, identity, limit, duration = 15 * 60 * 1000) {
  const now = Date.now();
  const key = await hashKey(env, `limit:${scope}:${identity}`);
  const row = await env.DB.prepare(`INSERT INTO auth_limits (key, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET
      attempts = CASE WHEN expires_at <= ? THEN 1 ELSE attempts + 1 END,
      expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
    RETURNING attempts`).bind(key, now + duration, now, now).first();
  if (row.attempts > limit) throw new HttpError(429, "rate_limited");
  await env.DB.prepare("DELETE FROM auth_limits WHERE expires_at < ?").bind(now).run();
}
async function sessionRecord(env, userId) {
  const token = newKey();
  return {token, statement: env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await hashKey(env, "session:" + token), userId, Date.now() + SESSION_MS)};
}
async function accountView(env, user) {
  const result = await env.DB.prepare("SELECT profile_id FROM ownership WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at")
    .bind(user.id).all();
  return {id: user.id, username: user.username, profileIds: result.results.map(row => row.profile_id)};
}
async function requireSession(env, req) {
  const token = req.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{32})$/)?.[1];
  if (!token) throw new HttpError(401, "login_required");
  const user = await env.DB.prepare(`SELECT u.id, u.username, u.password_hash, u.recovery_hash FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`)
    .bind(await hashKey(env, "session:" + token), Date.now()).first();
  if (!user) throw new HttpError(401, "session_expired");
  return user;
}
async function requireOwnership(env, userId, id) {
  const owner = await env.DB.prepare("SELECT user_id FROM ownership WHERE profile_id = ? AND deleted_at IS NULL").bind(id).first();
  if (!owner || owner.user_id !== userId) throw new HttpError(403, "not_owner");
}
async function unclaimedProfile(env, id, key) {
  if (!/^[a-z0-9]{10}$/.test(id || "") || !/^[A-Za-z0-9_-]{20,128}$/.test(key || "")) throw new HttpError(403, "bad_key");
  // Check the private ownership registry before even considering the old key.
  if (await env.DB.prepare("SELECT user_id FROM ownership WHERE profile_id = ?").bind(id).first()) throw new HttpError(409, "already_claimed");
  return loadOwned(env, id, key);
}
async function newAccount(env, body) {
  const {username, password} = credentials(body);
  if (await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(username).first()) throw new HttpError(409, "username_taken");
  const user = {id: newKey(), username};
  const recoveryCode = newKey();
  const statement = env.DB.prepare("INSERT INTO users (id, username, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(user.id, username, await passwordHash(env, password), await hashKey(env, "recovery:" + recoveryCode), Date.now());
  return {user, recoveryCode, statement};
}
function constraintError(error) { return /UNIQUE|constraint/i.test(String(error?.message || "")); }
async function authRoute(req, env, path) {
  if (path === "/auth/me" && req.method === "GET") return {account: await accountView(env, await requireSession(env, req))};
  if (req.method !== "POST") throw new HttpError(405, "method");
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (path === "/auth/logout") {
    await requireSession(env, req);
    const token = req.headers.get("Authorization").slice(7);
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashKey(env, "session:" + token)).run();
    return {loggedOut: true};
  }
  await rateLimit(env, "ip", ip, 60);
  const body = await readBody(req, 4096);
  if (path === "/auth/legacy") {
    await rateLimit(env, "legacy", ip, 20);
    return {profile: publicDoc(await unclaimedProfile(env, body.id, body.key))};
  }
  if (path === "/auth/register" || path === "/auth/claim") {
    await rateLimit(env, "register", ip, 12, 60 * 60 * 1000);
    if (path === "/auth/claim") await unclaimedProfile(env, body.id, body.key);
    const existing = path === "/auth/claim" && req.headers.has("Authorization");
    const fresh = existing ? null : await newAccount(env, body);
    const user = existing ? await requireSession(env, req) : fresh.user;
    const session = await sessionRecord(env, user.id);
    const statements = fresh ? [fresh.statement] : [];
    if (path === "/auth/claim") statements.push(env.DB.prepare("INSERT INTO ownership (profile_id, user_id, created_at) VALUES (?, ?, ?)").bind(body.id, user.id, Date.now()));
    statements.push(session.statement);
    try { await env.DB.batch(statements); }
    catch (e) {
      if (!constraintError(e)) throw e;
      if (path === "/auth/claim" && await env.DB.prepare("SELECT user_id FROM ownership WHERE profile_id = ?").bind(body.id).first()) throw new HttpError(409, "already_claimed");
      throw new HttpError(409, "username_taken");
    }
    return {token: session.token, account: await accountView(env, user), ...(fresh ? {recoveryCode: fresh.recoveryCode} : {})};
  }
  if (path === "/auth/login") {
    const username = usernameOf(body.username);
    await rateLimit(env, "login", username, 10);
    if (typeof body.password !== "string" || body.password.length > 128) throw new HttpError(401, "credentials_invalid");
    const user = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
    // Run the same expensive derivation for unknown usernames.
    const ok = user ? await passwordMatches(env, body.password, user.password_hash) : (await passwordHash(env, body.password), false);
    if (!ok) throw new HttpError(401, "credentials_invalid");
    const session = await sessionRecord(env, user.id); await session.statement.run();
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(Date.now()).run();
    return {token: session.token, account: await accountView(env, user)};
  }
  if (path === "/auth/recover") {
    const {username, password} = credentials(body);
    await rateLimit(env, "recover", username, 5, 60 * 60 * 1000);
    const user = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
    if (typeof body.recoveryCode !== "string" || body.recoveryCode.length > 128 || !user ||
      !sameHex(user.recovery_hash, await hashKey(env, "recovery:" + body.recoveryCode.trim()))) throw new HttpError(403, "recovery_invalid");
    const recoveryCode = newKey(), recoveryHash = await hashKey(env, "recovery:" + recoveryCode);
    const newHash = await passwordHash(env, password);
    const session = await sessionRecord(env, user.id);
    // Conditional statements keep code consumption, session creation and revocation in one transaction.
    const tokenHash = await hashKey(env, "session:" + session.token);
    await env.DB.batch([
        env.DB.prepare("UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ? AND recovery_hash = ?").bind(newHash, recoveryHash, user.id, user.recovery_hash),
        env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) SELECT ?, ?, ? WHERE changes() = 1").bind(tokenHash, user.id, Date.now() + SESSION_MS),
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ? AND EXISTS (SELECT 1 FROM users WHERE id = ? AND recovery_hash = ?)")
          .bind(user.id, tokenHash, user.id, recoveryHash),
    ]);
    // If another request consumed the code, this session was never inserted.
    if (!(await env.DB.prepare("SELECT token_hash FROM sessions WHERE token_hash = ?").bind(tokenHash).first())) throw new HttpError(403, "recovery_invalid");
    return {token: session.token, account: await accountView(env, user), recoveryCode};
  }
  throw new HttpError(404, "not_found");
}
async function createOwnedProfile(env, user, input) {
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(input.requestId || "")) throw new HttpError(400, "request_id_required");
  // Validate before reserving a private ownership slot. Retrying the same request ID never creates another book.
  cleanProfile("validation", input, null);
  const creationKey = user.id + ":" + input.requestId;
  let reservation = await env.DB.prepare("SELECT profile_id, deleted_at FROM ownership WHERE creation_key = ?").bind(creationKey).first();
  if (reservation?.deleted_at) throw new HttpError(409, "already_deleted");
  if (!reservation) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = randomId(10);
      if (await readJson(env, `community/${id}/profile.json`, branch(env))) continue;
      try {
        await env.DB.prepare("INSERT INTO ownership (profile_id, user_id, created_at, creation_key) VALUES (?, ?, ?, ?)").bind(id, user.id, Date.now(), creationKey).run();
        reservation = {profile_id: id}; break;
      } catch (e) {
        if (!constraintError(e)) throw e;
        reservation = await env.DB.prepare("SELECT profile_id FROM ownership WHERE creation_key = ?").bind(creationKey).first();
        if (reservation) break;
      }
    }
  }
  if (!reservation) throw new HttpError(409, "conflict");
  const id = reservation.profile_id;
  const old = await readJson(env, `community/${id}/profile.json`, branch(env));
  const profile = old ? publicDoc(old) : await writeProfile(env, id, input, null, "", true);
  return {id, profile};
}

/* ---------------- validation ---------------- */
const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
function tags(v, max, len) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(x => str(x, len)).filter(Boolean))].slice(0, max);
}
function cleanUrl(v) {
  const s = str(v, 500); if (!s) return "";
  try { const u = new URL(s); return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") ? u.href.slice(0, 500) : ""; } catch { return ""; }
}
const imgPathRe = id => new RegExp(`^community/${id}/img/[a-z0-9-]+\\.jpg$`);

function cleanProfile(id, input, old) {
  const p = input?.profile && typeof input.profile === "object" ? input.profile : {};
  const name = str(p.name, LIMITS.name);
  if (!name) throw new HttpError(400, "name_required");
  const oldPaths = new Set();
  if (old) { if (old.avatar) oldPaths.add(old.avatar); (old.beans || []).forEach(b => b.photo && oldPaths.add(b.photo)); }
  const okPath = v => v === "" || oldPaths.has(v) || imgPathRe(id).test(v);
  const avatar = p.avatar === "new:avatar" ? "new:avatar" : okPath(p.avatar || "") ? (p.avatar || "") : "";

  const inBeans = Array.isArray(input.beans) ? input.beans.slice(0, LIMITS.beans) : [];
  const seen = new Set();
  const beans = [];
  for (const b of inBeans) {
    if (!b || typeof b !== "object") continue;
    const bid = String(b.id || "");
    if (!/^[a-z0-9]{6,24}$/.test(bid) || seen.has(bid)) continue;
    seen.add(bid);
    const bname = str(b.name, 120); if (!bname) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : new Date().toISOString().slice(0, 10);
    const roast = Math.min(5, Math.max(1, Math.round(+b.roast) || 3));
    const price = Math.min(1e9, Math.max(0, Math.round(+b.price) || 0));
    const photo = b.photo === "new:" + bid ? b.photo : okPath(b.photo || "") ? (b.photo || "") : "";
    beans.push({
      id: bid, ts: Math.max(0, Math.round(+b.ts) || Date.now()), date, name: bname,
      process: str(b.process, 80), origin: str(b.origin, 100), roast, roastText: str(b.roastText, 40),
      price, unit: str(b.unit, 12) || "250g", photo, buyUrl: cleanUrl(b.buyUrl), infoUrl: cleanUrl(b.infoUrl), soldOut: b.soldOut === true,
      brew: tags(b.brew, 10, 24), flavors: tags(b.flavors, 15, 30),
    });
  }
  return { name, bio: str(p.bio, LIMITS.bio), avatar, beans };
}

function decodeImages(input, wanted) {
  const imgs = input?.images && typeof input.images === "object" ? input.images : {};
  if (wanted.length > LIMITS.newImages) throw new HttpError(400, "too_many_images");
  const out = new Map();
  for (const key of wanted) {
    const v = imgs[key];
    const m = typeof v === "string" && v.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!m) throw new HttpError(400, "bad_image");
    const b64 = m[1];
    if (b64.length * 3 / 4 > LIMITS.imageBytes) throw new HttpError(413, "image_too_large");
    const head = atob(b64.slice(0, 8));
    if (head.charCodeAt(0) !== 0xff || head.charCodeAt(1) !== 0xd8) throw new HttpError(400, "bad_image");
    out.set(key, b64);
  }
  return out;
}

/* ---------------- GitHub ---------------- */
async function gh(env, path, opts = {}) {
  const r = await fetch(`https://api.github.com/repos/${env.REPO}${path}`, {
    ...opts,
    headers: {
      "Accept": opts.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "so-hat-worker",
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (r.status === 404 && opts.allow404) return null;
  if (!r.ok) { const e = new HttpError(r.status === 422 ? 409 : 502, r.status === 422 ? "conflict" : "github"); e.gh = r.status; throw e; }
  return opts.raw ? r.text() : r.json();
}
const branch = env => env.BRANCH || "main";
async function readJson(env, path, ref) {
  const t = await gh(env, `/contents/${path}?ref=${ref}`, { raw: true, allow404: true });
  if (t == null) return null;
  try { return JSON.parse(t); } catch { return null; }
}

/**
 * Commit atomically. build(headSha) returns {files:[{path, content?|b64?|delete:true}], message}.
 * Retries when someone else committed in between.
 */
async function commit(env, build) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const ref = await gh(env, `/git/ref/heads/${branch(env)}`);
    const head = ref.object.sha;
    const base = await gh(env, `/git/commits/${head}`);
    const { files, message, result } = await build(head, base.tree.sha);
    const tree = [];
    for (const f of files) {
      if (f.delete) tree.push({ path: f.path, mode: "100644", type: "blob", sha: null });
      else if (f.b64 != null) {
        const blob = await gh(env, "/git/blobs", { method: "POST", body: JSON.stringify({ content: f.b64, encoding: "base64" }) });
        tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
      } else tree.push({ path: f.path, mode: "100644", type: "blob", content: f.content });
    }
    const t = await gh(env, "/git/trees", { method: "POST", body: JSON.stringify({ base_tree: base.tree.sha, tree }) });
    const c = await gh(env, "/git/commits", { method: "POST", body: JSON.stringify({ message, tree: t.sha, parents: [head] }) });
    try {
      await gh(env, `/git/refs/heads/${branch(env)}`, { method: "PATCH", body: JSON.stringify({ sha: c.sha }) });
      return result;
    } catch (e) {
      if (e.code === "conflict" && attempt < 3) { await new Promise(r => setTimeout(r, 600 * (attempt + 1) + Math.random() * 400)); continue; }
      throw e;
    }
  }
  throw new HttpError(409, "conflict");
}

async function treePaths(env, treeSha, prefix) {
  const t = await gh(env, `/git/trees/${treeSha}?recursive=1`);
  return new Set((t.tree || []).filter(x => x.type === "blob" && (!prefix || x.path.startsWith(prefix))).map(x => x.path));
}
function upsertIndex(index, entry) {
  const list = Array.isArray(index && index.profiles) ? index.profiles.filter(p => p && p.id !== entry.id) : [];
  list.push(entry);
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return { profiles: list };
}
// Per-profile counts of every typed value, so the page can promote popular custom values to ready-made choices.
function summarize(beans) {
  const out = {};
  const add = (f, v) => { v = String(v || "").trim(); if (!v) return; (out[f] ||= {})[v] = (out[f][v] || 0) + 1; };
  for (const b of beans) { add("process", b.process); add("roastText", b.roastText); add("unit", b.unit); add("origin", b.origin); (b.brew || []).forEach(v => add("brew", v)); (b.flavors || []).forEach(v => add("flavors", v)); }
  return out;
}
const indexEntry = doc => ({ id: doc.id, name: doc.name, avatar: doc.avatar, count: doc.beans.length, createdAt: doc.createdAt, updatedAt: doc.updatedAt, tags: summarize(doc.beans) });
const publicDoc = doc => { const { kh, ...rest } = doc; return rest; };

/* ---------------- handlers ---------------- */
async function writeProfile(env, id, input, old, keyHash, isNew) {
  const clean = cleanProfile(id, input, old);
  const wanted = [];
  if (clean.avatar === "new:avatar") wanted.push("avatar");
  clean.beans.forEach(b => { if (b.photo === "new:" + b.id) wanted.push(b.id); });
  const imgs = decodeImages(input, wanted);

  const files = [];
  const stamp = Date.now().toString(36);
  if (clean.avatar === "new:avatar") { clean.avatar = `community/${id}/img/avatar-${stamp}.jpg`; files.push({ path: clean.avatar, b64: imgs.get("avatar") }); }
  for (const b of clean.beans) if (b.photo === "new:" + b.id) { b.photo = `community/${id}/img/${b.id}-${stamp}.jpg`; files.push({ path: b.photo, b64: imgs.get(b.id) }); }

  const now = Date.now();
  const doc = { id, ...clean, createdAt: old ? old.createdAt : now, updatedAt: now, kh: keyHash };
  const used = new Set([doc.avatar, ...doc.beans.map(b => b.photo)].filter(Boolean));
  const stale = old ? [old.avatar, ...(old.beans || []).map(b => b.photo)].filter(p => p && !used.has(p) && imgPathRe(id).test(p)) : [];

  return commit(env, async (head, treeSha) => {
    const index = (await readJson(env, "community/index.json", head)) || { profiles: [] };
    const have = stale.length ? await treePaths(env, treeSha, `community/${id}/`) : new Set();
    return {
      message: `${isNew ? "Hồ sơ mới" : "Cập nhật hồ sơ"}: ${doc.name}`,
      files: [
        ...files,
        ...stale.filter(p => have.has(p)).map(p => ({ path: p, delete: true })),
        { path: `community/${id}/profile.json`, content: JSON.stringify(doc, null, 1) + "\n" },
        { path: "community/index.json", content: JSON.stringify(upsertIndex(index, indexEntry(doc)), null, 1) + "\n" },
      ],
      result: publicDoc(doc),
    };
  });
}

async function loadOwned(env, id, key) {
  if (!key) throw new HttpError(401, "no_key");
  const old = await readJson(env, `community/${id}/profile.json`, branch(env));
  if (!old) throw new HttpError(404, "not_found");
  if (!sameHex(old.kh, await hashKey(env, key))) throw new HttpError(403, "bad_key");
  return old;
}

async function deleteOwnedProfile(env, id, old) {
  await commit(env, async (head, treeSha) => {
    const index = (await readJson(env, "community/index.json", head)) || { profiles: [] };
    const profiles = (index.profiles || []).filter(p => p && p.id !== id);
    const have = await treePaths(env, treeSha, `community/${id}/`);
    return {
      message: `Xoá hồ sơ: ${old.name}`,
      files: [
        ...[...have].map(p => ({ path: p, delete: true })),
        { path: "community/index.json", content: JSON.stringify({ profiles }, null, 1) + "\n" },
      ],
    };
  });
  return { deleted: true };
}
