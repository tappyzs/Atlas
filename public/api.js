// Talks to /api/chat and reads the streamed answer. Used by app.js and demo.html.

export const MODELS = {
  'puff-5.5': {name: 'Puff 5.5', base: 'Qwen 3.8 Flash', context: 991000, note: 'Smartest'},
  'puff-2.3': {name: 'Puff 2.3', base: 'Qwen 4 35B', context: 1000000, note: 'Fast'},
  'puff-1.0': {name: 'Puff 1.0', base: 'Qwen 3.7 Flash', context: 991000, note: 'Fastest'},
};

// onDelta(text, thinking) is called as the answer streams in.
export async function streamChat({token, payload, signal, onDelta}) {
  const res = await fetch('/api/chat', {
    method: 'POST', signal,
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    const err = new Error(e.error || `Something went wrong (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  const left = Number(res.headers.get('X-Messages-Left'));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', text = '', thinking = '', usage = null, firstAt = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let chunk;
      try { chunk = JSON.parse(data); } catch { continue; }
      const d = chunk.choices?.[0]?.delta;
      if (d?.reasoning) thinking += d.reasoning;
      if (d?.content) { text += d.content; firstAt ||= performance.now(); }
      if (chunk.usage) usage = chunk.usage;
      onDelta?.(text, thinking);
    }
  }
  return {text, thinking, usage, left, firstAt};
}
