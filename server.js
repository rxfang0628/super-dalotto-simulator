const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'game.json');
const PASSWORD = 'cjdlt666';
const COOKIE = 'dalotto_session';
const SESSION_AGE = 30 * 86400000;
const PRIZES = [0, 50000000, 1000000, 3000, 200, 10, 5];
const NAMES = ['\u672a\u4e2d\u5956', '\u4e00\u7b49\u5956', '\u4e8c\u7b49\u5956', '\u4e09\u7b49\u5956', '\u56db\u7b49\u5956', '\u4e94\u7b49\u5956', '\u516d\u7b49\u5956'];
const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/styles.css': ['styles.css', 'text/css; charset=utf-8'], '/script.js': ['script.js', 'text/javascript; charset=utf-8'] };
let pool;
let data;
let queue = Promise.resolve();
function fresh() { return { version: 2, jackpot: 50000000, totalBets: 0, totalWins: 0, round: 1, players: {}, sessions: {} }; }
function fail(message, status = 400) { const error = new Error(message); error.status = status; throw error; }
function addHistory(player, entry) { player.history.unshift({ id: crypto.randomUUID(), at: Date.now(), ...entry }); player.history.length = Math.min(player.history.length, 100); }
function findAccount(account) { return Object.values(data.players).find(p => p.account === account); }
function accountName(value) { return String(value || '').trim().toUpperCase(); }
function createPlayer() {
  let account;
  do { account = 'DL' + crypto.randomInt(10000000, 100000000); } while (findAccount(account));
  const salt = crypto.randomBytes(16).toString('hex');
  const player = { id: crypto.randomUUID(), account, salt, passwordHash: crypto.scryptSync(PASSWORD, salt, 32).toString('hex'), balance: 1000, pending: [], lastDraw: null, lastResults: [], history: [], playMs: 0, lastPresenceAt: 0 };
  data.players[player.id] = player;
  return player;
}
function sessionToken(req) { const match = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '=')); return match ? match.slice(COOKIE.length + 1) : ''; }
function tokenHash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function currentPlayer(req, optional = false) {
  const session = data.sessions[tokenHash(sessionToken(req))];
  const player = session && session.expires > Date.now() && data.players[session.playerId];
  if (!player && !optional) fail('\u8bf7\u91cd\u65b0\u767b\u5f55\u8d26\u53f7', 401);
  return player || null;
}
function issueSession(req, res, player) {
  const now = Date.now();
  for (const [key, value] of Object.entries(data.sessions)) if (value.expires <= now) delete data.sessions[key];
  const token = crypto.randomBytes(32).toString('hex');
  data.sessions[tokenHash(token)] = { playerId: player.id, expires: now + SESSION_AGE };
  const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;
  res.setHeader('Set-Cookie', COOKIE + '=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000' + (secure ? '; Secure' : ''));
}
function destroyCurrentSession(req, keep) {
  const token = sessionToken(req);
  const hash = tokenHash(token);
  const session = data.sessions[hash];
  if (!session) return;
  const player = data.players[session.playerId];
  delete data.sessions[hash];
  if (!keep && player) delete data.players[player.id];
}
function view(player) {
  return { playerId: player.id, account: player.account, defaultPassword: PASSWORD, playerBalance: player.balance, jackpot: data.jackpot, totalBets: data.totalBets, totalWins: data.totalWins, round: data.round, pending: player.pending, lastDraw: player.lastDraw, lastResults: player.lastResults, history: player.history, playMs: player.playMs, storage: pool ? 'postgres' : 'file', durable: Boolean(pool || process.env.DATA_DIR) };
}
function present(player) {
  const now = Date.now();
  // Each account earns once across tabs. Long gaps and offline time do not earn income.
  if (player.lastPresenceAt && now - player.lastPresenceAt <= 15000) player.playMs += Math.max(0, now - player.lastPresenceAt);
  player.lastPresenceAt = now;
  const cycles = Math.floor(player.playMs / 900000);
  if (cycles) { player.playMs %= 900000; player.balance += cycles * 50; addHistory(player, { kind: 'income', title: '\u5728\u7ebf\u5956\u52b1\u5230\u8d26', amount: cycles * 50, detail: '\u6bcf\u5728\u7ebf 15 \u5206\u949f\u83b7\u5f97 \u00a550\u3002' }); }
}
function pick(max, count) { const numbers = new Set(); while (numbers.size < count) numbers.add(crypto.randomInt(1, max + 1)); return [...numbers].sort((a, b) => a - b); }
function level(f, b) {
  if (f === 5 && b === 2) return 1;
  if (f === 5 && b === 1) return 2;
  if (f === 5 || (f === 4 && b === 2)) return 3;
  if ((f === 4 && b === 1) || (f === 3 && b === 2)) return 4;
  if ((f === 4 && b === 0) || (f === 3 && b === 1) || (f === 2 && b === 2)) return 5;
  if (f === 3 || (f === 2 && b === 1) || b === 2) return 6;
  return 0;
}
function validateTicket(ticket) {
  function numbers(values, count, max) { return Array.isArray(values) && values.length === count && new Set(values).size === count && values.every(n => Number.isInteger(n) && n >= 1 && n <= max); }
  if (!ticket || !numbers(ticket.front, 5, 35) || !numbers(ticket.back, 2, 12) || ![1, 2, 5, 10].includes(ticket.mult) || ![0, 1, 2, 5, 10].includes(ticket.add)) fail('\u6295\u6ce8\u53f7\u7801\u3001\u500d\u7387\u6216\u52a0\u6ce8\u91d1\u989d\u65e0\u6548');
  return { front: [...ticket.front].sort((a, b) => a - b), back: [...ticket.back].sort((a, b) => a - b), mult: ticket.mult, add: ticket.add };
}
function settle() {
  const draw = { round: data.round, front: pick(35, 5), back: pick(12, 2), at: Date.now() };
  const entrants = Object.values(data.players).filter(p => p.pending.length);
  const winningTickets = [];
  let expected = 0;
  for (const player of entrants) {
    player.lastDraw = draw;
    player.lastResults = player.pending.map(ticket => {
      const hitsFront = ticket.front.filter(n => draw.front.includes(n)).length;
      const hitsBack = ticket.back.filter(n => draw.back.includes(n)).length;
      const prizeLevel = level(hitsFront, hitsBack);
      const expectedPrize = Math.round(PRIZES[prizeLevel] * ticket.mult * (1 + ticket.add / 10));
      const result = { ...ticket, hitsFront, hitsBack, prizeLevel, prizeName: NAMES[prizeLevel], expectedPrize, prize: expectedPrize };
      expected += expectedPrize;
      if (expectedPrize) winningTickets.push(result);
      return result;
    });
  }
  // Conserve the shared pool if a round's nominal prizes exceed its balance.
  if (expected > data.jackpot) {
    let paid = 0;
    for (const ticket of winningTickets) { ticket.prize = Math.floor(ticket.expectedPrize * data.jackpot / expected); paid += ticket.prize; }
    let remainder = data.jackpot - paid;
    for (const ticket of winningTickets) { if (!remainder) break; ticket.prize++; remainder--; }
  }
  let payout = 0;
  for (const player of entrants) {
    const amount = player.lastResults.reduce((sum, t) => sum + t.prize, 0);
    player.balance += amount;
    payout += amount;
    player.pending = [];
    addHistory(player, { kind: amount > 0 ? 'win' : 'loss', title: '\u7b2c ' + draw.round + ' \u671f\u5f00\u5956', amount, draw, results: player.lastResults });
  }
  data.jackpot -= payout;
  data.totalWins += payout;
  data.round++;
  return draw;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size > 65536) { const error = new Error('\u8bf7\u6c42\u8fc7\u5927'); error.status = 413; reject(error); } else chunks.push(chunk); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (_) { const error = new Error('\u8bf7\u6c42\u683c\u5f0f\u9519\u8bef'); error.status = 400; reject(error); } });
    req.on('error', reject);
  });
}
async function initStorage() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query('CREATE TABLE IF NOT EXISTS dalotto_state (id INTEGER PRIMARY KEY CHECK (id = 1), payload JSONB NOT NULL)');
    await pool.query('INSERT INTO dalotto_state (id, payload) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [JSON.stringify(fresh())]);
  } else {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    data = fs.existsSync(DATA_FILE) ? JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) : fresh();
    if (process.env.RENDER && !process.env.DATA_DIR) console.warn('Render temporary filesystem: configure DATABASE_URL or a persistent disk with DATA_DIR to retain data across restarts.');
  }
}
async function transaction(action) {
  let client;
  let previous;
  try {
    if (pool) { client = await pool.connect(); await client.query('BEGIN'); const result = await client.query('SELECT payload FROM dalotto_state WHERE id = 1 FOR UPDATE'); data = result.rows[0].payload; }
    previous = JSON.stringify(data);
    const result = await action();
    const serialized = JSON.stringify(data);
    if (serialized !== previous) {
      if (client) await client.query('UPDATE dalotto_state SET payload = $1 WHERE id = 1', [serialized]);
      else { fs.writeFileSync(DATA_FILE + '.tmp', serialized, { mode: 0o600 }); fs.renameSync(DATA_FILE + '.tmp', DATA_FILE); }
    }
    if (client) await client.query('COMMIT');
    return result;
  } catch (error) {
    if (previous) data = JSON.parse(previous);
    if (client) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { if (client) client.release(); }
}
async function api(req, res, url, input) {
  const route = req.method + ' ' + url.pathname;
  if (route === 'POST /api/session') {
    // Every fresh page visit starts a fresh anonymous account. Returning to a
    // retained account is an explicit action through /api/login.
    destroyCurrentSession(req, false);
    const player = createPlayer();
    issueSession(req, res, player);
    return view(player);
  }
  if (route === 'POST /api/login') {
    const previous = currentPlayer(req, true);
    const player = login(input);
    if (previous && previous.id !== player.id) destroyCurrentSession(req, Boolean(input.keepCurrent));
    issueSession(req, res, player);
    return view(player);
  }
  if (route === 'POST /api/session/end') {
    destroyCurrentSession(req, Boolean(input.keep));
    return { ok: true };
  }
  const player = currentPlayer(req);
  if (route === 'GET /api/state') return view(player);
  if (route === 'POST /api/presence') { present(player); return view(player); }
  if (route === 'POST /api/account/rename') {
    const account = accountName(input.newAccount);
    if (!/^[A-Z0-9_-]{4,20}$/.test(account)) fail('\u8d26\u53f7\u9700\u4e3a 4\u201320 \u4f4d\u5b57\u6bcd\u3001\u6570\u5b57\u3001\u4e0b\u5212\u7ebf\u6216\u77ed\u6a2a\u7ebf');
    const existing = findAccount(account);
    if (existing && existing.id !== player.id) fail('\u8be5\u8d26\u53f7\u5df2\u88ab\u5360\u7528\uff0c\u8bf7\u6362\u4e00\u4e2a', 409);
    player.account = account;
    return view(player);
  }
  if (route === 'POST /api/bet') {
    if (!Array.isArray(input.tickets) || input.tickets.length < 1 || input.tickets.length > 100) fail('\u6bcf\u6b21\u53ef\u6295\u6ce8 1\u2013100 \u6ce8');
    if (player.pending.length + input.tickets.length > 1000) fail('\u672c\u671f\u5f85\u5f00\u5956\u6295\u6ce8\u6700\u591a 1000 \u6ce8');
    const tickets = input.tickets.map(validateTicket);
    const cost = tickets.reduce((sum, t) => sum + 2 * t.mult + t.add, 0);
    if (player.balance < cost) fail('\u4f59\u989d\u4e0d\u8db3');
    player.balance -= cost;
    player.pending.push(...tickets);
    data.jackpot += cost;
    data.totalBets += tickets.length;
    addHistory(player, { kind: 'bet', title: '\u7b2c ' + data.round + ' \u671f\u6295\u6ce8', amount: -cost, detail: tickets.length + ' \u6ce8\u6295\u6ce8\u5df2\u8fdb\u5165\u5171\u4eab\u5956\u6c60\u3002' });
    return { ...view(player), cost };
  }
  if (route === 'POST /api/draw') { if (!player.pending.length) fail('\u5f53\u524d\u6ca1\u6709\u5f85\u5f00\u5956\u6295\u6ce8'); const draw = settle(); return { ...view(player), draw }; }
  fail('\u63a5\u53e3\u4e0d\u5b58\u5728', 404);
}
function login(input) {
  const player = findAccount(accountName(input.account));
  if (!player || typeof input.password !== 'string' || input.password.length > 128) fail('\u8d26\u53f7\u6216\u5bc6\u7801\u9519\u8bef', 401);
  const actual = crypto.scryptSync(input.password, player.salt, 32);
  if (!crypto.timingSafeEqual(actual, Buffer.from(player.passwordHash, 'hex'))) fail('\u8d26\u53f7\u6216\u5bc6\u7801\u9519\u8bef', 401);
  return player;
}
function send(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
const loginAttempts = new Map();
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) fail('\u4e0d\u5141\u8bb8\u8de8\u7ad9\u64cd\u4f5c', 403);
      }
      if (url.pathname === '/api/login') {
        const key = req.socket.remoteAddress;
        const now = Date.now();
        for (const [ip, entry] of loginAttempts) if (now - entry.at > 60000) loginAttempts.delete(ip);
        const entry = loginAttempts.get(key) || { at: now, count: 0 };
        if (++entry.count > 30) fail('\u767b\u5f55\u8fc7\u4e8e\u9891\u7e41\uff0c\u8bf7\u4e00\u5206\u949f\u540e\u518d\u8bd5', 429);
        loginAttempts.set(key, entry);
      }
      const input = req.method === 'POST' ? await readBody(req) : {};
      const result = queue.then(() => transaction(() => api(req, res, url, input)));
      queue = result.catch(() => {});
      return send(res, 200, await result);
    }
    const file = files[url.pathname];
    if (!file || !['GET', 'HEAD'].includes(req.method)) return send(res, 404, { error: '\u9875\u9762\u4e0d\u5b58\u5728' });
    res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(path.join(ROOT, file[0])).pipe(res);
  } catch (error) { if (!error.status) console.error(error); res.removeHeader('Set-Cookie'); send(res, error.status || 503, { error: error.status ? error.message : '\u670d\u52a1\u5668\u4fdd\u5b58\u6570\u636e\u5931\u8d25\uff0c\u8bf7\u7a0d\u540e\u518d\u8bd5' }); }
});
initStorage().then(() => server.listen(PORT, '0.0.0.0', () => console.log('Dalotto listening on port ' + PORT))).catch(error => { console.error('Storage initialization failed', error); process.exitCode = 1; });
