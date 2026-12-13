# Atlas

A chat app running the **Puff** models: small neural networks **trained from scratch** with numpy only. No AI libraries: the network, backpropagation and the Adam optimizer are all written by hand in [train.py](train.py). The models run in your browser.

| Model | Sees | Layers | Knows |
|---|---|---|---|
| Puff 1.0 | last 32 characters | 1 hidden | small talk, jokes |
| Puff 2.3 | last 64 characters | 1 hidden | + tech facts, 5 code snippets |
| Puff 5.5 | last 96 characters | 2 hidden | + 18 code snippets (Python, JavaScript, HTML, CSS) |

Features: thinking (tries several answers, keeps the most confident, shows its thought process), typo fixing, typed-out answers with tokens/second, a sandboxed viewer that runs JavaScript and previews HTML and SVG drawings, settings (think level, typing speed, max tokens, creativity), 5 free guest messages, a cookie policy ([privacy.html](public/privacy.html)) and a vertical TikTok demo ([demo.html](public/demo.html)).

Accounts use [Supabase](https://supabase.com): email + password, a 6-digit email verification code, and password reset by code. Chats are saved per account in the `chats` table, protected by row-level security.

## Run locally

```
python -m http.server 8765 -d public
```

Then open http://127.0.0.1:8765.

## Retrain the models

Edit [data.py](data.py) to teach them new things, then:

```
python train.py --check     # verify the hand-written gradients
python train.py             # train all models into public/models/ (about 15 minutes)
python train.py puff-2.3    # or just one
python try_model.py puff-5.5 "write fizzbuzz" "hey"   # chat with a model in the terminal
```

## Supabase setup (one time)

1. **Email codes:** in the Supabase dashboard, go to Authentication → Emails. In the **Confirm signup** and **Reset password** templates, add `{{ .Token }}`, for example `<p>Your code: <b>{{ .Token }}</b></p>`. Without this, the emails contain a link instead of a code.
2. **Real emails:** Supabase's built-in email only delivers to your own team's addresses and is heavily rate limited. To let anyone sign up, add a custom SMTP provider (for example Resend, which has a free tier) under Authentication → Emails → SMTP Settings.

## Deploy to Vercel

Import the GitHub repo in Vercel. No build step is needed: it serves the `public/` folder.
