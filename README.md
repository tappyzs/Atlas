# Atlas

A free AI assistant that chats, writes code and draws with code. Made by [tappyzs](https://github.com/tappyzs).

Live at **https://aatlass.vercel.app**

## How it works

- **Puff models** run on the server (not on your device): open **Qwen** models through Vercel AI Gateway, with Atlas's own instructions, thinking and skills. See [api/chat.mjs](api/chat.mjs).
  - Puff 5.5 → Qwen 3.8 Flash · Puff 2.3 → Qwen 4 35B · Puff 1.0 → Qwen 3.7 Flash
- **Accounts** with Supabase: username (with a banned-word check enforced by the database), email + password, magic links, password reset, and 2-step verification with an authenticator app. Guests get 5 free messages through an anonymous account.
- **Chats** are saved per account (row-level security), each with its own URL (`/?c=…`), and can be shared, downloaded (.md) or exported (.json).
- **The app**: streaming answers with visible thinking, a context-window and token panel, think level / max tokens / creativity / typing speed settings, image upload, voice input and read-aloud, a code viewer that runs JavaScript and previews HTML and SVG drawings, and skills installed from GitHub links.
- Limits keep the free app affordable: guests 5 messages, accounts 100 a day.

## Files

- `public/` – the website (served as-is, no build step)
- `api/chat.mjs` – the chat server function
- `emails/` – branded email templates to paste into Supabase (needs custom SMTP, see below)

## Run locally

The site works with `python -m http.server 8765 -d public`, but chatting needs the server function: use `vercel dev`.

## Supabase setup

- **Authentication → URL Configuration:** Site URL `https://aatlass.vercel.app`.
- **Authentication → Sign In / Providers:** allow anonymous sign-ins (for guests).
- **Branded emails with codes:** Supabase only allows custom email templates with your own SMTP. Add one (for example [Resend](https://resend.com), free tier) under Authentication → Emails → SMTP Settings, then paste the files from `emails/`.
