"""The Puff models: character-level neural networks trained from scratch with numpy only.
No ML libraries: the forward pass, backpropagation and the Adam optimizer are all written below.
Run: python train.py              -> trains every model into public/models/
     python train.py puff-2.3     -> trains one model
     python train.py --check      -> verifies the hand-written gradients against numerical ones
"""
import base64, json, random, string, sys, time
from pathlib import Path
import numpy as np
from data import FALLBACK, TIERS, known_words

PAD, END = "~", "\x03"  # padding before a conversation; marks the end of an answer

# Bigger = sees more characters, has more layers, and learns more topics.
MODELS = {
    "puff-1.0": dict(name="Puff 1.0", ctx=32, emb=16, hidden=[128], tier=1, dialogues=6000, steps=15000),
    # More dialogues cost no extra time (steps do) and give every phrasing enough examples.
    "puff-2.3": dict(name="Puff 2.3", ctx=64, emb=16, hidden=[320], tier=2, dialogues=50000, steps=30000),
    "puff-5.5": dict(name="Puff 5.5", ctx=128, emb=16, hidden=[768, 384], tier=3, dialogues=80000, steps=36000),
}


def typo(q, rnd):
    """Teach the model that misspelled questions mean the same thing."""
    for _ in range(rnd.choice([1, 1, 2])):
        if len(q) < 3: break
        i = rnd.randrange(len(q) - 1)
        q = rnd.choice([q[:i] + q[i + 1:], q[:i] + q[i] + q[i:], q[:i] + q[i + 1] + q[i] + q[i + 2:],
                        q[:i] + rnd.choice(string.ascii_lowercase) + q[i + 1:]])
    return q


def corpus(intents, n, seed=0):
    rnd = random.Random(seed)
    out = []
    # No random-gibberish examples: they made short real messages like "hey" look like nonsense.
    # The app catches unknown words itself and fixes typos before the model sees them.
    for _ in range(n):
        qs, answers = rnd.choice(intents)
        q, a = rnd.choice(qs), rnd.choice(answers)
        if len(q) >= 6 and rnd.random() < 0.15: q = typo(q, rnd)
        q = rnd.choice(["", "", "", "please ", "can you ", "pls "]) + q + rnd.choice(["", "", "?", "!", " please"])
        out.append((f"u: {q}\na: ", a + END))
    return out


def encode(dialogues, stoi, ctx):
    """One long array; each dialogue starts with ctx pads so windows never mix dialogues.
    Returns the array and the positions of answer characters (we only learn to write answers)."""
    data, targets = [], []
    for q, a in dialogues:
        start = len(data) + ctx + len(q)
        data += [stoi[PAD]] * ctx + [stoi[c] for c in q + a]
        targets += range(start, start + len(a))
    return np.array(data, dtype=np.int32), np.array(targets)


def init(dims, V, emb, rng, dtype=np.float32):
    p = {"C": rng.normal(0, 1, (V, emb))}
    for l in range(len(dims) - 1):
        p[f"W{l}"] = rng.normal(0, 1, (dims[l], dims[l + 1])) / np.sqrt(dims[l])
        p[f"b{l}"] = np.zeros(dims[l + 1])
    p[f"W{len(dims) - 2}"] *= 0.1  # small output layer = calm start
    return {k: v.astype(dtype) for k, v in p.items()}


def forward(p, X, L):
    acts = [p["C"][X].reshape(len(X), -1)]
    for l in range(L):
        z = acts[-1] @ p[f"W{l}"] + p[f"b{l}"]
        acts.append(np.tanh(z) if l < L - 1 else z)
    return acts


def loss_and_grads(p, X, Y, L):
    """Forward through tanh layers to a softmax, then the chain rule by hand, layer by layer."""
    B = len(X)
    acts = forward(p, X, L)
    logits = acts[-1]
    probs = np.exp(logits - logits.max(1, keepdims=True)); probs /= probs.sum(1, keepdims=True)
    loss = -np.log(probs[np.arange(B), Y]).mean()
    d = probs; d[np.arange(B), Y] -= 1; d /= B   # d loss / d logits
    g = {}
    for l in reversed(range(L)):
        g[f"W{l}"] = acts[l].T @ d; g[f"b{l}"] = d.sum(0)
        d = d @ p[f"W{l}"].T
        if l > 0: d *= 1 - acts[l] ** 2          # back through tanh
    g["C"] = np.zeros_like(p["C"])
    np.add.at(g["C"], X, d.reshape(B, X.shape[1], -1))  # into each character's embedding
    return loss, g


def generate(p, cfg, vocab, stoi, text, rng=np.random.default_rng()):
    """Same decoding as the browser (public/app.js): sample the first character, then the most likely one;
    if the model was mostly guessing, return the fallback."""
    L = len(cfg["hidden"]) + 1
    s = [stoi[PAD]] * cfg["ctx"] + [stoi[c] for c in f"u: {text}\na: " if c in stoi and c not in PAD + END]
    out, sure = "", []
    while len(out) < 800:
        logits = forward(p, np.array([s[-cfg["ctx"]:]]), L)[-1][0]
        pr = np.exp(logits - logits.max()); pr /= pr.sum()
        if not sure and not out:
            w = pr ** 1.5; k = rng.choice(len(vocab), p=w / w.sum()); sure.append(None)
        else:
            k = int(pr.argmax()); sure.append(pr[k])
        if vocab[k] == END: break
        out += vocab[k]; s.append(k)
    rest = sure[1:]
    return FALLBACK[0] if rest and (np.mean(rest) < 0.95 or min(rest) < 0.5) else out


def gradcheck():
    rng = np.random.default_rng(1)
    ctx, emb, V = 4, 3, 7
    p = init([ctx * emb, 8, 6, V], V, emb, rng, np.float64)
    X, Y = rng.integers(0, V, (5, ctx)), rng.integers(0, V, 5)
    _, g = loss_and_grads(p, X, Y, 3)
    for k in p:
        for _ in range(5):
            i = tuple(rng.integers(0, s) for s in p[k].shape)
            old = p[k][i]
            p[k][i] = old + 1e-6; lp, _ = loss_and_grads(p, X, Y, 3)
            p[k][i] = old - 1e-6; lm, _ = loss_and_grads(p, X, Y, 3)
            p[k][i] = old
            num = (lp - lm) / 2e-6
            assert abs(num - g[k][i]) < 1e-6 + 1e-4 * abs(num), (k, num, g[k][i])
    print("gradcheck ok")


def train(mid, B=128):
    cfg = MODELS[mid]
    t0 = time.time()
    ctx, emb = cfg["ctx"], cfg["emb"]
    rough = corpus(TIERS[cfg["tier"]], cfg["dialogues"])
    # The vocab is needed to count params, so include what {name} and {params} will expand to.
    vocab = sorted(set("".join(q + a for q, a in rough)) | set(cfg["name"] + "0123456789,") | {PAD, END})
    dims = [ctx * emb, *cfg["hidden"], len(vocab)]
    rng = np.random.default_rng(0)
    p = init(dims, len(vocab), emb, rng)
    n_params = sum(x.size for x in p.values())
    fill = lambda s: s.replace("{name}", cfg["name"]).replace("{params}", f"{n_params:,}")
    dialogues = [(q, fill(a)) for q, a in rough]
    stoi = {c: i for i, c in enumerate(vocab)}
    data, targets = encode(dialogues, stoi, ctx)
    print(f"{cfg['name']}: {n_params:,} parameters, {len(targets):,} answer characters")
    L, window = len(dims) - 1, np.arange(-ctx, 0)
    m = {k: np.zeros_like(v) for k, v in p.items()}; v = {k: np.zeros_like(x) for k, x in p.items()}
    steps = cfg["steps"]
    for t in range(1, steps + 1):
        pos = targets[rng.integers(0, len(targets), B)]
        loss, g = loss_and_grads(p, data[pos[:, None] + window], data[pos], L)
        lr = 2e-3 if t < steps * 0.7 else 2e-4
        for k in p:  # Adam
            m[k] = 0.9 * m[k] + 0.1 * g[k]; v[k] = 0.999 * v[k] + 0.001 * g[k] ** 2
            p[k] -= lr * (m[k] / (1 - 0.9 ** t)) / (np.sqrt(v[k] / (1 - 0.999 ** t)) + 1e-8)
        if t % (steps // 10) == 0:
            print(f"  step {t:>6}  loss {loss:.3f}  ({time.time() - t0:.0f}s)", flush=True)
    for q in ["hey", "who are you", "creeate a jok", "write fizzbuzz", "asdkjh qwe"]:
        print(f"  {q!r} -> {generate(p, cfg, vocab, stoi, q)!r}")
    b64 = lambda a: base64.b64encode(a.astype("<f4").tobytes()).decode()
    out = Path(__file__).parent / "public" / "models" / f"{mid}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"id": mid, "name": cfg["name"], "vocab": vocab, "ctx": ctx, "emb": emb, "dims": dims,
                               "params": int(n_params), "C": b64(p["C"]),
                               "W": [b64(p[f"W{l}"]) for l in range(L)], "b": [b64(p[f"b{l}"]) for l in range(L)]}))
    print(f"  wrote {out.name} ({out.stat().st_size // 1024} KB) in {time.time() - t0:.0f}s", flush=True)


def write_words():
    out = Path(__file__).parent / "public" / "models" / "words.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(known_words()))
    print(f"wrote {out.name} ({len(known_words())} words for spelling fixes)")


if __name__ == "__main__":
    if "--check" in sys.argv:
        gradcheck()
    elif "--words" in sys.argv:
        write_words()
    else:
        write_words()
        for mid in [a for a in sys.argv[1:] if a in MODELS] or MODELS:
            train(mid)
