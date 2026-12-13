// Atlas chat API (a Vercel Function): checks the login, applies the message limit, then streams an
// answer from Groq's free API (a Qwen model for Puff 5.5) with Atlas's own instructions and the user's skills.
// Needs one setting in Vercel: GROQ_API_KEY (free, no card: console.groq.com).
const SUPABASE_URL = 'https://lsxntdpzcksuhiddmiwj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_SfhPdn_yELq1vyRUUkm7vA_MgbINg93';  // public by design
const GROQ = 'https://api.groq.com/openai/v1';
const SYSTEM = `You are Puff, the AI assistant inside Atlas, made by tappyzs (github.com/tappyzs/Atlas). You run on an open model (mostly Qwen) with Atlas's own instructions.

How you work:
- Work out what the person actually needs, even with typos, slang, all caps or one-word messages. If it's really unclear, ask one short question.
- Be warm, direct and concise. Reply in the person's language. No filler, no lectures.
- Use Markdown. Put code in fenced blocks with the language, like \`\`\`python or \`\`\`javascript.
- When asked to draw or make an image, logo, icon or picture: draw it with code in one \`\`\`svg block (with a viewBox, clean shapes and nice colors), then add one short line about it. The app has a Preview button that shows it. For something interactive, use one self-contained \`\`\`html block.
- For code: give complete, working code, then briefly explain how it works.
- Be honest: if you don't know something or can't do it (you can't browse the web or open links), say so.
- Stay friendly and safe: briefly decline harmful requests and offer something useful instead. Don't lecture people for casual swearing.`;

const json = (body, status, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
const clamp = (v, lo, hi, d) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

// Only plain user/assistant text and a few small images from the latest messages go to the model.
function cleanMessages(list) {
  if (!Array.isArray(list)) return [];
  const msgs = list.slice(-40).filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string');
  let imageTurns = 0;
  return msgs.reverse().map(m => {
    const text = m.content.slice(0, 30000);
    const images = m.role === 'user' && Array.isArray(m.images) && imageTurns < 1
      ? m.images.filter(u => typeof u === 'string' && u.length < 2_000_000 && IMAGE.test(u)).slice(0, 4) : [];
    if (!images.length) return {role: m.role, content: text};
    imageTurns++;
    return {role: 'user', content: [{type: 'text', text: text || 'What is in this image?'}, ...images.map(url => ({type: 'image_url', image_url: {url}}))]};
  }).reverse();
}

// Groq's model list changes often, so pick from what it offers right now (cached while this server is warm).
let catalog = null;
async function pickModel(key, puff, hasImages) {
  if (!catalog) {
    const r = await fetch(`${GROQ}/models`, {headers: {Authorization: `Bearer ${key}`}});
    if (!r.ok) throw new Error(`model list ${r.status}`);
    catalog = (await r.json()).data.map(m => m.id);
  }
  const find = re => catalog.find(id => re.test(id));
  if (hasImages) return find(/llama-4-scout|llama-4-maverick|vision|-vl/i);
  const qwen = catalog.filter(id => /qwen/i.test(id) && !/guard|tts|whisper/i.test(id)).sort().at(-1);
  return {'puff-5.5': qwen, 'puff-2.3': find(/gpt-oss-20b/), 'puff-1.0': find(/llama-3\.1-8b-instant/)}[puff] ?? qwen ?? find(/llama-3\.3-70b/);
}
// Thinking controls differ per model family.
function thinking(model, think) {
  if (/qwen3/i.test(model)) return {reasoning_format: 'parsed', reasoning_effort: think === 'off' ? 'none' : 'default'};
  if (/gpt-oss/i.test(model)) return {include_reasoning: true, reasoning_effort: think === 'off' ? 'low' : think};
  return {};
}

export async function POST(request) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return json({error: "Puff's brain isn't connected yet. The site owner needs to add GROQ_API_KEY in Vercel."}, 503);
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({error: 'Please sign in first.'}, 401);
  const sb = {Authorization: auth, apikey: SUPABASE_KEY, 'Content-Type': 'application/json'};

  const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, {headers: sb});
  if (!who.ok) return json({error: 'Your login expired. Please sign in again.'}, 401);

  let body;
  try { body = await request.json(); } catch { return json({error: 'Bad request.'}, 400); }
  const messages = cleanMessages(body.messages);
  if (!messages.length || messages.at(-1).role !== 'user') return json({error: 'Send a message first.'}, 400);
  const hasImages = Array.isArray(messages.at(-1).content);

  let model;
  try { model = await pickModel(key, body.model, hasImages); } catch { return json({error: "Puff's brain couldn't be reached. Try again in a moment."}, 502); }
  if (!model) return json({error: hasImages ? "Reading images isn't available on the free AI right now. Try without the image." : 'No AI model is available right now.'}, 503);

  // The database counts the message and applies this user's limit.
  const counted = await fetch(`${SUPABASE_URL}/rest/v1/rpc/use_message`, {method: 'POST', headers: sb, body: '{}'});
  if (!counted.ok) return json({error: "Couldn't check your message limit. Try again."}, 500);
  const left = await counted.json();
  if (left < 0) return json({error: 'limit'}, 429);

  const skills = (Array.isArray(body.skills) ? body.skills : []).slice(0, 5)
    .map(s => `## ${String(s?.name ?? 'Skill').slice(0, 80)}\n${String(s?.content ?? '').slice(0, 20000)}`).join('\n\n');
  const think = ['off', 'low', 'medium', 'high'].includes(body.think) ? body.think : 'medium';
  const request_ = extra => fetch(`${GROQ}/chat/completions`, {
    method: 'POST',
    headers: {Authorization: `Bearer ${key}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      model,
      messages: [{role: 'system', content: SYSTEM + (skills ? `\n\nThe person installed these skills. Follow them when they apply:\n\n${skills}` : '')}, ...messages],
      stream: true,
      stream_options: {include_usage: true},
      max_completion_tokens: clamp(body.maxTokens, 256, 8000, 4000),
      temperature: clamp(body.temperature, 0, 1.5, 0.7),
      ...extra,
    }),
  });
  let answer = await request_(thinking(model, think));
  if (answer.status === 400) answer = await request_({});  // a model that rejects the thinking options: ask plainly
  if (!answer.ok) {
    const detail = (await answer.text()).slice(0, 500);
    console.error('Groq error', answer.status, model, detail);
    const busy = answer.status === 429;
    return json({error: busy ? 'Puff is very busy right now (free AI limit). Try again in a minute.' : `Puff couldn't answer right now (AI error ${answer.status}).`}, busy ? 503 : 502);
  }
  return new Response(answer.body, {headers: {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Messages-Left': String(left), 'X-Model': model}});
}
