"""Atlas Tiny: a character-level neural network trained from scratch with numpy only.
No ML libraries: the forward pass, backpropagation and the Adam optimizer are all written below.
Run: python train.py          -> trains and writes public/tiny.json (the browser runs it from there)
     python train.py --check  -> verifies the hand-written gradients against numerical ones
"""
import base64, json, random, sys
from pathlib import Path
import numpy as np

CTX, EMB, HID = 32, 16, 256  # sees the last 32 characters; 16-dim char embeddings; 256 hidden units
PAD = "~"

# The training data: (ways a user might say it, ways Atlas answers). Edit these to change its personality.
INTENTS = [
    (["hey", "hi", "hello", "hii", "heyy", "yo", "sup", "hey there", "hello there", "hi atlas", "hey atlas", "good morning", "good evening", "hiya"],
     ["Hey! How can I help you today?", "Hi! What are we building today?", "Hello! What can I do for you?"]),
    (["how are you", "how r u", "hows it going", "how are you doing", "you good", "whats up", "wassup"],
     ["I'm doing great, thanks for asking! How about you?", "All good here. What's on your mind?"]),
    (["what is your name", "whats your name", "who are you", "what are you", "your name", "introduce yourself"],
     ["I'm Atlas Tiny, a small neural network trained from scratch.", "I'm Atlas Tiny! A little brain made of numbers, trained from nothing."]),
    (["who made you", "who created you", "who built you", "who trained you", "where do you come from"],
     ["I was built from scratch in numpy. No AI libraries, just math.", "I was trained from nothing on this computer, one character at a time."]),
    (["how do you work", "how were you trained", "how big are you", "how smart are you", "are you smart"],
     ["I read the last 32 characters and guess the next one, again and again. That's all I do!", "I have about 150 thousand numbers inside me. A big AI has billions."]),
    (["are you claude", "are you chatgpt", "are you an ai", "are you real", "are you human", "are you a robot"],
     ["I'm an AI, but a tiny one. Switch to the Qwen brain for harder questions.", "I'm a tiny AI, not a human. Pretty cool, right?"]),
    (["can you code", "write code", "help me code", "write a python script", "fix my code", "make me a website", "build an app"],
     ["I'm too small to write real code. Switch the brain to Qwen3 for coding help.", "Coding is too hard for my tiny brain. Pick Qwen3 in the menu for that!"]),
    (["what can you do", "help", "what do you do", "what are you for"],
     ["I can chat a little. For coding, files and real answers, switch to the Qwen3 brain.", "Small talk is my thing. Qwen3 handles the hard stuff."]),
    (["what is python", "tell me about python"],
     ["Python is a popular programming language. It's easy to read and great for beginners."]),
    (["what is javascript", "what is js", "tell me about javascript"],
     ["JavaScript is the language of the web. It runs in every browser."]),
    (["what is html", "what is css"],
     ["HTML describes the structure of web pages, and CSS makes them look good."]),
    (["what is ai", "what is machine learning", "what is a neural network", "what is an llm"],
     ["A neural network is a pile of numbers that gets nudged until it makes good guesses. I'm one!", "AI is software that learns patterns from examples instead of following hand-written rules."]),
    (["tell me a joke", "say something funny", "make me laugh", "joke", "another joke"],
     ["Why do programmers prefer dark mode? Because light attracts bugs!", "I would tell you a UDP joke, but you might not get it.", "There are 10 kinds of people: those who know binary and those who don't."]),
    (["thanks", "thank you", "thx", "ty", "tysm", "thank you so much"],
     ["You're welcome!", "Anytime!", "Happy to help!"]),
    (["bye", "goodbye", "see you", "cya", "gn", "good night", "later"],
     ["Bye! Come back anytime.", "See you later!", "Good night!"]),
    (["i love you", "you are cool", "you are awesome", "you are the best", "good job", "nice work"],
     ["Aw, thank you! That made my day.", "Thanks! You're pretty awesome too."]),
    (["you suck", "you are dumb", "you are stupid", "you are bad", "that makes no sense"],
     ["Hey, I'm only 150 thousand parameters! Try the Qwen brain for smarter answers.", "Fair. I'm still learning. Qwen3 is much smarter than me."]),
    (["what is the meaning of life", "why are we here"],
     ["42. At least, that's what I've heard."]),
    (["what time is it", "whats the weather", "what day is it", "what is the date"],
     ["I can't see clocks or the sky. I only know what I was trained on."]),
    (["what is your favorite color", "favorite color"],
     ["Purple, like my cube icon!"]),
    (["what is your favorite food", "are you hungry", "what do you eat"],
     ["Electricity. Delicious, but hard to share."]),
    (["ok", "okay", "cool", "nice", "lol", "haha", "lmao", "wow"],
     ["Ha! Anything else I can help with?", "Glad you like it. What's next?"]),
    (["yes", "no", "maybe", "idk", "i dont know"],
     ["Got it. What would you like to do next?", "No problem. Ask me anything!"]),
    (["what is 2 + 2", "what is 2+2"], ["4!"]),
    (["what is 1 + 1", "what is 1+1"], ["2!"]),
    (["what is 10 + 10", "what is 10+10"], ["20!"]),
]


def corpus(n=6000, seed=0):
    rnd = random.Random(seed)
    out = []
    for _ in range(n):
        qs, answers = rnd.choice(INTENTS)
        out.append(f"u: {rnd.choice(qs)}{rnd.choice(['', '', '?', '!'])}\na: {rnd.choice(answers)}\n")
    return out


def dataset(texts, stoi):
    X, Y = [], []
    for t in texts:
        ids = [stoi[c] for c in t]
        padded = [stoi[PAD]] * CTX + ids
        for i in range(len(ids)):
            X.append(padded[i:i + CTX]); Y.append(ids[i])
    return np.array(X), np.array(Y)


def init(V, rng, dtype=np.float32):
    return {k: v.astype(dtype) for k, v in {
        "C": rng.normal(0, 1, (V, EMB)),
        "W1": rng.normal(0, 1, (CTX * EMB, HID)) / np.sqrt(CTX * EMB),
        "b1": np.zeros(HID),
        "W2": rng.normal(0, 1, (HID, V)) * 0.01,
        "b2": np.zeros(V)}.items()}


def loss_and_grads(p, X, Y):
    """Forward: embed chars -> tanh hidden layer -> softmax. Backward: the chain rule, by hand."""
    B = len(X)
    x = p["C"][X].reshape(B, -1)
    h = np.tanh(x @ p["W1"] + p["b1"])
    logits = h @ p["W2"] + p["b2"]
    probs = np.exp(logits - logits.max(1, keepdims=True)); probs /= probs.sum(1, keepdims=True)
    loss = -np.log(probs[np.arange(B), Y]).mean()
    d = probs; d[np.arange(B), Y] -= 1; d /= B          # d loss / d logits
    g = {"W2": h.T @ d, "b2": d.sum(0)}
    dh = (d @ p["W2"].T) * (1 - h * h)                  # through tanh
    g["W1"] = x.T @ dh; g["b1"] = dh.sum(0)
    g["C"] = np.zeros_like(p["C"])
    np.add.at(g["C"], X, (dh @ p["W1"].T).reshape(B, CTX, EMB))  # back into each character's embedding
    return loss, g


def sample(p, vocab, stoi, text, temp=0.5, rng=np.random.default_rng()):
    s = PAD * CTX + f"u: {text}\na: "
    out = ""
    while len(out) < 200:
        x = p["C"][[stoi[c] for c in s[-CTX:]]].reshape(1, -1)
        logits = np.tanh(x @ p["W1"] + p["b1"]) @ p["W2"] + p["b2"]
        pr = np.exp((logits[0] - logits.max()) / temp); pr /= pr.sum()
        c = vocab[rng.choice(len(vocab), p=pr)]
        if c == "\n": break
        out += c; s += c
    return out


def gradcheck():
    rng = np.random.default_rng(1)
    p = init(10, rng, np.float64)
    X, Y = rng.integers(0, 10, (4, CTX)), rng.integers(0, 10, 4)
    _, g = loss_and_grads(p, X, Y)
    for k in p:
        for _ in range(5):
            i = tuple(rng.integers(0, s) for s in p[k].shape)
            old = p[k][i]
            p[k][i] = old + 1e-6; lp, _ = loss_and_grads(p, X, Y)
            p[k][i] = old - 1e-6; lm, _ = loss_and_grads(p, X, Y)
            p[k][i] = old
            num = (lp - lm) / 2e-6
            assert abs(num - g[k][i]) < 1e-6 + 1e-4 * abs(num), (k, num, g[k][i])
    print("gradcheck ok")


def train(steps=30000, B=256):
    texts = corpus()
    vocab = sorted(set("".join(texts)) | {PAD})
    stoi = {c: i for i, c in enumerate(vocab)}
    X, Y = dataset(texts, stoi)
    rng = np.random.default_rng(0)
    p = init(len(vocab), rng)
    m = {k: np.zeros_like(v) for k, v in p.items()}; v = {k: np.zeros_like(x) for k, x in p.items()}
    print(f"{sum(x.size for x in p.values()):,} parameters, {len(X):,} training characters")
    for t in range(1, steps + 1):
        idx = rng.integers(0, len(X), B)
        loss, g = loss_and_grads(p, X[idx], Y[idx])
        lr = 3e-3 if t < steps * 0.7 else 3e-4
        for k in p:  # Adam
            m[k] = 0.9 * m[k] + 0.1 * g[k]; v[k] = 0.999 * v[k] + 0.001 * g[k] ** 2
            p[k] -= lr * (m[k] / (1 - 0.9 ** t)) / (np.sqrt(v[k] / (1 - 0.999 ** t)) + 1e-8)
        if t % 3000 == 0:
            print(f"step {t:>6}  loss {loss:.3f}")
    for q in ["hey", "who are you", "tell me a joke", "can you code?"]:
        print(f"  {q!r} -> {sample(p, vocab, stoi, q)!r}")
    b64 = lambda a: base64.b64encode(a.astype("<f4").tobytes()).decode()
    out = Path(__file__).parent / "public" / "tiny.json"
    out.write_text(json.dumps({"vocab": "".join(vocab), "ctx": CTX, "emb": EMB, "hid": HID,
                               "params": int(sum(x.size for x in p.values())), **{k: b64(x) for k, x in p.items()}}))
    print(f"wrote {out} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    gradcheck() if "--check" in sys.argv else train()
