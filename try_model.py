"""Chat with a trained Puff model in the terminal, using the same decoding as the browser.
Run: python try_model.py puff-5.5 "write fizzbuzz" "hey"
"""
import base64, json, sys
from pathlib import Path
import numpy as np
from train import MODELS, generate

mid, questions = sys.argv[1], sys.argv[2:]
M = json.loads((Path(__file__).parent / "public" / "models" / f"{mid}.json").read_text())
arr = lambda s: np.frombuffer(base64.b64decode(s), dtype="<f4")
dims = M["dims"]
p = {"C": arr(M["C"]).reshape(len(M["vocab"]), M["emb"])}
for l, (w, b) in enumerate(zip(M["W"], M["b"])):
    p[f"W{l}"] = arr(w).reshape(dims[l], dims[l + 1]); p[f"b{l}"] = arr(b)
stoi = {c: i for i, c in enumerate(M["vocab"])}
for q in questions:
    print(f"{q!r} -> {generate(p, MODELS[mid], M['vocab'], stoi, q.lower())!r}")
