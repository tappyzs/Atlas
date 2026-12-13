# Atlas

A free AI assistant that chats, writes code and draws with code. Made by [tappyzs](https://github.com/tappyzs).

Live at **https://aatlass.vercel.app**

## How it works

- **Puff models** run in the cloud on **Qwen** through [Puter](https://puter.com): no API key, no cost for Atlas. Each person connects a free Puter account the first time they chat. See [public/api.js](public/api.js).
  - Puff 5.5 → Qwen 3.8 Flash · Puff 2.3 → Qwen 4 35B · Puff 1.0 → Qwen 3.7 Flash
- **Accounts** with Supabase: username (with a banned-word check enforced by the database), email + password, magic links, password reset, and 2-step verification with an authenticator app. Guests get 5 free messages through an anonymous account.
- **Chats** are saved per account (row-level security), each with its own URL (`/?c=…`), and can be shared, downloaded (.md) or exported (.json).
- **The app**: streaming answers with visible thinking, a context-window and token panel, think level / max tokens / creativity / typing speed settings, image upload, voice input and read-aloud, a code viewer that runs JavaScript and previews HTML and SVG drawings, and skills installed from GitHub links.
- Guests get 5 free messages, then a free account is needed.

## Files

- `public/` – the website (served as-is, no build step)
- `emails/` – branded email templates to paste into Supabase (needs custom SMTP, see below)

## Run locally

`python -m http.server 8765 -d public`, then open http://127.0.0.1:8765.

## Supabase setup

- **Authentication → URL Configuration:** Site URL `https://aatlass.vercel.app`.
- **Authentication → Sign In / Providers:** allow anonymous sign-ins (for guests).
- **Branded emails with codes:** Supabase only allows custom email templates with your own SMTP. Add one (for example [Resend](https://resend.com), free tier) under Authentication → Emails → SMTP Settings, then paste the files from `emails/`.
