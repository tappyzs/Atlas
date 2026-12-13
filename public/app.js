import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { MODELS, streamChat, isConnected, connect, loadPuter } from '/api.js';
import { esc, md, mascot, revealer, speakable, handleCodeClick } from '/ui.js';

// Read email-link results before Supabase consumes the URL: a failed link carries an error,
// a password-reset link carries type=recovery.
const linkParams = new URLSearchParams(location.hash.slice(1));
let linkError = linkParams.get('error_description'), resetByLink = linkParams.get('type') === 'recovery';
if (linkError) history.replaceState(null, '', location.pathname + location.search);
const query = new URLSearchParams(location.search);

// The publishable key is meant to be public; row-level security protects everyone's data.
const sb = createClient('https://lsxntdpzcksuhiddmiwj.supabase.co', 'sb_publishable_SfhPdn_yELq1vyRUUkm7vA_MgbINg93');

const $ = id => document.getElementById(id);
// Browser storage for settings; the app still works if the browser blocks it.
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const ICON = {
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  speak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
};

// ================= small helpers =================
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 2600);
}
// A clear confirmation box in the middle of the screen (instead of the browser's own pop-up).
function confirmBox(title, text, ok = 'Delete') {
  const d = $('modal');
  $('modalTitle').textContent = title; $('modalText').textContent = text; $('modalOk').textContent = ok;
  d.showModal();
  return new Promise(resolve => {
    const done = v => { d.close(); resolve(v); };
    $('modalOk').onclick = () => done(true);
    $('modalCancel').onclick = () => done(false);
    d.oncancel = () => resolve(false);
  });
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
const check = ({error}) => { if (error) throw error; };

// ================= accounts =================
const screens = {
  signin: ['Welcome to Atlas', 'Sign in, or try it free without an account.'],
  signup: ['Create your free account', 'Unlimited chats, saved to your account.'],
  verify: ['Check your email', ''],
  forgot: ['Forgot your password?', "No problem: log in with a magic link, or reset it."],
  magic: ['Check your email', ''],
  reset: ['Choose a new password', ''],
  mfa: ['2-step verification', 'Open your authenticator app and type the 6-digit code.'],
  pick: ['Pick a username', 'This is how Atlas will greet you.'],
};
let pendingEmail = '', recovering = false;

function go(name, sub) {
  for (const id in screens) $(id).hidden = id !== name;
  $('authTitle').textContent = screens[name][0];
  $('authSub').textContent = sub ?? screens[name][1];
  say('');
  $(name).querySelector('input:not([type=checkbox])')?.focus();
}
function showAuth(name, sub) { $('app').hidden = true; $('auth').hidden = false; go(name, sub); }
function say(text, isErr = false) { $('msg').textContent = text; $('msg').className = isErr ? 'err' : ''; }
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

const friendly = err => /signups not allowed/i.test(err.message) ? 'No account with that email yet. Create a free account first.'
  : /anonymous sign-ins are disabled/i.test(err.message) ? 'Guest mode is turned off right now. Create a free account instead.'
  : err.message;
// Runs an action with a spinner on its button and shows any error.
async function busy(btn, action, onError = e => say(friendly(e), true)) {
  btn.disabled = true; btn.classList.add('busy'); say('');
  try { await action(); } catch (e) { onError(e); } finally { btn.disabled = false; btn.classList.remove('busy'); }
}
function handle(form, action) {
  $(form).onsubmit = e => { e.preventDefault(); busy(e.submitter ?? $(form).querySelector('.primary'), () => action(Object.fromEntries(new FormData($(form))))); };
}
const codeSentTo = email => `We emailed ${email}. Click the link in it, or type the 6-digit code if the email shows one.`;

// Usernames: the database has the final say (so this can't be bypassed); this mirrors it for instant feedback.
const BANNED = /(f+u+c+k+|f+u+k+|f+c+k+|s+h+i+t+|b+i+t+c+h+|c+u+n+t+|n+i+g+g+|n+i+g+e+r+|f+a+g+|p+o+r+n+|s+e+x+|d+i+c+k+|c+o+c+k+|p+u+s+s+y+|w+h+o+r+e+|s+l+u+t+|n+a+z+i+|h+i+t+l+e+r+|r+a+p+i+s+t+|r+e+t+a+r+d+|k+y+s+|p+e+n+i+s+|v+a+g+i+n+a+|b+o+o+b+|t+w+a+t+|w+a+n+k+|j+i+z+z+|n+u+d+e+|h+o+r+n+y+|a+n+u+s+|d+i+l+d+o+|s+e+m+e+n+|k+i+l+l+y+o+u+r+s+e+l+f+)/;
function usernameProblem(name) {
  if (!/^[a-z0-9_.]{3,20}$/.test(name)) return '3–20 characters: lowercase a–z, 0–9, _ and . only.';
  if (BANNED.test(name.replace(/[0-9]/g, d => 'oizeasgtbg'[d]).replace(/[_.]/g, ''))) return "That username isn't allowed.";
  return '';
}
function liveUsername(input, hint) {
  let timer;
  input.oninput = () => {
    input.value = input.value.toLowerCase().replace(/\s/g, '');
    const name = input.value, problem = usernameProblem(name);
    hint.className = 'hintline' + (problem ? ' bad' : '');
    hint.textContent = problem || 'Checking…';
    clearTimeout(timer);
    if (problem) return;
    timer = setTimeout(async () => {
      const {data} = await sb.rpc('username_available', {name});
      if (input.value !== name) return;
      hint.className = 'hintline ' + (data ? 'good' : 'bad');
      hint.textContent = data ? `✓ ${name} is available` : 'That username is taken.';
    }, 400);
  };
}
liveUsername($('signup').username, $('unameHint'));
liveUsername($('pick').username, $('pickHint'));

handle('signin', async ({email, password}) => {
  const {error} = await sb.auth.signInWithPassword({email, password});
  if (error?.code === 'email_not_confirmed') {
    pendingEmail = email; check(await sb.auth.resend({type: 'signup', email, options: {emailRedirectTo: location.origin}}));
    return go('verify', codeSentTo(email));
  }
  check({error});
});
handle('signup', async ({username, email, password, confirm, weekly}) => {
  username = username.trim().toLowerCase();
  const problem = usernameProblem(username);
  if (problem) throw new Error(problem);
  if (password !== confirm) throw new Error("Passwords don't match.");
  const {data: free} = await sb.rpc('username_available', {name: username});
  if (!free) throw new Error('That username is taken.');
  const {data, error} = await sb.auth.signUp({email, password, options: {data: {username, weekly_updates: !!weekly}, emailRedirectTo: location.origin}});
  check({error});
  if (!data.session) { pendingEmail = email; go('verify', codeSentTo(email)); }
});
handle('verify', async ({code}) => check(await sb.auth.verifyOtp({email: pendingEmail, token: code.trim(), type: 'email'})));
$('verify').code.oninput = e => {
  e.target.value = e.target.value.replace(/\D/g, '');
  if (e.target.value.length === 6) $('verify').requestSubmit();
};
$('resend').onclick = () => busy($('resend'), async () => {
  check(await sb.auth.resend({type: 'signup', email: pendingEmail, options: {emailRedirectTo: location.origin}}));
  say('New email sent.');
});
handle('forgot', async ({email}) => {
  check(await sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin}));
  pendingEmail = email; go('reset', codeSentTo(email));
});
handle('reset', async ({code, password, confirm}) => {
  if (password !== confirm) throw new Error("Passwords don't match.");
  recovering = true;  // a reset code signs you in; don't open the app until the new password is saved
  try {
    if (!resetByLink) check(await sb.auth.verifyOtp({email: pendingEmail, token: code.trim(), type: 'recovery'}));
    check(await sb.auth.updateUser({password}));
  } finally { recovering = false; }
  resetByLink = false;
  $('reset').code.required = true; $('reset').code.closest('label').hidden = false;
  toast('Password changed');
  route((await sb.auth.getSession()).data.session);
});
handle('mfa', async ({code}) => {
  const {data} = await sb.auth.mfa.listFactors();
  const factor = data?.totp?.find(f => f.status === 'verified');
  if (!factor) throw new Error('No authenticator is set up for this account.');
  check(await sb.auth.mfa.challengeAndVerify({factorId: factor.id, code: code.trim()}));
  route((await sb.auth.getSession()).data.session);
});
$('mfa').code.oninput = e => { e.target.value = e.target.value.replace(/\D/g, ''); if (e.target.value.length === 6) $('mfa').requestSubmit(); };
$('mfaCancel').onclick = () => sb.auth.signOut();
handle('pick', async ({username}) => {
  username = username.trim().toLowerCase();
  const problem = usernameProblem(username);
  if (problem) throw new Error(problem);
  const {data: {user: u}} = await sb.auth.getUser();
  const {error} = await sb.from('profiles').insert({id: u.id, username, weekly_updates: !!u.user_metadata?.weekly_updates});
  if (error) throw new Error(error.code === '23505' ? 'That username is taken.' : "That username isn't allowed.");
  user = null;
  enterApp(u);
});

// Magic link: one click in the email logs you in, no code or password needed.
let magicEmail = '';
async function sendMagic(email) {
  check(await sb.auth.signInWithOtp({email, options: {shouldCreateUser: false, emailRedirectTo: location.origin}}));
  magicEmail = email;
  go('magic', `We sent a login link to ${email}. Click it and you're in. You can close this tab.`);
}
document.querySelectorAll('[data-magic]').forEach(b => b.onclick = () => busy(b, async () => {
  const email = b.form.querySelector('[name=email]')?.value.trim() || pendingEmail;
  if (!email) throw new Error('Type your email first.');
  await sendMagic(email);
}));
$('magicResend').onclick = () => busy($('magicResend'), () => sendMagic(magicEmail));
$('guest').onclick = () => busy($('guest'), async () => check(await sb.auth.signInAnonymously()));

// ================= who's signed in =================
let user = null, profile = null, left = null;
const isGuest = () => !!user?.is_anonymous;

sb.auth.onAuthStateChange((_event, session) => {
  if (recovering) return;
  // Supabase advises not to await its own calls inside this callback, so defer.
  setTimeout(() => route(session));
});
async function route(session) {
  $('splash').classList.add('gone');
  setTimeout(() => { $('splash').hidden = true; }, 300);
  if (query.get('share')) return;  // the shared-chat view doesn't need an account
  if (!session) return leaveApp();
  if (resetByLink) return showNewPassword();
  const {data: aal} = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') return showAuth('mfa');
  enterApp(session.user);
}
// A password-reset email link signed you in: ask for the new password before opening the app.
function showNewPassword() {
  $('reset').code.required = false; $('reset').code.closest('label').hidden = true;
  showAuth('reset', 'Your email link worked. Pick a new password.');
}
function leaveApp() {
  user = null; profile = null; chats = []; cur = null;
  showAuth('signin');
  if (linkError) { say(`That email link didn't work (${linkError}). Send a new one.`, true); linkError = null; }
}
async function enterApp(u) {
  if (user?.id === u.id && !$('app').hidden) return;
  user = u;
  profile = null;
  if (!u.is_anonymous) {
    profile = (await sb.from('profiles').select('username, weekly_updates').eq('id', u.id).maybeSingle()).data;
    if (!profile && u.user_metadata?.username) {
      const {data} = await sb.from('profiles').insert({id: u.id, username: u.user_metadata.username, weekly_updates: !!u.user_metadata.weekly_updates})
        .select('username, weekly_updates').single();
      profile = data;
    }
    if (!profile) { user = null; return showAuth('pick'); }
  }
  $('auth').hidden = true; $('app').hidden = false;
  const name = profile?.username ?? 'Guest';
  $('meName').textContent = name;
  $('meSub').textContent = isGuest() ? 'Trying Atlas for free' : u.email;
  $('avatar').textContent = name[0].toUpperCase();
  $('signout').textContent = isGuest() ? 'Create a free account' : 'Sign out';
  $('weeklyRow').hidden = isGuest();
  $('weekly').checked = !!profile?.weekly_updates;
  const {data, error} = await sb.from('chats').select('id,title,messages,shared').order('updated_at', {ascending: false});
  chats = data ?? [];
  const wanted = chats.find(c => c.id === query.get('c'));
  wanted ? openChat(wanted) : newChat();
  if (error) toast("Couldn't load your chats");
  loadSkills();
  refreshMfa();
  updateHint();
  loadPuter().catch(() => {});  // get the AI ready before the first message
}
$('signout').onclick = async () => {
  closeMenu();
  const guest = isGuest();
  await sb.auth.signOut();
  if (guest) go('signup');
};

// ================= chats =================
const col = $('col'), q = $('q'), send = $('send'), list = $('chats');
let chats = [], cur = null, controller = null;

const who = id => `<div class="who">${mascot({size: 22})}<span>${esc(MODELS[id]?.name ?? 'Puff')}</span></div>`;
function add(cls, html) {
  const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html;
  col.appendChild(d); d.scrollIntoView({block: 'end'}); return d;
}
const thoughtHtml = m => m.thinking ? `<details class="thought"><summary>Thought for ${m.thinkSecs ?? '?'}s</summary><div>${esc(m.thinking)}</div></details>` : '';
function actionsHtml(m, i) {
  const u = m.usage;
  const stats = u ? `${fmt(u.out)} tokens · ${Math.round(m.tps ?? 0)} tokens/s · ${(m.secs ?? 0).toFixed(1)}s` : '';
  return `<div class="actions"><button class="icon" data-act="copy" data-i="${i}" aria-label="Copy answer">${ICON.copy}</button>` +
    ('speechSynthesis' in window ? `<button class="icon" data-act="speak" data-i="${i}" aria-label="Read aloud">${ICON.speak}</button>` : '') +
    `<span class="stats">${stats}</span></div>`;
}
function show(m, i) {
  if (m.role === 'user') {
    const imgs = m.images?.length ? `<div class="imgs">${m.images.map(u => `<img src="${esc(u)}" alt="Uploaded image">`).join('')}</div>` : '';
    return add('user', imgs + esc(m.content));
  }
  return add('', `${who(m.model)}${thoughtHtml(m)}<div class="bot">${md(m.content)}</div>${actionsHtml(m, i)}`);
}
const IDEAS = ['Draw a cute cat with code', 'Write a Python calculator', 'Explain recursion simply', 'Make a todo app in HTML'];
function render() {
  col.innerHTML = '';
  $('chatTitle').textContent = cur.title;
  if (!cur.messages.length) {
    const hi = profile ? `Hey ${esc(profile.username)}!` : 'Hey there!';
    const box = add('empty', `${mascot({size: 96})}<h1>${hi} What are we making?</h1><p>Ask anything, write code, or have Puff draw something.</p><div class="ideas">${IDEAS.map(t => `<button type="button">${esc(t)}</button>`).join('')}</div>`);
    box.querySelectorAll('.ideas button').forEach(b => b.onclick = () => { q.value = b.textContent; $('f').requestSubmit(); });
  }
  cur.messages.forEach(show);
  renderList(); updateContext();
  $('unshareBtn').hidden = !cur.shared;
}
function renderList() {
  const term = $('search').value.trim().toLowerCase();
  const shown = chats.filter(c => !term || c.title.toLowerCase().includes(term));
  list.innerHTML = shown.length ? '' : `<div class="empty-list">${term ? 'No chats match.' : 'Your chats will show up here.'}</div>`;
  for (const c of shown) {
    const row = document.createElement('div');
    row.className = 'chat' + (c === cur ? ' on' : '');
    row.innerHTML = `<button class="open">${esc(c.title)}</button><button class="icon del" aria-label="Delete chat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>`;
    row.querySelector('.open').onclick = () => { openChat(c); $('side').classList.remove('open'); };
    row.querySelector('.del').onclick = () => deleteChat(c);
    list.appendChild(row);
  }
}
$('search').oninput = renderList;
function openChat(c) { cur = c; history.replaceState(null, '', '?c=' + c.id); render(); }
function newChat() {
  cur = {id: null, title: 'New chat', messages: [], shared: false};
  history.replaceState(null, '', '/');
  render(); q.focus();
}
$('newChat').onclick = () => { newChat(); $('side').classList.remove('open'); };

async function save(c) {
  const row = {title: c.title, messages: c.messages, updated_at: new Date().toISOString()};
  const {data, error} = c.id
    ? await sb.from('chats').update(row).eq('id', c.id)
    : await sb.from('chats').insert(row).select('id').single();
  if (error) return toast("Couldn't save this chat");
  if (!c.id) { c.id = data.id; if (c === cur) history.replaceState(null, '', '?c=' + c.id); }
}
async function deleteChat(c) {
  if (!await confirmBox('Delete this chat?', `"${c.title}" will be deleted for good. This can't be undone.`)) return;
  if (c.id) {
    const {error} = await sb.from('chats').delete().eq('id', c.id);
    if (error) return toast("Couldn't delete the chat");
  }
  chats = chats.filter(x => x !== c);
  c === cur ? newChat() : renderList();
  toast('Chat deleted');
}

col.addEventListener('click', e => {
  handleCodeClick(e);
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const m = cur.messages[b.dataset.i];
  if (b.dataset.act === 'copy') navigator.clipboard.writeText(m.content).then(() => toast('Copied'));
  if (b.dataset.act === 'speak') {
    if (speechSynthesis.speaking) return speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(speakable(m.content)));
  }
});

// ---- context window and token usage ----
function updateContext() {
  const info = MODELS[$('model').value];
  const replies = cur?.messages.filter(m => m.usage) ?? [];
  const last = replies.at(-1)?.usage;
  const used = last ? last.in + last.out : 0;
  const actual = replies.findLast(m => m.model === $('model').value)?.engine;  // the exact model that answered
  $('ctxModel').textContent = `${info.name} · ${actual ?? info.base}`;
  $('ctxBar').style.width = Math.min(100, used / info.context * 100) + '%';
  $('ctxText').textContent = used ? `${fmt(used)} of ${fmt(info.context)} tokens used (${(used / info.context * 100).toFixed(2)}%)` : `Holds up to ${fmt(info.context)} tokens.`;
  $('ctxTotal').textContent = fmt(replies.reduce((a, m) => a + m.usage.in + m.usage.out, 0));
  $('ctxThink').textContent = fmt(replies.reduce((a, m) => a + (m.usage.think ?? 0), 0));
  $('ctxLeft').textContent = isGuest() ? (left ?? 5) : 'Unlimited';
}

// ---- sending ----
let pending = [];  // images waiting to be sent
function setSending(on) {
  send.innerHTML = on ? ICON.stop : ICON.send;
  send.setAttribute('aria-label', on ? 'Stop' : 'Send');
}
async function turn(text, images) {
  if (!cur.messages.length) { col.innerHTML = ''; cur.title = (text || 'Image').slice(0, 50); chats.unshift(cur); renderList(); $('chatTitle').textContent = cur.title; }
  const um = {role: 'user', content: text, ...(images.length && {images})};
  cur.messages.push(um); show(um);
  const modelId = $('model').value;
  const box = add('', `${who(modelId)}<div class="thinking">${mascot({size: 26, bounce: true})}<span>Thinking…</span></div>`);
  const t0 = performance.now();
  let thought = null, body = null, view = null, thinkSecs = null, gotText = false, latest = '', latestThinking = '';
  const ensure = () => {
    if (body) return;
    box.innerHTML = `${who(modelId)}<details class="thought" hidden><summary>${mascot({size: 16, bounce: true})}Thinking…</summary><div></div></details><div class="bot"></div>`;
    thought = box.querySelector('.thought'); body = box.querySelector('.bot');
    view = revealer(body, settings.speed, () => box.scrollIntoView({block: 'end'}));
  };
  controller = new AbortController();
  setSending(true);
  let r = {text: '', thinking: '', usage: null};
  try {
    r = await streamChat({
      model: modelId, think: settings.think, maxTokens: settings.max, temperature: settings.creativity / 100 * 1.2,
      skills: skills.filter(s => s.enabled).map(({name, content}) => ({name, content})),
      messages: cur.messages.map(({role, content, images}) => ({role, content, images})),
      signal: controller.signal,
      onDelta(t, th) {
        latest = t; latestThinking = th;
        ensure();
        if (th) { thought.hidden = false; thought.querySelector('div').textContent = th; if (!gotText) thought.open = true; }
        if (t && !gotText) {
          gotText = true; thinkSecs = ((performance.now() - t0) / 1000).toFixed(1);
          thought.open = false; thought.querySelector('summary').textContent = `Thought for ${thinkSecs}s`;
        }
        if (t) view.set(t);
      },
    });
  } catch (e) {
    if (e?.name === 'AbortError') r = {text: latest, thinking: latestThinking, usage: null};  // stopped: keep what arrived
    else {
      box.remove();
      const msg = e?.message ?? e?.error?.message ?? String(e);
      add('', `<div class="error">${esc(/insufficient|funds|credit|balance/i.test(msg) ? 'Your free Puter credit has run out, so Puff can\'t answer right now.' : `Puff couldn't answer: ${msg}`)}</div>`);
      return save(cur);
    }
  } finally { controller = null; setSending(false); }
  if (!body) ensure();
  if (!r.text) view.set('*(No answer.)*');
  await view.end();
  // Token counts: from the AI when it reports them, otherwise estimated (about 4 characters per token).
  const secs = (performance.now() - t0) / 1000, u = r.usage ?? {}, est = s => Math.ceil(s.length / 4);
  const usage = {
    in: u.prompt_tokens ?? u.input_tokens ?? est(cur.messages.map(x => x.content).join('')),
    out: u.completion_tokens ?? u.output_tokens ?? est(r.text + r.thinking),
    think: u.completion_tokens_details?.reasoning_tokens ?? u.reasoning_tokens ?? est(r.thinking),
  };
  const m = {role: 'assistant', model: modelId, engine: MODELS[modelId].base, content: r.text || '(No answer.)', ...(r.thinking && {thinking: r.thinking, thinkSecs}), secs, usage, tps: usage.out / secs};
  cur.messages.push(m);
  box.insertAdjacentHTML('beforeend', actionsHtml(m, cur.messages.length - 1));
  updateContext(); updateHint();
  await save(cur);
}
function limitReached() {
  const card = add('limit', `${mascot({size: 48})}<div><b>You've used your 5 free guest messages.</b><br>Create a free account to keep chatting. It's free, and your chats are saved.</div><button class="primary" type="button">Create free account</button>`);
  card.querySelector('button').onclick = $('signout').onclick;
}
// Puff's brain runs on the person's own free Puter account; connecting opens Puter's sign-in window.
function askToConnect() {
  if (col.querySelector('.connect')) return;
  const card = add('limit connect', `${mascot({size: 48})}<div><b>Connect Puff's free brain</b><br>Puff runs on Qwen through Puter. Connect a free Puter account once and you're set. Atlas never sees your Puter password.</div><button class="primary" type="button">Connect for free</button>`);
  card.querySelector('button').onclick = () => busy(card.querySelector('button'), async () => {
    await connect();
    card.remove();
    $('f').requestSubmit();
  }, e => toast(e?.message ?? "Couldn't connect. Try again."));
}

$('f').onsubmit = async e => {
  e.preventDefault();
  if (controller) return controller.abort();  // the send button is a stop button while Puff answers
  const text = q.value.trim(), images = pending;
  if (!text && !images.length) return;
  try {
    if (!await isConnected()) return askToConnect();
  } catch (err) { return toast(err.message); }
  if (isGuest()) {
    const {data, error} = await sb.rpc('use_message');
    if (!error && data < 0) return limitReached();
    if (!error) left = data;
  }
  q.value = ''; q.style.height = 'auto'; pending = []; renderAtts();
  await turn(text, images);
  q.focus();
};
q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('f').requestSubmit(); } };
q.oninput = () => { q.style.height = 'auto'; q.style.height = q.scrollHeight + 'px'; };
function updateHint() {
  if (!isGuest()) { $('hint').textContent = 'Puff can make mistakes. Check important info.'; return; }
  $('hint').innerHTML = `Guest${left !== null ? ` · ${left} free message${left === 1 ? '' : 's'} left` : ' · 5 free messages'} · <button class="link" type="button" id="hintSignup">Create a free account</button>`;
  $('hintSignup').onclick = $('signout').onclick;
}

// ---- images: shrink in the browser, then send with the message ----
async function toDataUrl(file) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 1024 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
async function addImages(files) {
  for (const f of [...files].filter(f => f.type.startsWith('image/'))) {
    if (pending.length >= 4) { toast('Up to 4 images per message'); break; }
    try { pending.push(await toDataUrl(f)); } catch { toast("Couldn't read that image"); }
  }
  renderAtts();
}
function renderAtts() {
  $('atts').hidden = !pending.length;
  $('atts').innerHTML = pending.map((u, i) => `<div class="att"><img src="${u}" alt="Image to send"><button type="button" data-rm="${i}" aria-label="Remove image">×</button></div>`).join('');
}
$('atts').onclick = e => { const i = e.target.dataset.rm; if (i !== undefined) { pending.splice(i, 1); renderAtts(); } };
$('attach').onclick = () => $('file').click();
$('file').onchange = () => { addImages($('file').files); $('file').value = ''; };
q.addEventListener('paste', e => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); addImages(files); } });

// ---- voice: talk instead of typing (where the browser supports it) ----
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Recognition) {
  $('mic').hidden = false;
  let rec = null;
  $('mic').onclick = () => {
    if (rec) return rec.stop();
    rec = new Recognition();
    rec.lang = navigator.language; rec.interimResults = true;
    const before = q.value ? q.value + ' ' : '';
    rec.onresult = e => { q.value = before + [...e.results].map(r => r[0].transcript).join(''); q.oninput(); };
    rec.onerror = e => { if (e.error !== 'aborted') toast("Couldn't hear you: " + e.error); };
    rec.onend = () => { rec = null; $('mic').classList.remove('on'); };
    rec.start(); $('mic').classList.add('on');
  };
}

// ---- share, download, export ----
$('shareBtn').onclick = async () => {
  if (!cur.id) return toast('Send a message first');
  if (isGuest()) return toast('Create a free account to share chats');
  if (!cur.shared) {
    const {error} = await sb.from('chats').update({shared: true}).eq('id', cur.id);
    if (error) return toast("Couldn't share this chat");
    cur.shared = true; $('unshareBtn').hidden = false;
  }
  const link = `${location.origin}/?share=${cur.id}`;
  navigator.clipboard.writeText(link).then(() => toast('Share link copied'), () => prompt('Copy this link:', link));
};
$('unshareBtn').onclick = async () => {
  const {error} = await sb.from('chats').update({shared: false}).eq('id', cur.id);
  if (error) return toast("Couldn't stop sharing");
  cur.shared = false; $('unshareBtn').hidden = true; toast('This chat is private again');
};
const fileName = ext => (cur.title.replace(/[^\w -]+/g, '').trim() || 'atlas-chat').slice(0, 40) + ext;
$('downloadBtn').onclick = () => {
  if (!cur.messages.length) return toast('Nothing to download yet');
  const text = `# ${cur.title}\n\n` + cur.messages.map(m => `**${m.role === 'user' ? 'You' : MODELS[m.model]?.name ?? 'Puff'}:**\n\n${m.content}\n`).join('\n');
  download(fileName('.md'), text, 'text/markdown');
};
$('exportBtn').onclick = () => {
  if (!cur.messages.length) return toast('Nothing to export yet');
  download(fileName('.json'), JSON.stringify({title: cur.title, messages: cur.messages}, null, 2), 'application/json');
};

// ---- skills from GitHub ----
let skills = [];
async function loadSkills() {
  skills = isGuest() ? [] : (await sb.from('skills').select('id,name,source,content,enabled').order('created_at')).data ?? [];
  renderSkills();
}
function renderSkills() {
  $('skillList').innerHTML = skills.length ? '' : `<p class="small">${isGuest() ? 'Create a free account to add skills.' : 'No skills yet.'}</p>`;
  for (const s of skills) {
    const row = document.createElement('div'); row.className = 'skill';
    row.innerHTML = `<input type="checkbox" ${s.enabled ? 'checked' : ''} aria-label="Use this skill"><b title="${esc(s.source)}">${esc(s.name)}</b><button class="icon" aria-label="Remove skill">×</button>`;
    row.querySelector('input').onchange = async e => {
      s.enabled = e.target.checked;
      await sb.from('skills').update({enabled: s.enabled}).eq('id', s.id);
    };
    row.querySelector('button').onclick = async () => {
      if (!await confirmBox('Remove this skill?', `"${s.name}" will be removed.`, 'Remove')) return;
      await sb.from('skills').delete().eq('id', s.id);
      skills = skills.filter(x => x !== s); renderSkills();
    };
    $('skillList').appendChild(row);
  }
}
$('skillAdd').onclick = () => busy($('skillAdd'), async () => {
  if (isGuest()) throw new Error('Create a free account to add skills.');
  const m = $('skillUrl').value.trim().match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(tree|blob)\/(.+))?\/?$/i);
  if (!m) throw new Error('Paste a GitHub link like github.com/user/repo');
  const [, owner, repo, kind, rest] = m, raw = `https://raw.githubusercontent.com/${owner}/${repo}/`;
  const tries = kind === 'blob' ? [raw + rest] : kind === 'tree' ? [`${raw}${rest}/SKILL.md`, `${raw}${rest}/README.md`] : [`${raw}HEAD/SKILL.md`, `${raw}HEAD/README.md`];
  let content = '';
  for (const url of tries) { const res = await fetch(url); if (res.ok) { content = (await res.text()).slice(0, 20000); break; } }
  if (!content.trim()) throw new Error('No SKILL.md or README.md found at that link.');
  const name = (content.match(/^name:\s*(.+)$/m)?.[1] ?? content.match(/^#\s+(.+)$/m)?.[1] ?? repo).trim().slice(0, 80);
  const {data, error} = await sb.from('skills').insert({name, source: $('skillUrl').value.trim(), content}).select('id,name,source,content,enabled').single();
  check({error});
  skills.push(data); renderSkills(); $('skillUrl').value = '';
  toast(`Added skill: ${name}`);
}, e => toast(e.message));

// ---- security: 2-step verification and password ----
let factor = null, pendingFactor = null;
async function refreshMfa() {
  $('mfaBox').hidden = $('changePw').hidden = isGuest();
  if (isGuest()) return;
  const {data} = await sb.auth.mfa.listFactors();
  factor = data?.totp?.find(f => f.status === 'verified') ?? null;
  $('mfaStatus').textContent = factor ? '✅ 2-step verification is on.' : 'Protect your account with a code from an authenticator app.';
  $('mfaBtn').textContent = factor ? 'Turn off 2-step verification' : 'Turn on 2-step verification';
  $('mfaSetup').hidden = true;
}
$('mfaBtn').onclick = () => busy($('mfaBtn'), async () => {
  if (factor) {
    if (!await confirmBox('Turn off 2-step verification?', 'Signing in will only need your password again.', 'Turn off')) return;
    check(await sb.auth.mfa.unenroll({factorId: factor.id}));
    toast('2-step verification is off');
    return refreshMfa();
  }
  const {data} = await sb.auth.mfa.listFactors();
  for (const f of data?.all ?? []) if (f.status === 'unverified') await sb.auth.mfa.unenroll({factorId: f.id});  // clear unfinished setups
  const {data: en, error} = await sb.auth.mfa.enroll({factorType: 'totp', friendlyName: 'Atlas ' + new Date().toISOString().slice(0, 10)});
  check({error});
  pendingFactor = en.id;
  $('mfaQr').src = en.totp.qr_code; $('mfaSecret').textContent = en.totp.secret;
  $('mfaSetup').hidden = false; $('mfaCode').focus();
}, e => toast(e.message));
$('mfaVerify').onclick = () => busy($('mfaVerify'), async () => {
  check(await sb.auth.mfa.challengeAndVerify({factorId: pendingFactor, code: $('mfaCode').value.trim()}));
  $('mfaCode').value = '';
  toast('2-step verification is on');
  refreshMfa();
}, e => toast(e.message));
$('changePw').onclick = () => busy($('changePw'), async () => {
  check(await sb.auth.resetPasswordForEmail(user.email, {redirectTo: location.origin}));
  toast('Check your email for the reset link');
}, e => toast(e.message));

// ---- settings ----
const settings = {think: 'medium', speed: 'normal', max: 4000, creativity: 55, showThought: true, ...store.get('atlas.settings2', {})};
function syncSettings() {
  $('think').value = settings.think; $('speed').value = settings.speed;
  $('max').value = settings.max; $('creativity').value = settings.creativity;
  $('showThought').checked = settings.showThought;
  $('maxv').textContent = settings.max.toLocaleString(); $('creativityv').textContent = settings.creativity + '%';
  document.body.classList.toggle('hide-thoughts', !settings.showThought);
}
for (const id of ['think', 'speed', 'max', 'creativity', 'showThought']) {
  $(id).oninput = () => {
    settings[id] = id === 'showThought' ? $(id).checked : ['think', 'speed'].includes(id) ? $(id).value : Number($(id).value);
    store.set('atlas.settings2', settings);
    syncSettings();
  };
}
$('weekly').onchange = async () => {
  const {error} = await sb.from('profiles').update({weekly_updates: $('weekly').checked}).eq('id', user.id);
  toast(error ? "Couldn't save that" : $('weekly').checked ? "You'll get weekly updates" : 'Weekly updates turned off');
};
syncSettings();
$('model').innerHTML = Object.entries(MODELS).map(([id, m]) => `<option value="${id}">${m.name} · ${m.note}</option>`).join('');
$('model').value = MODELS[store.get('atlas.model')] ? store.get('atlas.model') : 'puff-5.5';
$('model').onchange = () => { store.set('atlas.model', $('model').value); updateContext(); };

// ---- panels and menus ----
function setPanel(open) { $('panel').hidden = !open; $('togglePanel').setAttribute('aria-expanded', open); store.set('atlas.panel', open); }
setPanel(store.get('atlas.panel', innerWidth > 1100));
$('togglePanel').onclick = () => setPanel($('panel').hidden);
$('closePanel').onclick = () => setPanel(false);
$('openSide').onclick = () => $('side').classList.add('open');
$('closeSide').onclick = () => $('side').classList.remove('open');
const closeMenu = () => { $('userMenu').hidden = true; $('meBtn').setAttribute('aria-expanded', false); };
$('meBtn').onclick = e => { e.stopPropagation(); const open = $('userMenu').hidden; $('userMenu').hidden = !open; $('meBtn').setAttribute('aria-expanded', open); };
document.addEventListener('click', e => { if (!e.target.closest('#userMenu')) closeMenu(); });
$('menuSettings').onclick = () => { closeMenu(); setPanel(true); $('side').classList.remove('open'); };

$('splashMascot').innerHTML = mascot({size: 80, bounce: true});
$('authMascot').innerHTML = mascot({size: 72});
$('brandMascot').innerHTML = mascot({size: 28});

// ---- cookie notice ----
if (!store.get('atlas.cookieOk', false)) $('cookie').hidden = false;
$('cookieOk').onclick = () => { store.set('atlas.cookieOk', true); $('cookie').hidden = true; };

// ---- shared chat links: read-only, no account needed ----
if (query.get('share')) {
  document.body.classList.add('shared');
  const {data} = await sb.from('chats').select('title,messages').eq('id', query.get('share')).eq('shared', true).maybeSingle();
  $('splash').hidden = true; $('auth').hidden = true; $('app').hidden = false; $('sharedBanner').hidden = false;
  cur = data ?? {title: 'Chat not found', messages: []};
  $('chatTitle').textContent = cur.title;
  col.innerHTML = '';
  if (!data) add('empty', `${mascot({size: 96})}<h1>This chat isn't shared</h1><p>The link may be wrong, or the owner stopped sharing it.</p>`);
  cur.messages.forEach(show);
}
