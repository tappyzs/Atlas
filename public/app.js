import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { loadModel, think } from './puff.js';
import { esc, md, mascot, typewrite, handleCodeClick } from './ui.js';

// Read the email-link result before Supabase consumes the URL: a failed link carries an error,
// a password-reset link carries type=recovery.
const linkParams = new URLSearchParams(location.hash.slice(1));
let linkError = linkParams.get('error_description'), resetByLink = linkParams.get('type') === 'recovery';
if (linkError) history.replaceState(null, '', location.pathname);

// The publishable key is meant to be public; row-level security keeps each account's chats private.
const sb = createClient('https://lsxntdpzcksuhiddmiwj.supabase.co', 'sb_publishable_SfhPdn_yELq1vyRUUkm7vA_MgbINg93');

const $ = id => document.getElementById(id);
// Browser storage for settings and guest chats; the app still works if the browser blocks it.
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const GUEST_LIMIT = 5;  // free messages before we ask for a (free) account

// =============== accounts ===============
const screens = {
  signin: ['Welcome to Atlas', 'Sign in, or try it free without an account.'],
  signup: ['Create your free account', 'Unlimited chats, saved to your account. We email you a code.'],
  verify: ['Check your email', ''],
  forgot: ['Forgot your password?', 'Reset it with a code, or skip that and log in with a magic link.'],
  magic: ['Check your email', ''],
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

// Runs an action with a spinner on its button; shows Supabase's error message if it fails.
const friendly = err => /signups not allowed/i.test(err.message) ? 'No account with that email yet. Create a free account first.' : err.message;
async function busy(btn, action) {
  btn.disabled = true; btn.classList.add('busy'); say('');
  try { await action(); } catch (err) { say(friendly(err), true); } finally { btn.disabled = false; btn.classList.remove('busy'); }
}
function handle(form, action) {
  $(form).onsubmit = e => { e.preventDefault(); busy($(form).querySelector('.primary'), () => action(Object.fromEntries(new FormData($(form))))); };
}
const check = ({error}) => { if (error) throw error; };
const codeSentTo = email => `We emailed ${email}. Click the link in it, or type the 6-digit code if the email shows one.`;

// Magic link: one click in the email logs you in, no code or password needed.
let magicEmail = '';
async function sendMagic(email) {
  check(await sb.auth.signInWithOtp({email, options: {shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname}}));
  magicEmail = email;
  go('magic', `We sent a login link to ${email}. Click it and you're in. You can close this tab.`);
}
document.querySelectorAll('[data-magic]').forEach(b => b.onclick = () => busy(b, async () => {
  const email = b.form.querySelector('[name=email]')?.value.trim() || pendingEmail;
  if (!email) throw new Error('Type your email first.');
  await sendMagic(email);
}));
$('magicResend').onclick = () => busy($('magicResend'), () => sendMagic(magicEmail));
// Submit the code by itself once all 6 digits are in.
$('verify').code.oninput = e => {
  e.target.value = e.target.value.replace(/\D/g, '');
  if (e.target.value.length === 6) $('verify').requestSubmit();
};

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
$('resend').onclick = () => busy($('resend'), async () => {
  check(await sb.auth.resend({type: 'signup', email: pendingEmail}));
  say('New code sent.');
});
handle('forgot', async ({email}) => {
  check(await sb.auth.resetPasswordForEmail(email));
  pendingEmail = email; go('reset', codeSentTo(email));
});
handle('reset', async ({code, password, confirm}) => {
  if (password !== confirm) throw new Error("Passwords don't match.");
  recovering = true;  // the code signs you in; don't open the app until the new password is saved
  try {
    if (!resetByLink) check(await sb.auth.verifyOtp({email: pendingEmail, token: code.trim(), type: 'recovery'}));
    check(await sb.auth.updateUser({password}));
  } finally { recovering = false; }
  resetByLink = false;
  $('reset').code.required = true; $('reset').code.closest('label').hidden = false;
  const {data} = await sb.auth.getSession();
  if (data.session) enterApp(data.session.user);
});
$('guest').onclick = () => { store.set('atlas.guest', true); enterGuest(); };
$('signout').onclick = () => user?.guest ? toSignup() : sb.auth.signOut();

$('splashMascot').innerHTML = mascot({size: 80, bounce: true});
$('authMascot').innerHTML = mascot({size: 72});
let user = null;  // a Supabase user, or {guest: true}
sb.auth.onAuthStateChange((_event, session) => {
  if (recovering) return;
  // Supabase advises not to await its own calls inside this callback, so defer.
  setTimeout(() => {
    if (session && resetByLink) showNewPassword();
    else session ? enterApp(session.user) : store.get('atlas.guest', false) ? enterGuest() : leaveApp();
    $('splash').classList.add('gone');
    setTimeout(() => { $('splash').hidden = true; }, 300);
  });
});

// A password-reset email link signed you in: ask for the new password before opening the app.
function showNewPassword() {
  $('app').hidden = true; $('auth').hidden = false;
  $('reset').code.required = false; $('reset').code.closest('label').hidden = true;
  go('reset', 'Your email link worked. Pick a new password.');
}

function leaveApp() {
  user = null; chats = []; cur = null;
  $('app').hidden = true; $('auth').hidden = false; go('signin');
  if (linkError) { say(`That login link didn't work (${linkError}). Send a new one.`, true); linkError = null; }
}
function toSignup() { store.set('atlas.guest', false); leaveApp(); go('signup'); }
function showApp(label) {
  $('auth').hidden = true; $('app').hidden = false;
  $('email').textContent = label;
  $('signout').textContent = user.guest ? 'Sign up free' : 'Sign out';
  updateHint();
}
async function enterApp(u) {
  if (user?.id === u.id) return;
  store.set('atlas.guest', false);
  user = u; showApp(u.email);
  const {data, error} = await sb.from('chats').select('id,title,messages').order('updated_at', {ascending: false});
  chats = data ?? [];
  newChat();
  if (error) add('note', 'Could not load your chats: ' + esc(error.message));
}
function enterGuest() {
  if (user?.guest) return;
  user = {guest: true}; showApp('Guest');
  chats = store.get('atlas.guestChats', []);
  newChat();
}

const guestLeft = () => Math.max(0, GUEST_LIMIT - store.get('atlas.guestUsed', 0));
function updateHint() {
  if (!user?.guest) { $('hint').textContent = 'Puff models are small neural networks trained from scratch. They run in your browser.'; return; }
  const left = guestLeft();
  $('hint').innerHTML = `${left} free message${left === 1 ? '' : 's'} left as a guest · <button class="link" type="button" id="hintSignup">Create a free account</button> for unlimited chats`;
  $('hintSignup').onclick = toSignup;
}

// =============== chats ===============
const col = $('col'), q = $('q'), send = $('send'), list = $('chats');
let chats = [], cur = null;

col.onclick = handleCodeClick;
function add(cls, html) {
  const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html;
  col.appendChild(d); d.scrollIntoView({block: 'end'}); return d;
}
const who = name => `<div class="who">${mascot({size: 22})}<span>${esc(name)}</span></div>`;
const thoughtHtml = m => m.thought ? `<details class="thought"><summary>Thought for ${m.secs?.toFixed(1) ?? '?'}s</summary><div>${esc(m.thought)}</div></details>` : '';
const metaHtml = m => m.tokens ? `<div class="meta">${m.tokens} tokens · ${Math.round(m.tps)} tokens/s · ${m.secs.toFixed(1)}s</div>` : '';
function show(m) {
  if (m.role === 'user') return add('user', esc(m.content));
  return add('', `${who(m.model ?? '')}${thoughtHtml(m)}<div class="bot">${md(m.content)}</div>${metaHtml(m)}`);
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
  if (!cur.messages.length) add('empty', `${mascot({size: 96})}<h1>How can I help you today?</h1><p>Try "draw a cat", "write fizzbuzz" or "tell me a joke".</p>`);
  cur.messages.forEach(show);
  renderList();
}
function newChat() { cur = {id: null, title: 'New chat', messages: []}; render(); q.focus(); }
$('new').onclick = newChat;
$('menu').onclick = () => $('side').classList.toggle('open');

async function save(c) {
  if (user?.guest) { c.id ??= crypto.randomUUID(); store.set('atlas.guestChats', chats.slice(0, 20)); return; }
  const row = {title: c.title, messages: c.messages, updated_at: new Date().toISOString()};
  const {data, error} = c.id
    ? await sb.from('chats').update(row).eq('id', c.id)
    : await sb.from('chats').insert(row).select('id').single();
  if (error) return add('note', "Couldn't save this chat: " + esc(error.message));
  if (!c.id) c.id = data.id;
}
async function deleteChat(c) {
  if (!confirm(`Delete "${c.title}"? This can't be undone.`)) return;
  if (c.id && !user?.guest) {
    const {error} = await sb.from('chats').delete().eq('id', c.id);
    if (error) return alert("Couldn't delete: " + error.message);
  }
  chats = chats.filter(x => x !== c);
  if (user?.guest) store.set('atlas.guestChats', chats);
  c === cur ? newChat() : renderList();
}

async function turn(text) {
  if (!cur.messages.length) { col.innerHTML = ''; cur.title = text.slice(0, 40); chats.unshift(cur); renderList(); }
  const um = {role: 'user', content: text};
  cur.messages.push(um); show(um);
  const opt = $('model').selectedOptions[0], name = opt.text.split(' · ')[0];
  const box = add('', `${who(name)}<div class="bot note thinking">${mascot({size: 26, bounce: true})}<span>Loading ${esc(name)}…</span></div>`);
  const status = box.querySelector('.thinking span');
  try {
    const M = await loadModel(opt.value);
    const r = await think(M, text, {think: settings.think, maxLen: settings.max, temp: 0.3 + settings.creativity / 100 * 0.9},
      step => { status.textContent = step; });
    const m = {role: 'assistant', model: M.name, content: r.answer, thought: r.thought, secs: r.secs, tokens: r.tokens, tps: r.tps};
    cur.messages.push(m);
    box.innerHTML = `${who(M.name)}${thoughtHtml(m)}<div class="bot"></div>`;
    await typewrite(box.querySelector('.bot'), m.content, settings.speed, () => box.scrollIntoView({block: 'end'}));
    box.insertAdjacentHTML('beforeend', metaHtml(m));
  } catch (e) {
    box.querySelector('.bot').textContent = `Couldn't run ${name}: ${e.message}`;
  }
  await save(cur);
}

// ---- settings ----
const settings = {think: 'medium', speed: 'slow', max: 800, creativity: 40, showThought: true, ...store.get('atlas.settings', {})};
function syncSettings() {
  $('think').value = settings.think; $('speed').value = settings.speed;
  $('max').value = settings.max; $('creativity').value = settings.creativity;
  $('showThought').checked = settings.showThought;
  $('maxv').textContent = settings.max; $('creativityv').textContent = settings.creativity + '%';
  document.body.classList.toggle('hide-thoughts', !settings.showThought);
}
for (const id of ['think', 'speed', 'max', 'creativity', 'showThought']) {
  $(id).oninput = () => {
    settings[id] = id === 'showThought' ? $(id).checked : ['think', 'speed'].includes(id) ? $(id).value : Number($(id).value);
    store.set('atlas.settings', settings);
    syncSettings();
  };
}
$('gear').onclick = () => { const open = $('settings').hidden; $('settings').hidden = !open; $('gear').setAttribute('aria-expanded', open); };
document.addEventListener('click', e => { if (!e.target.closest('#settings, #gear')) { $('settings').hidden = true; $('gear').setAttribute('aria-expanded', false); } });
syncSettings();

// ---- sending ----
$('f').onsubmit = async e => {
  e.preventDefault(); const text = q.value.trim(); if (!text || send.disabled) return;
  if (user?.guest && guestLeft() === 0) {
    const card = add('limit', `${mascot({size: 48})}<div><b>You've used your ${GUEST_LIMIT} free messages.</b><br>Create a free account to keep chatting. It's free forever, and your chats get saved.</div><button class="primary" type="button">Create free account</button>`);
    card.querySelector('button').onclick = toSignup;
    return;
  }
  q.value = ''; q.style.height = 'auto'; send.disabled = true;
  try {
    await turn(text);
    if (user?.guest) { store.set('atlas.guestUsed', store.get('atlas.guestUsed', 0) + 1); updateHint(); }
  } finally { send.disabled = false; q.focus(); }
};
q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('f').requestSubmit(); } };
q.oninput = () => { q.style.height = 'auto'; q.style.height = q.scrollHeight + 'px'; };
$('model').value = store.get('atlas.model', 'puff-5.5');
$('model').onchange = () => store.set('atlas.model', $('model').value);

// ---- cookie notice: we only use essential storage, so this informs rather than asks ----
if (!store.get('atlas.cookieOk', false)) $('cookie').hidden = false;
$('cookieOk').onclick = () => { store.set('atlas.cookieOk', true); $('cookie').hidden = true; };
