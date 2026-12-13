// Puff's brain: Qwen models in the cloud through Puter (https://puter.com). Atlas needs no API key and pays
// nothing: each person connects their own free Puter account, which covers their messages.
// Used by app.js and demo.html.

export const MODELS = {
  'puff-5.5': {name: 'Puff 5.5', id: 'qwen3.8-flash', base: 'Qwen 3.8 Flash', context: 991000, note: 'Smartest'},
  'puff-2.3': {name: 'Puff 2.3', id: 'qwen4-35b-a3b', base: 'Qwen 4 35B', context: 1000000, note: 'Fast'},
  'puff-1.0': {name: 'Puff 1.0', id: 'qwen3.7-flash', base: 'Qwen 3.7 Flash', context: 991000, note: 'Fastest'},
};

const SYSTEM = `You are Puff, the AI assistant inside Atlas, made by tappyzs (github.com/tappyzs/Atlas). You run on a Qwen model with Atlas's own instructions.

How you work:
- Work out what the person actually needs, even with typos, slang, all caps or one-word messages. If it's really unclear, ask one short question.
- Be warm, direct and concise. Reply in the person's language. No filler, no lectures.
- Use Markdown. Put code in fenced blocks with the language, like \`\`\`python or \`\`\`javascript.
- When asked to draw or make an image, logo, icon or picture: draw it with code in one \`\`\`svg block (with a viewBox, clean shapes and nice colors), then add one short line about it. The app has a Preview button that shows it. For something interactive, use one self-contained \`\`\`html block.
- For code: give complete, working code, then briefly explain how it works.
- Be honest: if you don't know something or can't do it (you can't browse the web or open links), say so.
- Stay friendly and safe: briefly decline harmful requests and offer something useful instead. Don't lecture people for casual swearing.`;

let puterP = null;
export function loadPuter() {
  return puterP ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://js.puter.com/v2/';
    s.onload = () => resolve(window.puter);
    s.onerror = () => { puterP = null; reject(new Error("Couldn't reach Puff's brain. Check your connection and try again.")); };
    document.head.appendChild(s);
  });
}
export const isConnected = async () => (await loadPuter()).auth.isSignedIn();
// Must run straight from a click: it opens Puter's sign-in window.
export const connect = async () => (await loadPuter()).auth.signIn();

// onDelta(text, thinking) is called as the answer streams in.
export async function streamChat({model, messages, think = 'medium', maxTokens = 4000, temperature = 0.7, skills = [], signal, onDelta}) {
  const puter = await loadPuter();
  const info = MODELS[model] ?? MODELS['puff-5.5'];
  const system = SYSTEM + (skills.length ? `\n\nThe person installed these skills. Follow them when they apply:\n\n${skills.slice(0, 5).map(s => `## ${s.name}\n${s.content.slice(0, 20000)}`).join('\n\n')}` : '');
  const options = {model: info.id, stream: true, max_tokens: maxTokens, temperature, reasoning_effort: think === 'off' ? 'none' : think, signal};
  const last = messages.at(-1);
  let response;
  if (last.images?.length) {
    // Puter takes an image together with one prompt, so the instructions travel inside that prompt.
    const blob = await (await fetch(last.images[0])).blob();
    const file = new File([blob], 'image.jpg', {type: blob.type || 'image/jpeg'});
    response = await puter.ai.chat(`${system}\n\nThe person sent an image and wrote: ${last.content || 'What is in this image?'}`, file, false, options);
  } else {
    const history = messages.slice(-40).map(({role, content}) => ({role, content}));
    response = await puter.ai.chat([{role: 'system', content: system}, ...history], false, options);
  }
  let text = '', thinking = '', usage = null;
  for await (const part of response) {
    if (part?.type === 'text') text += part.text ?? '';
    else if (part?.type === 'reasoning') thinking += part.reasoning ?? part.text ?? '';
    else if (part?.type === 'usage') usage = part.usage ?? part;
    else if (part?.type === 'error') throw new Error(part.message || 'Puff stopped unexpectedly. Try again.');
    else if (typeof part?.text === 'string') text += part.text;
    onDelta?.(text, thinking);
  }
  return {text, thinking, usage, model: info.id};
}
