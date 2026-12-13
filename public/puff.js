// The Puff engine: loads the from-scratch models (trained by train.py) and runs them in the browser.
// Used by app.js (the chat) and demo.html (the TikTok demo).

const f32 = s => new Float32Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);
const cache = {};
export const loadModel = id => cache[id] ??= fetch(`models/${id}.json`).then(r => {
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
export function spellfix(text, words) {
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

// ---- one attempt at an answer, one character (token) at a time ----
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
  return {text, sure: n > 1 ? sum / (n - 1) : 1, least, cut, tokens: n};
}
// Measured: real answers average 99% sure and never dip below ~66%; gibberish averages ~80% and dips to 30-40%.
const confident = r => r.sure >= 0.95 && r.least >= 0.5;

// ---- thinking: fix spelling, try several answers, keep the one the model is most sure of ----
const THINK = {off: 1, low: 3, medium: 6, high: 12};
export async function think(M, raw, opts, onStep = () => {}) {
  const t0 = performance.now(), words = await wordsP;
  const {fixed, fixes} = spellfix(raw.toLowerCase().replace(/\s+/g, ' ').trim(), words);
  const prompt = 'u: ' + [...fixed].filter(c => M.stoi.has(c) && c !== '~' && c !== '\x03').join('') + '\na: ';
  const pct = x => Math.round(x * 100) + '%';
  const lines = [`Read: "${raw}"`];
  lines.push(fixes.length ? `Fixed spelling: ${fixes.join(', ')}` : 'Spelling looks fine.');
  const done = (answer, tokens = 0, genSecs = 0) => {
    const secs = (performance.now() - t0) / 1000;
    return {answer, thought: lines.join('\n'), secs, tokens, tps: genSecs ? tokens / genSecs : 0};
  };

  // If most of the words are ones I never learned, guessing would just be noise.
  const all = fixed.match(/[a-z]{3,}/g) ?? [], unknown = all.filter(w => !words.has(w));
  if (words.size && all.length && unknown.length / all.length > 1 / 3) {
    lines.push(`Most of these words are new to me (${unknown.join(', ')}), so I won't guess.`);
    return done(OFFTOPIC);
  }

  const n = THINK[opts.think] ?? 1, tries = [], g0 = performance.now();
  let stoppedEarly = false;
  for (let i = 0; i < n; i++) {
    onStep(n > 1 ? `Thinking… idea ${i + 1} of ${n}` : 'Thinking…');
    const r = await attempt(M, prompt, {greedy: i === 0, temp: opts.temp, maxLen: opts.maxLen});
    tries.push(r);
    // Same confident answer twice in a row: more ideas won't change the result.
    if (i > 0 && i < n - 1 && confident(r) && r.text === tries.at(-2).text) { stoppedEarly = true; break; }
  }
  const genSecs = (performance.now() - g0) / 1000, tokens = tries.reduce((a, r) => a + r.tokens, 0);
  const good = tries.filter(confident), top = Math.max(...good.map(r => r.sure));
  const near = good.filter(r => r.sure >= top - 0.01);  // near-ties: pick at random so answers still vary
  const pick = near[Math.floor(Math.random() * near.length)];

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
  return done(pick ? pick.text + (pick.cut ? '…' : '') : FALLBACK, tokens, genSecs);
}
