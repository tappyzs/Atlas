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

// Shows a streamed answer a few characters per frame, like typing, even when it arrives in big chunks.
export function revealer(el, speed, onStep = () => {}) {
  const step = {slow: 1, normal: 3, fast: 8}[speed] ?? Infinity;
  let target = '', shown = 0, done = false, raf = 0, resolve;
  const finished = new Promise(r => { resolve = r; });
  const tick = () => {
    shown = Math.min(target.length, shown + step);
    el.innerHTML = md(target.slice(0, shown));
    onStep();
    if (shown < target.length) { raf = requestAnimationFrame(tick); return; }
    raf = 0;
    if (done) resolve();
  };
  return {
    set(text) { target = text; if (!raf) raf = requestAnimationFrame(tick); },
    end() { done = true; if (!raf) raf = requestAnimationFrame(tick); return finished; },
  };
}

// Text for reading aloud: no code, no Markdown symbols.
export const speakable = s => s.replace(/```[\s\S]*?(```|$)/g, ' (code) ').replace(/[*#`>_|]/g, '').replace(/\s+/g, ' ').trim();

// ---- the mascot: Puff, a round little cloud looking right at you ----
export const COLORS = {L: '#c4bbff', P: '#8b7bff', D: '#6a58e6', W: '#ffffff', E: '#1e1a3c', C: '#ff9ec7', R: '#e63946', T: '#f4f1ff'};
export const BODY = [
  '....LLLLLL....',
  '..LLLLLLLLLL..',
  '.LLLPPPPPPLLL.',
  '.LPPPPPPPPPPL.',
  'PPPWEPPPPWEPPP',
  'PPPEEPPPPEEPPP',
  'PCCPPPPPPPPCCP',
  'PPPPPEPPEPPPPP',
  'PPPPPPEEPPPPPP',
  '.PPPPPPPPPPPP.',
  '..DPPPPPPPPD..',
  '...DD....DD...',
];
const HAT = [  // a Santa hat in December
  '..........TT..',
  '.......RRRTT..',
  '.....RRRRRR...',
  '...TTTTTTTTT..',
];
export function mascot({size = 48, bounce = false} = {}) {
  const rows = new Date().getMonth() === 11 ? [...HAT, ...BODY] : BODY;
  let rects = '';
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (COLORS[c]) rects += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${COLORS[c]}"/>`; }));
  return `<svg class="mascot${bounce ? ' bounce' : ''}" width="${size}" height="${Math.round(size * rows.length / 14)}" viewBox="0 0 14 ${rows.length}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
