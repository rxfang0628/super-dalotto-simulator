const $ = id => document.getElementById(id);
const money = n => `¥${Number(n).toLocaleString('zh-CN')}`;
const pad = n => String(n).padStart(2, '0');
const ONLINE = location.protocol === 'http:' || location.protocol === 'https:';
const state = { drafts: [{ front: [], back: [] }], active: 0, pending: [], lastResults: [], lastDraw: null, history: [], jackpot: 50000000, balance: 1000, bets: 0, wins: 0, round: 1, playMs: 0, account: '', playerId: '', ready: false, busy: false };
let synchronizing = false;
let sessionSeconds = 0;
let identityVersion = 0;
let credentials = readLocal('dalotto.credentials', null);
let sessionEnded = false;
function readLocal(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; } }
function writeLocal(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} }
function escapeHTML(value) { return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function activeDraft() { return state.drafts[state.active]; }
function build(id, max, type) {
  const container = $(id);
  // Keep the renderer idempotent so a cached HTML fallback or a hot reload cannot duplicate buttons.
  if (container.children.length) {
    container.querySelectorAll('.number').forEach(button => {
      const n = Number(button.dataset.n);
      button.onclick = () => toggle(n, type);
    });
    return;
  }
  for (let n = 1; n <= max; n++) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'number'; button.textContent = pad(n); button.dataset.n = n; button.dataset.type = type;
    button.setAttribute('aria-label', `${type === 'front' ? '前区' : '后区'} ${n}`);
    button.onclick = () => toggle(n, type); $(id).appendChild(button);
  }
}
function toggle(n, type) {
  const values = activeDraft()[type], limit = type === 'front' ? 5 : 2, index = values.indexOf(n);
  if (index >= 0) values.splice(index, 1);
  else if (values.length < limit) values.push(n);
  else { $('ticketHint').textContent = `当前第 ${state.active + 1} 注最多选择 ${limit} 个号码。`; return; }
  values.sort((a, b) => a - b); renderTabs(); ui();
}
function renderNumbers() {
  const draft = activeDraft();
  document.querySelectorAll('.number').forEach(button => {
    const selected = draft[button.dataset.type].includes(Number(button.dataset.n));
    button.classList.toggle(`selected-${button.dataset.type}`, selected); button.setAttribute('aria-pressed', selected);
  });
  $('frontCount').textContent = `${draft.front.length} / 5`; $('backCount').textContent = `${draft.back.length} / 2`;
  $('activeBetLabel').textContent = `正在编辑第 ${state.active + 1} 注`;
}
function ensureDrafts(count) {
  while (state.drafts.length < count) state.drafts.push({ front: [], back: [] });
  state.drafts.length = count; state.active = Math.min(state.active, count - 1); renderTabs(); ui();
}
function renderTabs() {
  $('betTabs').innerHTML = state.drafts.map((draft, i) => `<button type="button" class="bet-tab ${i === state.active ? 'active' : ''}" data-index="${i}">第 ${i + 1} 注${draft.front.length === 5 && draft.back.length === 2 ? ' ✓' : ''}</button>`).join('');
  $('betTabs').querySelectorAll('button').forEach(button => button.onclick = () => { state.active = Number(button.dataset.index); renderTabs(); ui(); });
}
function pick(max, count) { const values = new Set(); while (values.size < count) values.add(Math.floor(Math.random() * max) + 1); return [...values].sort((a, b) => a - b); }
function selectedCount() { return state.drafts.length; }
function setBetCount(value) {
  const count = Math.max(1, Math.min(100, Math.floor(Number(value) || 1)));
  $('betCountCustom').value = count;
  const shortcut = [...$('betCount').options].find(option => Number(option.value) === count);
  $('betCount').value = shortcut ? String(count) : '';
  ensureDrafts(count);
}
function options() { const count = selectedCount(), mult = Number($('multiplier').value), add = Number($('addOn').value); return { count, mult, add, cost: count * (2 * mult + add) }; }
function ui() {
  const o = options(), complete = state.drafts.every(draft => draft.front.length === 5 && draft.back.length === 2);
  $('buyBtn').disabled = !state.ready || state.busy || !complete || state.balance < o.cost;
  $('buyBtn').textContent = state.busy ? '处理中…' : `确认投注 ${money(o.cost)}`;
  $('drawBtn').disabled = !state.ready || state.busy || !state.pending.length;
  $('orderTotal').textContent = `本次投注：${o.count} 注 × ${o.mult} 倍${o.add ? ` + 每注加注 ¥${o.add}` : ''} = ${money(o.cost)}`;
  $('jackpot').textContent = money(state.jackpot); $('balance').textContent = money(state.balance);
  $('totalBets').textContent = `${state.bets} 注`; $('totalWins').textContent = money(state.wins);
  $('roundLabel').textContent = `第 ${String(state.round).padStart(3, '0')} 期`;
  renderNumbers();
}
function chips(numbers, color, matches = []) { return numbers.map(n => `<i class="chip ${color} ${matches.includes(n) ? 'hit' : ''}" title="${matches.includes(n) ? '命中 ' : ''}${pad(n)}">${pad(n)}</i>`).join(''); }
function ticketMarkup(ticket, i, draw, results) {
  const frontMatches = draw?.front || [], backMatches = draw?.back || [];
  const outcome = results ? `<span class="ticket-result ${ticket.prizeLevel ? 'win' : 'loss'}">${escapeHTML(ticket.prizeName || '未中奖')}<br>${ticket.hitsFront}+${ticket.hitsBack} 命中${ticket.prizeLevel ? `<br>+${money(ticket.prize)}` : ''}</span>` : '';
  return `<div class="player-ticket ${results && ticket.prizeLevel ? 'winning-ticket' : ''}"><div><b>第 ${i + 1} 注</b><span class="ticket-chips">${chips(ticket.front, 'blue', results ? frontMatches : [])}${chips(ticket.back, 'red', results ? backMatches : [])}</span>${results && ticket.prize < ticket.expectedPrize ? '<small class="pool-limit">奖池不足，按比例返奖</small>' : ''}</div>${outcome}</div>`;
}
function renderTickets() {
  const pending = state.pending.length > 0, tickets = pending ? state.pending : state.lastResults;
  $('playerTickets').innerHTML = tickets.length ? tickets.map((ticket, i) => ticketMarkup(ticket, i, state.lastDraw, !pending)).join('') : '<p class="empty">投注后显示你的号码</p>';
}
function renderDraw() {
  if (!state.lastDraw) { $('drawBalls').innerHTML = '<span class="empty">等待开奖</span>'; $('drawMessage').textContent = '投注后点击“立即开奖”'; return; }
  const draw = state.lastDraw;
  const hitFront = state.lastResults.flatMap(ticket => ticket.front.filter(n => draw.front.includes(n)));
  const hitBack = state.lastResults.flatMap(ticket => ticket.back.filter(n => draw.back.includes(n)));
  $('drawBalls').innerHTML = draw.front.map(n => `<span class="draw-ball ${hitFront.includes(n) ? 'hit' : ''}">${pad(n)}</span>`).join('') + '<span class="draw-separator">+</span>' + draw.back.map(n => `<span class="draw-ball back ${hitBack.includes(n) ? 'hit' : ''}">${pad(n)}</span>`).join('');
  $('drawMessage').textContent = `第 ${draw.round} 期已开奖 · 金色描边表示命中号码`;
}
function historyDetail(item) {
  if (!item.draw) return escapeHTML(item.detail || '');
  return `<p>开奖结果：前区 ${item.draw.front.map(pad).join('、')}；后区 ${item.draw.back.map(pad).join('、')}。返奖 ${money(item.amount)}。</p>` + (item.results || []).map((ticket, i) => ticketMarkup(ticket, i, item.draw, true)).join('');
}
let historySignature = '';
function renderHistory() {
  const signature = JSON.stringify([state.playerId, state.history]);
  if (signature === historySignature) return;
  historySignature = signature;
  const expanded = new Set([...document.querySelectorAll('.history-item[open]')].map(element => element.dataset.id));
  $('historyList').innerHTML = state.history.length ? state.history.map(item => `<details class="history-item" data-id="${item.id}" data-kind="${item.kind}" ${expanded.has(item.id) ? 'open' : ''}><summary><span><b>${escapeHTML(item.title)}</b><small class="${item.kind === 'win' ? 'win' : ''}">${item.amount ? `${item.amount > 0 ? '+' : '-'}${money(Math.abs(item.amount))}` : '未中奖'}</small></span><span class="summary-arrow">展开</span></summary><div class="history-detail">${historyDetail(item)}</div></details>`).join('') : '<p class="empty-history">还没有记录，先选一注试试吧。</p>';
  applyFilter();
}
function applyFilter() { const filter = $('historyFilter').value; document.querySelectorAll('.history-item').forEach(element => { element.hidden = filter !== 'all' && element.dataset.kind !== filter; }); }
function notifyWins() {
  const key = `dalotto.seen.${state.playerId}`;
  const seen = new Set(readLocal(key, []));
  const unseen = state.history.filter(item => item.draw && !seen.has(item.id));
  if (!unseen.length) return;
  for (const item of unseen) seen.add(item.id);
  writeLocal(key, [...seen].slice(-200));
  const wins = unseen.filter(item => item.kind === 'win');
  if (!wins.length) return;
  const latest = wins[0];
  $('winTitle').textContent = `恭喜玩家 ${state.account} 中奖了！`;
  $('winSubtitle').textContent = wins.length > 1 ? `共有 ${wins.length} 期中奖，本次展示第 ${latest.draw.round} 期，其他中奖可在记录中查看。` : `第 ${latest.draw.round} 期 · ${[...new Set(latest.results.filter(ticket => ticket.prizeLevel).map(ticket => ticket.prizeName))].join('、')}`;
  $('winAmount').textContent = `+${money(latest.amount)}`;
  $('winTickets').innerHTML = latest.results.map((ticket, i) => ({ ticket, i })).filter(({ ticket }) => ticket.prizeLevel).map(({ ticket, i }) => ticketMarkup(ticket, i, latest.draw, true)).join('');
  if (!$('winDialog').open) $('winDialog').showModal();
}
function syncFromServer(data, version = identityVersion) {
  if (version !== identityVersion) return;
  state.playerId = data.playerId; state.account = data.account; state.balance = data.playerBalance; state.jackpot = data.jackpot;
  state.bets = data.totalBets; state.wins = data.totalWins; state.round = data.round; state.pending = data.pending || [];
  state.lastResults = data.lastResults || []; state.lastDraw = data.lastDraw; state.history = data.history || []; state.playMs = data.playMs || 0; state.ready = true;
  credentials = { account: data.account, password: data.defaultPassword };
  $('playerId').textContent = state.account; $('accountNumber').textContent = state.account; $('loginBtn').textContent = '账号登录 / 切换';
  $('syncStatus').textContent = '已连接 · 所有玩家共享奖池';
  $('jackpotSync').textContent = `每 5 秒同步 · 更新于 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
  $('storageStatus').textContent = data.durable ? `数据保存：${data.storage === 'postgres' ? 'PostgreSQL 数据库' : '已配置数据目录（需挂载持久磁盘）'}` : '数据保存：服务器本地文件。Render 部署请配置数据库，重启和重新部署才不会丢失账号及奖池。';
  renderDraw(); renderTickets(); renderHistory(); ui(); notifyWins();
}
async function api(route, body) {
  const response = await fetch(route, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', credentials: 'same-origin' });
  const data = await response.json();
  if (!response.ok) { const error = new Error(data.error || '请求失败'); error.status = response.status; throw error; }
  return data;
}
async function initServer() {
  try {
    const data = await api('/api/session', {}); syncFromServer(data);
    await synchronize();
  } catch (error) {
    state.ready = false; ui(); $('syncStatus').textContent = '连接失败'; $('ticketHint').textContent = error.message;
    if (error.status === 401) { $('accountHint').textContent = '原账号暂时无法登录，请检查账号或服务器是否保留了数据库。不会自动覆盖你保存的账号。'; $('accountNumber').textContent = credentials?.account || '未登录'; $('loginAccount').value = credentials?.account || ''; }
  }
}
async function synchronize() {
  if (synchronizing || state.busy) return;
  if (!state.account) { if (!state.ready) await initRetry(); return; }
  synchronizing = true;
  const version = identityVersion;
  try { syncFromServer(await api('/api/presence', {}), version); }
  catch (error) { $('syncStatus').textContent = '同步中断，将自动重试'; $('jackpotSync').textContent = '余额可能过期 · 正在重连'; if (error.status === 401) { state.ready = false; $('accountHint').textContent = '登录已失效，请使用底部账号重新登录。'; ui(); } }
  finally { synchronizing = false; }
}
async function initRetry() { if (synchronizing) return; synchronizing = true; try { syncFromServer(await api('/api/session', {})); } catch (_) {} finally { synchronizing = false; } }
async function action(route, body) {
  if (state.busy || !state.ready) return null;
  state.busy = true; ui();
  const version = identityVersion;
  try { const data = await api(route, body); syncFromServer(data, version); return data; }
  catch (error) { $('ticketHint').textContent = error.message; return null; }
  finally { state.busy = false; ui(); }
}
async function buy() {
  const o = options();
  if (!state.drafts.every(draft => draft.front.length === 5 && draft.back.length === 2)) return;
  const tickets = state.drafts.map(draft => ({ front: [...draft.front], back: [...draft.back], mult: o.mult, add: o.add }));
  const result = await action('/api/bet', { tickets });
  if (result) { $('ticketHint').textContent = `${tickets.length} 注投注成功，${money(result.cost)} 已加入共享奖池。`; state.drafts = Array.from({ length: o.count }, () => ({ front: [], back: [] })); state.active = 0; ensureDrafts(o.count); }
}
build('frontNumbers', 35, 'front'); build('backNumbers', 12, 'back'); ensureDrafts(1);
$('betCount').onchange = event => { $('betCountCustom').value = event.target.value; ensureDrafts(Number(event.target.value)); };
$('betCountCustom').onchange = event => setBetCount(event.target.value);
$('betCountCustom').oninput = event => { const value = Number(event.target.value); if (Number.isInteger(value) && value >= 1 && value <= 100) setBetCount(value); };
$('randomBtn').onclick = () => { activeDraft().front = pick(35, 5); activeDraft().back = pick(12, 2); renderTabs(); ui(); };
$('randomAllBtn').onclick = () => { state.drafts.forEach(draft => { draft.front = pick(35, 5); draft.back = pick(12, 2); }); state.active = 0; renderTabs(); ui(); $('ticketHint').textContent = `已为 ${state.drafts.length} 注生成互不影响的随机号码，请确认后投注。`; };
$('clearBtn').onclick = () => { activeDraft().front = []; activeDraft().back = []; renderTabs(); ui(); };
$('buyBtn').onclick = buy; $('drawBtn').onclick = () => action('/api/draw', {});
['multiplier', 'addOn'].forEach(id => $(id).addEventListener('change', ui));
$('historyFilter').onchange = applyFilter;
$('claimBtn').textContent = '在线奖励自动到账';
$('loginBtn').onclick = () => { $('loginAccount').value = credentials?.account || ''; $('loginError').textContent = ''; $('loginDialog').showModal(); };
document.querySelectorAll('[data-close]').forEach(button => button.onclick = () => $(button.dataset.close).close());
$('loginForm').onsubmit = async event => {
  event.preventDefault(); if (state.busy) { $('loginError').textContent = '请等待当前操作完成'; return; }
  state.busy = true; ui(); $('loginSubmit').disabled = true;
  identityVersion++;
    try { const data = await api('/api/login', { account: $('loginAccount').value, password: $('loginPassword').value, keepCurrent: $('keepAccount').checked }); syncFromServer(data); state.drafts = [{ front: [], back: [] }]; state.active = 0; $('betCount').value = '1'; $('betCountCustom').value = '1'; ensureDrafts(1); credentials = { account: data.account, password: data.defaultPassword }; $('loginDialog').close(); $('accountHint').textContent = '登录成功，已恢复该账号的余额和记录；如需下次继续，请勾选保留账号。'; }
  catch (error) { $('loginError').textContent = error.message; }
  finally { state.busy = false; $('loginSubmit').disabled = false; ui(); }
};
$('renameForm').onsubmit = async event => {
  event.preventDefault(); if (!state.ready || state.busy) return;
  state.busy = true; ui(); identityVersion++;
  try { syncFromServer(await api('/api/account/rename', { newAccount: $('newAccount').value })); $('newAccount').value = ''; $('accountHint').textContent = '账号修改成功，余额、投注和记录全部保留，请记住新账号。'; }
  catch (error) { $('accountHint').textContent = error.message; }
  finally { state.busy = false; ui(); }
};
$('copyAccountBtn').onclick = async () => {
  const account = state.account || credentials?.account;
  if (!account) return;
  try { await navigator.clipboard.writeText(`超级大乐透账号：${account}\n密码：cjdlt666`); $('accountHint').textContent = '账号和密码已复制。'; }
  catch (_) { $('accountHint').textContent = '请手动选择并复制上方账号和密码。'; }
};
setInterval(() => {
  sessionSeconds++; $('gameTime').textContent = `${pad(Math.floor(sessionSeconds / 60))}:${pad(sessionSeconds % 60)}`;
  const left = Math.ceil((900000 - state.playMs) / 1000); $('nextIncome').textContent = `距离下次奖励约 ${pad(Math.floor(left / 60))}:${pad(left % 60)}`;
}, 1000);
function endSession() {
  if (!ONLINE || !state.ready || sessionEnded) return;
  sessionEnded = true;
  const keep = $('keepAccount').checked;
  if (keep) writeLocal('dalotto.credentials', { account: state.account, password: 'cjdlt666' });
  else { credentials = null; try { localStorage.removeItem('dalotto.credentials'); } catch (_) {} }
  const body = JSON.stringify({ keep });
  const blob = new Blob([body], { type: 'application/json' });
  if (!navigator.sendBeacon('/api/session/end', blob)) fetch('/api/session/end', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true, credentials: 'same-origin' }).catch(() => {});
}
if (ONLINE) { initServer(); setInterval(synchronize, 5000); window.addEventListener('focus', synchronize); window.addEventListener('pagehide', endSession); window.addEventListener('beforeunload', endSession); }
else { $('syncStatus').textContent = '请通过服务器网址访问'; $('accountNumber').textContent = '需连接服务器'; $('ticketHint').textContent = '本版本含共享奖池和账号功能，请运行 node server.js 后打开 http://localhost:3000，或访问部署后的网址。'; $('loginBtn').disabled = true; }
