# Atlas

A chat AI with two brains:

- **Atlas Tiny**: a ~148K-parameter neural network **trained from scratch** in [train.py](train.py) using only numpy. The forward pass, backpropagation and the Adam optimizer are all written by hand. It runs in the browser, so it works anywhere, including Vercel.
- **Qwen3**: a smart open model running on your own PC through [Ollama](https://ollama.com), with tools to run commands and read and write files (it asks before running commands or writing files). It's only available when you run Atlas locally.

Chats are saved in your browser.

## Run locally

```
ollama pull qwen3:4b
python app.py
```

Then open http://127.0.0.1:8765.

## Retrain Atlas Tiny

Edit `INTENTS` in `train.py` to change what it says, then:

```
python train.py --check   # verify the hand-written gradients
python train.py           # train (about a minute) and write public/tiny.json
```

## Deploy to Vercel

Import the GitHub repo in Vercel. No build step is needed: it serves the `public/` folder. On Vercel only Atlas Tiny is available.
