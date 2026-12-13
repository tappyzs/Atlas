// Shared look-and-feel for app.js and demo.html: markdown, the code viewer, typing, and the Puff mascot.

export const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

const RUNNABLE = {html: 'Preview', svg: 'Preview', javascript: 'Run', js: 'Run'};

export function md(s) {
  const parts = esc(s).split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 0) out += parts[i].replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
    else if (i % 3 === 2) {
      const lang = parts[i - 1].toLowerCase(), run = RUNNABLE[lang];
      out += `<div class="code"><div class="code-bar"><span>${lang || 'code'}</span><span>` +
        (run ? `<button class="run" type="button">${run}</button>` : '') +
        `<button class="copy" type="button">Copy</button></span></div><pre><code data-lang="${lang}">${parts[i]}</code></pre></div>`;
    }
  }
  return out;
}

// Runs code in a sandboxed frame: no access to this page, your login, or your chats.
function viewerDoc(lang, src) {
  if (lang === 'svg') return `<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fff">${src}</body>`;
  if (lang === 'html') return src;
  const safe = src.replace(/<\/script/gi, '<\\/script');
  return `<body style="margin:10px;font:13px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;color:#222;background:#fff"><script>
const show = (...a) => document.body.append(a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ') + '\\n');
console.log = console.info = console.warn = show;
console.error = (...a) => show('Error:', ...a);
addEventListener('error', e => show('Error: ' + e.message));
addEventListener('unhandledrejection', e => show('Error: ' + (e.reason?.message ?? e.reason)));
<\/script><script type="module">${safe}<\/script></body>`;
}

export function handleCodeClick(e) {
  const btn = e.target.closest('.code-bar button');
  if (!btn) return;
  const box = btn.closest('.code'), code = box.querySelector('code');
  if (btn.classList.contains('copy')) {
    navigator.clipboard.writeText(code.textContent).then(() => { btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1500); });
    return;
  }
  const open = box.querySelector('iframe');
  if (open) { open.remove(); btn.textContent = RUNNABLE[code.dataset.lang]; return; }
  const frame = document.createElement('iframe');
  frame.className = 'viewer' + (code.dataset.lang.startsWith('j') ? ' console' : '');
  frame.title = 'Code preview';
  frame.sandbox = 'allow-scripts allow-modals';
  frame.srcdoc = viewerDoc(code.dataset.lang, code.textContent);
  box.appendChild(frame);
  btn.textContent = 'Close';
}

// Shows text one character at a time, like it's being typed.
const SPEED = {slow: [1, 22], normal: [2, 16], fast: [6, 16]};  // [characters per step, ms per step]
export async function typewrite(el, text, speed, onStep = () => {}) {
  const [n, ms] = SPEED[speed] ?? [text.length || 1, 0];
  for (let i = n; ; i += n) {
    el.innerHTML = md(text.slice(0, i));
    onStep();
    if (i >= text.length) break;
    await new Promise(r => setTimeout(r, ms));
  }
}

// ---- the mascot: a little pixel puff ----
const COLORS = {L: '#b8adff', P: '#8b7bff', D: '#6553e0', W: '#ffffff', E: '#241f45', C: '#ff9ec7', R: '#e63946', T: '#f4f1ff'};
const BODY = [
  '...LL....LL...',
  '..LLLL..LLLL..',
  '.LLPPPLLPPPPP.',
  'PPPPPPPPPPPPPP',
  'PPPWWPPPPWWPPP',
  'PPPWEPPPPWEPPP',
  'PCCPPPPPPPPCCP',
  'PPPPPPEEPPPPPP',
  'DPPPPPPPPPPPPD',
  '.DDPPPPPPPPDD.',
  '..DD..DD..DD..',
];
const HAT = [  // a Santa hat in December
  '..........TT..',
  '.......RRRTT..',
  '.....RRRRR....',
  '...TTTTTTTTT..',
];
export function mascot({size = 48, bounce = false} = {}) {
  const rows = new Date().getMonth() === 11 ? [...HAT, ...BODY] : BODY;
  let rects = '';
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (COLORS[c]) rects += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${COLORS[c]}"/>`; }));
  return `<svg class="mascot${bounce ? ' bounce' : ''}" width="${size}" height="${Math.round(size * rows.length / 14)}" viewBox="0 0 14 ${rows.length}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
