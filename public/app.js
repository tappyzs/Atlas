import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

// The publishable key is meant to be public; row-level security keeps each account's chats private.
const sb = createClient('https://lsxntdpzcksuhiddmiwj.supabase.co', 'sb_publishable_SfhPdn_yELq1vyRUUkm7vA_MgbINg93');

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

// =============== accounts ===============
const screens = {
  signin: ['Welcome to Atlas', 'Sign in to start chatting.'],
  signup: ['Create your account', 'Use an email you can check: we send you a code.'],
  verify: ['Check your email', ''],
  forgot: ['Reset your password', "We'll email you a code."],
  reset: ['Choose a new password', ''],
};
let pendingEmail = '', recovering = false;

function go(name, sub) {
  for (const id in screens) $(id).hidden = id !== name;
  $('authTitle').textContent = screens[name][0];
  $('authSub').textContent = sub ?? screens[name][1];
  say('');
  $(name).querySelector('input')?.focus();
}
function say(text, isErr = false) { $('msg').textContent = text; $('msg').className = isErr ? 'err' : ''; }
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

// Runs a form action with the button disabled; shows Supabase's error message if it fails.
function handle(form, action) {
  $(form).onsubmit = async e => {
    e.preventDefault();
    const btn = $(form).querySelector('.primary'), data = Object.fromEntries(new FormData($(form)));
    btn.disabled = true; say('');
    try { await action(data); } catch (err) { say(err.message, true); } finally { btn.disabled = false; }
  };
}
const check = ({error}) => { if (error) throw error; };
const codeSentTo = email => `We sent a code to ${email}. It can take a minute to arrive.`;

handle('signin', async ({email, password}) => {
  const {error} = await sb.auth.signInWithPassword({email, password});
  if (error?.code === 'email_not_confirmed') {
    pendingEmail = email; check(await sb.auth.resend({type: 'signup', email}));
    return go('verify', codeSentTo(email));
  }
  check({error});
});
handle('signup', async ({email, password, confirm}) => {
  if (password !== confirm) throw new Error("Passwords don't match.");
  const {data, error} = await sb.auth.signUp({email, password});
  check({error});
  if (!data.session) { pendingEmail = email; go('verify', codeSentTo(email)); }
});
handle('verify', async ({code}) => check(await sb.auth.verifyOtp({email: pendingEmail, token: code.trim(), type: 'email'})));
$('resend').onclick = async () => {
  const {error} = await sb.auth.resend({type: 'signup', email: pendingEmail});
  say(error ? error.message : 'New code sent.', !!error);
};
handle('forgot', async ({email}) => {
  check(await sb.auth.resetPasswordForEmail(email));
  pendingEmail = email; go('reset', codeSentTo(email));
});
handle('reset', async ({code, password, confirm}) => {
  if (password !== confirm) throw new Error("Passwords don't match.");
  recovering = true;  // the code signs you in; don't open the app until the new password is saved
  try {
    check(await sb.auth.verifyOtp({email: pendingEmail, token: code.trim(), type: 'recovery'}));
    check(await sb.auth.updateUser({password}));
  } finally { recovering = false; }
  const {data} = await sb.auth.getSession();
  if (data.session) enterApp(data.session.user);
});
$('signout').onclick = () => sb.auth.signOut();

let user = null;
sb.auth.onAuthStateChange((_event, session) => {
  if (recovering) return;
  // Supabase advises not to await its own calls inside this callback, so defer.
  setTimeout(() => session ? enterApp(session.user) : leaveApp());
});

function leaveApp() {
  user = null; chats = []; cur = null;
  $('app').hidden = true; $('auth').hidden = false; go('signin');
}
async function enterApp(u) {
  if (user?.id === u.id) return;
  user = u;
  $('auth').hidden = true; $('app').hidden = false;
  $('email').textContent = u.email;
  const {data, error} = await sb.from('chats').select('id,title,messages').order('updated_at', {ascending: false});
  chats = data ?? [];
  newChat();
  if (error) add('note', 'Could not load your chats: ' + esc(error.message));
}

// =============== chats ===============
const col = $('col'), q = $('q'), send = $('send'), list = $('chats');
let chats = [], cur = null;

function md(s) {
  return esc(s).split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g).map((part, i) =>
    i % 3 === 2 ? `<pre><button class="copy" type="button">Copy</button><code>${part}</code></pre>` : i % 3 === 1 ? '' :
    part.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')).join('');
}
col.onclick = e => {
  if (!e.target.classList.contains('copy')) return;
  navigator.clipboard.writeText(e.target.nextElementSibling.textContent).then(() => { e.target.textContent = 'Copied'; });
};
function add(cls, html) {
  const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html;
  col.appendChild(d); d.scrollIntoView({block: 'end'}); return d;
}
function show(m) {
  if (m.role === 'user') return add('user', esc(m.content));
  const thought = m.thought ? `<details class="thought"><summary>Thought for ${m.secs?.toFixed(1) ?? '?'}s</summary><div>${esc(m.thought)}</div></details>` : '';
  return add('', `<div class="who">${esc(m.model ?? '')}</div>${thought}<div class="bot">${md(m.content)}</div>`);
}
function renderList() {
  list.innerHTML = '';
  for (const c of chats) {
    const row = document.createElement('div');
    row.className = 'chat' + (c === cur ? ' on' : '');
    row.innerHTML = `<button class="open">${esc(c.title)}</button><button class="del" aria-label="Delete chat">×</button>`;
    row.querySelector('.open').onclick = () => { cur = c; render(); $('side').classList.remove('open'); };
    row.querySelector('.del').onclick = () => deleteChat(c);
    list.appendChild(row);
  }
}
function render() {
  col.innerHTML = '';
  if (!cur.messages.length) add('empty', '<img src="icon.svg" alt=""><h1>How can I help you today?</h1><p>Try "tell me a joke" or "write fizzbuzz".</p>');
  cur.messages.forEach(show);
  renderList();
}
function newChat() { cur = {id: null, title: 'New chat', messages: []}; render(); q.focus(); }
$('new').onclick = newChat;
$('menu').onclick = () => $('side').classList.toggle('open');

async function save(c) {
  const row = {title: c.title, messages: c.messages, updated_at: new Date().toISOString()};
  const {data, error} = c.id
    ? await sb.from('chats').update(row).eq('id', c.id)
    : await sb.from('chats').insert(row).select('id').single();
  if (error) return add('note', "Couldn't save this chat: " + esc(error.message));
  if (!c.id) c.id = data.id;
}
async function deleteChat(c) {
  if (!confirm(`Delete "${c.title}"? This can't be undone.`)) return;
  if (c.id) {
    const {error} = await sb.from('chats').delete().eq('id', c.id);
    if (error) return alert("Couldn't delete: " + error.message);
  }
  chats = chats.filter(x => x !== c);
  c === cur ? newChat() : renderList();
}

// =============== Puff models (trained from scratch by train.py) ===============
const f32 = s => new Float32Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);
const cache = {};
const loadModel = id => cache[id] ??= fetch(`models/${id}.json`).then(r => {
  if (!r.ok) throw new Error(r.status === 404 ? "this model isn't ready yet (it may still be training). Try another Puff model." : `couldn't download it (${r.status})`);
  return r.json();
}).then(M => ({...M, C: f32(M.C), W: M.W.map(f32), b: M.b.map(f32), stoi: new Map(M.vocab.map((c, i) => [c, i]))}))
  .catch(e => { delete cache[id]; throw e; });  // try again next time
// Every word the models were trained on, for fixing typos (written by train.py).
const wordsP = fetch('models/words.json').then(r => r.ok ? r.json() : []).catch(() => []).then(w => new Set(w));

function nextLogits(M, ctx) {
  let x = new Float32Array(M.dims[0]);
  ctx.forEach((ci, i) => x.set(M.C.subarray(ci * M.emb, (ci + 1) * M.emb), i * M.emb));
  for (let l = 0; l < M.W.length; l++) {
    const n = M.dims[l + 1], W = M.W[l], y = Float32Array.from(M.b[l]);
    for (let i = 0; i < x.length; i++) {
      const xv = x[i], row = i * n;
      for (let j = 0; j < n; j++) y[j] += xv * W[row + j];
    }
    if (l < M.W.length - 1) for (let j = 0; j < n; j++) y[j] = Math.tanh(y[j]);
    x = y;
  }
  return x;
}

const FALLBACK = "Sorry, I didn't get that. Try asking me for a joke, some code, or who I am.";
const OFFTOPIC = "I don't know about that yet. I'm a small model trained on a few topics: coding, jokes and myself.";

// ---- spelling: map each unknown word to the closest word the models know ----
function editDistance(a, b) {  // typos: insert, delete, replace, or swap two neighbours
  const d = Array.from({length: a.length + 1}, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
function spellfix(text, words) {
  const fixes = [];
  const fixed = text.replace(/[a-z]+/g, w => {
    if (w.length < 3 || words.has(w)) return w;
    const limit = w.length > 5 ? 2 : 1;  // allow 1 mistake in short words, 2 in long ones
    let best = null, bestScore = Infinity;
    for (const k of words) {
      // People rarely mistype the first letter; without this, "fuck" became "suck".
      if (k[0] !== w[0] || Math.abs(k.length - w.length) > limit) continue;
      const d = editDistance(w, k);
      if (d > limit) continue;
      // Ties go to the word sharing the longest start: people usually get the start right ("jok" → joke, not job).
      let prefix = 0; while (prefix < w.length && w[prefix] === k[prefix]) prefix++;
      const score = d - prefix / 100;
      if (score < bestScore) { best = k; bestScore = score; }
    }
    if (best) fixes.push(`${w} → ${best}`);
    return best ?? w;
  });
  return {fixed, fixes};
}

// ---- one attempt at an answer, one character at a time ----
function sample(p, temp) {
  const w = p.map(v => v ** (1 / temp));
  let r = Math.random() * w.reduce((a, b) => a + b), k = 0;
  while ((r -= w[k]) > 0 && k < w.length - 1) k++;
  return k;
}
// The first attempt picks its opening at random, then always takes the most likely character;
// later attempts sample every character (more variety). It also records how sure the model was.
async function attempt(M, prompt, {greedy, temp, maxLen}) {
  const END = '\x03';
  const s = [...Array(M.ctx).fill(M.stoi.get('~')), ...[...prompt].map(c => M.stoi.get(c))];
  let text = '', sum = 0, least = 1, n = 0, cut = false;
  for (;;) {
    if (text.length >= maxLen) { cut = true; break; }
    const logits = nextLogits(M, s.slice(-M.ctx));
    const max = Math.max(...logits), p = logits.map(z => Math.exp(z - max)), total = p.reduce((a, b) => a + b);
    let k = 0;
    if (n === 0 || !greedy) k = sample(p, temp);
    else for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i;
    if (n > 0) { sum += p[k] / total; least = Math.min(least, p[k] / total); }
    n++;
    if (M.vocab[k] === END) break;
    text += M.vocab[k]; s.push(k);
    if (n % 32 === 0) await new Promise(r => setTimeout(r));  // keep the page responsive
  }
  return {text, sure: n > 1 ? sum / (n - 1) : 1, least, cut};
}
// Measured: real answers average 99% sure and never dip below ~66%; gibberish averages ~80% and dips to 30-40%.
const confident = r => r.sure >= 0.95 && r.least >= 0.5;

// ---- thinking: fix spelling, try several answers, keep the one the model is most sure of ----
const THINK = {off: 1, low: 3, medium: 6, high: 12};
async function think(M, raw, opts, onStep) {
  const t0 = performance.now(), words = await wordsP;
  const {fixed, fixes} = spellfix(raw.toLowerCase().replace(/\s+/g, ' ').trim(), words);
  const prompt = 'u: ' + [...fixed].filter(c => M.stoi.has(c) && c !== '~' && c !== '\x03').join('') + '\na: ';
  const pct = x => Math.round(x * 100) + '%';
  const lines = [`Read: "${raw}"`];
  lines.push(fixes.length ? `Fixed spelling: ${fixes.join(', ')}` : 'Spelling looks fine.');

  // If most of the words are ones I never learned, guessing would just be noise.
  const all = fixed.match(/[a-z]{3,}/g) ?? [], unknown = all.filter(w => !words.has(w));
  if (words.size && all.length && unknown.length / all.length > 1 / 3) {
    lines.push(`Most of these words are new to me (${unknown.join(', ')}), so I won't guess.`);
    return {answer: OFFTOPIC, thought: lines.join('\n'), secs: (performance.now() - t0) / 1000};
  }

  const n = THINK[opts.think] ?? 1, tries = [];
  let stoppedEarly = false;
  for (let i = 0; i < n; i++) {
    onStep(n > 1 ? `Thinking… idea ${i + 1} of ${n}` : 'Thinking…');
    const r = await attempt(M, prompt, {greedy: i === 0, temp: opts.temp, maxLen: opts.maxLen});
    // Same confident answer twice in a row: more ideas won't change the result.
    if (i > 0 && confident(r) && r.text === tries.at(-1).text && i < n - 1) { tries.push(r); stoppedEarly = true; break; }
    tries.push(r);
  }
  const good = tries.filter(confident), top = Math.max(...good.map(r => r.sure));
  const near = good.filter(r => r.sure >= top - 0.01);  // near-ties: pick at random so answers still vary
  const pick = near[Math.floor(Math.random() * near.length)];
  const answer = pick ? pick.text + (pick.cut ? '…' : '') : FALLBACK;

  const seen = new Set();
  lines.push(`Came up with ${tries.length} idea${tries.length > 1 ? 's' : ''} (think level: ${opts.think}):`);
  for (const r of [...tries].sort((a, b) => b.sure - a.sure)) {
    if (seen.has(r.text)) continue; seen.add(r.text);
    const preview = r.text.replace(/\s+/g, ' ').slice(0, 48);
    lines.push(`  ${pct(r.sure)} sure${confident(r) ? '' : ' (rejected)'}: "${preview}${r.text.length > 48 ? '…' : ''}"`);
  }
  if (stoppedEarly) lines.push('Got the same answer twice, so I stopped thinking early.');
  lines.push(pick ? `Picked the answer I'm most sure of (${pct(pick.sure)}).` : "None of my ideas made sense, so I'll say I didn't understand.");
  if (pick?.cut) lines.push(`Stopped at the max length of ${opts.maxLen} tokens.`);
  const secs = (performance.now() - t0) / 1000;
  return {answer, thought: lines.join('\n'), secs};
}

async function turn(text) {
  if (!cur.messages.length) { col.innerHTML = ''; cur.title = text.slice(0, 40); chats.unshift(cur); renderList(); }
  const um = {role: 'user', content: text};
  cur.messages.push(um); show(um);
  const opt = $('model').selectedOptions[0];
  const box = add('', `<div class="who">${esc(opt.text.split(' · ')[0])}</div><div class="bot note">Loading model…</div>`), bot = box.lastChild;
  try {
    const M = await loadModel(opt.value);
    const {answer, thought, secs} = await think(M, text, {think: settings.think, maxLen: settings.max, temp: 0.3 + settings.creativity / 100 * 0.9},
      step => { bot.textContent = step; });
    const m = {role: 'assistant', model: M.name, content: answer, thought, secs};
    cur.messages.push(m); box.remove(); show(m);
  } catch (e) {
    bot.textContent = `Couldn't run ${opt.text.split(' · ')[0]}: ${e.message}`;
  }
  await save(cur);
}

// ---- settings ----
const settings = {think: 'medium', max: 800, creativity: 40, showThought: true};
try { Object.assign(settings, JSON.parse(localStorage.getItem('atlas.settings')) ?? {}); } catch {}
function syncSettings() {
  $('think').value = settings.think; $('max').value = settings.max; $('creativity').value = settings.creativity;
  $('showThought').checked = settings.showThought;
  $('maxv').textContent = settings.max; $('creativityv').textContent = settings.creativity + '%';
  document.body.classList.toggle('hide-thoughts', !settings.showThought);
}
for (const id of ['think', 'max', 'creativity', 'showThought']) {
  $(id).oninput = () => {
    settings[id] = id === 'showThought' ? $(id).checked : id === 'think' ? $(id).value : Number($(id).value);
    try { localStorage.setItem('atlas.settings', JSON.stringify(settings)); } catch {}
    syncSettings();
  };
}
$('gear').onclick = () => { const open = $('settings').hidden; $('settings').hidden = !open; $('gear').setAttribute('aria-expanded', open); };
document.addEventListener('click', e => { if (!e.target.closest('#settings, #gear')) { $('settings').hidden = true; $('gear').setAttribute('aria-expanded', false); } });
syncSettings();

$('f').onsubmit = async e => {
  e.preventDefault(); const text = q.value.trim(); if (!text || send.disabled) return;
  q.value = ''; q.style.height = 'auto'; send.disabled = true;
  try { await turn(text); } finally { send.disabled = false; q.focus(); }
};
q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('f').requestSubmit(); } };
q.oninput = () => { q.style.height = 'auto'; q.style.height = q.scrollHeight + 'px'; };
try { $('model').value = localStorage.getItem('atlas.model') || 'puff-5.5'; } catch {}
$('model').onchange = () => { try { localStorage.setItem('atlas.model', $('model').value); } catch {} };
