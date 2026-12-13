"""Atlas local server: serves public/ and adds the Qwen3 brain (via Ollama) with tools. Stdlib only.
Run: python app.py   (then open http://127.0.0.1:8765)
Env: MODEL (default qwen3:4b), BASE_URL (any OpenAI-compatible server, default Ollama).
Self-check: python app.py --selftest
"""
import json, os, subprocess, sys, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# qwen3 makes real tool calls and returns its reasoning; qwen2.5-coder writes tool calls as plain text.
MODEL = os.environ.get("MODEL", "qwen3:4b")
BASE_URL = os.environ.get("BASE_URL", "http://localhost:11434/v1")
PORT = 8765
PUBLIC = (Path(__file__).parent / "public").resolve()

SYSTEM = """You are Atlas, a careful coding assistant running on the user's computer.
How you think and work:
- Understand the request first. If it is ambiguous, ask one short question.
- Look before you act: read a file before editing it; inspect with commands before changing things.
- Do the smallest change that fully solves the problem. No features nobody asked for.
- Use tools for facts about the machine. Never invent file contents or command output.
- After changing something, verify it (run it, test it) and report honestly, including failures.
- Be direct and concise. Use markdown and fenced code blocks. No filler.
- The shell is """ + ("PowerShell" if os.name == "nt" else "sh") + """. Working directory: """ + str(Path.cwd())

TOOLS = [
    {"type": "function", "function": {"name": "run_command", "description": "Run a shell command and return its output.",
        "parameters": {"type": "object", "properties": {"command": {"type": "string"}}, "required": ["command"]}}},
    {"type": "function", "function": {"name": "read_file", "description": "Read a text file.",
        "parameters": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}},
    {"type": "function", "function": {"name": "write_file", "description": "Create or overwrite a text file.",
        "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}}, "required": ["path", "content"]}}},
]


def run_tool(name, args):
    try:
        if name == "run_command":
            cmd = ["powershell", "-NoProfile", "-Command", args["command"]] if os.name == "nt" else ["sh", "-c", args["command"]]
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
            return ((r.stdout + r.stderr).strip() or "(no output)")[-8000:] + f"\n[exit {r.returncode}]"
        if name == "read_file":
            return Path(args["path"]).read_text(encoding="utf-8", errors="replace")[:20000]
        if name == "write_file":
            p = Path(args["path"]); p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(args["content"], encoding="utf-8")
            return f"Wrote {len(args['content'])} chars to {p}"
        return f"Unknown tool {name}"
    except Exception as e:
        return f"Error: {e}"


def call_model(messages):
    body = json.dumps({"model": MODEL, "messages": [{"role": "system", "content": SYSTEM}] + messages, "tools": TOOLS}).encode()
    req = urllib.request.Request(BASE_URL + "/chat/completions", body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return json.load(r)["choices"][0]["message"]


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, data, ctype="application/json"):
        self.send_response(code); self.send_header("Content-Type", ctype); self.end_headers()
        self.wfile.write(data if isinstance(data, bytes) else json.dumps(data).encode())

    def do_GET(self):
        if self.path == "/api/ping":
            return self._send(200, {"ok": True})
        f = (PUBLIC / (self.path.split("?")[0].lstrip("/") or "index.html")).resolve()
        if PUBLIC not in f.parents or not f.is_file():  # stay inside public/
            return self._send(404, {"error": "not found"})
        types = {".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json"}
        self._send(200, f.read_bytes(), types.get(f.suffix, "application/octet-stream"))

    def do_POST(self):
        # Only our own page may call us: blocks other websites from running commands via this local server.
        if self.headers.get("Origin") not in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"):
            return self._send(403, {"error": "bad origin"})
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        try:
            if self.path == "/api/chat":
                return self._send(200, call_model(data["messages"]))
            if self.path == "/api/tool":
                return self._send(200, {"result": run_tool(data["name"], data["args"])})
            self._send(404, {"error": "not found"})
        except Exception as e:
            self._send(500, {"error": str(e)})

    def log_message(self, *a):
        pass


def selftest():
    import tempfile
    f = Path(tempfile.mkdtemp()) / "t.txt"
    assert "Wrote" in run_tool("write_file", {"path": str(f), "content": "hi"})
    assert run_tool("read_file", {"path": str(f)}) == "hi"
    assert "hello" in run_tool("run_command", {"command": "echo hello"})
    assert run_tool("read_file", {"path": str(f) + "x"}).startswith("Error")
    print("selftest ok")


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
    else:
        print(f"Atlas on http://127.0.0.1:{PORT}  (model {MODEL})")
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
