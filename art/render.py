"""Renders art/table.html to img/*.webp with a headless Edge or Chrome, and prints the camera numbers used by js/room.js.
Usage: python art/render.py <path to msedge or chrome>"""
import base64, json, os, subprocess, sys, tempfile, threading
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, "..", "img")
WHAT = ["wide", "mid", "tall", "chips1", "chips2", "chips3", "chips4", "chips5"]; got = {}; ready = {w: threading.Event() for w in WHAT}
class Page(SimpleHTTPRequestHandler):
    def __init__(s, *a): super().__init__(*a, directory=here)
    def log_message(s, *a): pass
    def do_POST(s):
        w = s.path[1:]; got[w] = json.loads(s.rfile.read(int(s.headers["Content-Length"]))); s.send_response(204); s.end_headers(); ready[w].set()
web = ThreadingHTTPServer(("127.0.0.1", 0), Page); threading.Thread(target=web.serve_forever, daemon=True).start()
def shot(w):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        p = subprocess.Popen([sys.argv[1], "--headless=new", "--user-data-dir=" + d, "--no-first-run", "--remote-debugging-port=0", f"http://127.0.0.1:{web.server_port}/table.html?w={w}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        ok = ready[w].wait(40); p.terminate(); p.wait(); return ok
with ThreadPoolExecutor(4) as pool: print("rendered", sum(pool.map(shot, WHAT)), "of", len(WHAT))
cams = {}
for w, d in got.items():
    raw = base64.b64decode(d.pop("img").split(",")[1]); name = w if w.startswith("chips") else "table-" + w
    with open(os.path.join(out, name + ".webp"), "wb") as f: f.write(raw)
    print(name, len(raw) // 1024, "KB")
    if not w.startswith("chips"): cams[w] = d
print(json.dumps(cams, separators=(",", ":")))
