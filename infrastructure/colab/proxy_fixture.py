"""Offline mirror. test_proxy verifies parity before starting the loopback server."""
import collections, hmac, json, threading, time, http.client
from http.server import BaseHTTPRequestHandler

APPROVED_MODELS = ('qwen3:14b', 'gpt-oss:20b')
MAX_CONCURRENCY = 1
RATE_LIMIT_PER_MIN = 20
EXPECTED_AUTH: str
OLLAMA_PORT: int

MAX_BODY_BYTES = 32 * 1024
MAX_RESPONSE_BYTES = 64 * 1024
MAX_NUM_PREDICT = 320

conc_sem = threading.BoundedSemaphore(max(1, min(4, MAX_CONCURRENCY)))
rate_lock = threading.Lock()
req_times = collections.deque()

def local_ollama(body=None):
    conn = http.client.HTTPConnection('127.0.0.1', OLLAMA_PORT, timeout=10 if body is None else 55)
    try:
        if body is None:
            conn.request('GET', '/api/tags')
        else:
            conn.request('POST', '/api/generate', body, {'Content-Type': 'application/json'})
        with conn.getresponse() as response:
            if response.status != 200:
                raise ValueError('Unexpected local response')
            raw = response.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                raise ValueError('Oversized local response')
            return json.loads(raw.decode('utf-8'))
    finally:
        conn.close()


def allow_rate():
    now = time.monotonic()
    with rate_lock:
        while req_times and now - req_times[0] > 60.0:
            req_times.popleft()
        if len(req_times) >= RATE_LIMIT_PER_MIN:
            return False
        req_times.append(now)
        return True

class HardenedOllamaProxy(BaseHTTPRequestHandler):
    server_version = 'FreightOS-Ollama-Proxy'
    sys_version = ''

    def log_message(self, format, *args):
        # Prompt, token veya IP icerigini loglama.
        return

    def _drain_request_body(self, limit=65536):
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            return
        if length > 0:
            remaining = min(length, limit)
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 8192))
                if not chunk:
                    break
                remaining -= len(chunk)

    def _send_json(self, code, payload):
        body = json.dumps(payload).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def _check_auth(self):
        provided = self.headers.get('Authorization', '')
        return hmac.compare_digest(provided.encode('utf-8'), EXPECTED_AUTH.encode('utf-8'))

    def do_GET(self):
        if self.path == '/health':
            self._send_json(200, {'status': 'ok', 'syntheticOnly': True})
            return
        if not self._check_auth():
            self._send_json(401, {'error': 'UNAUTHORIZED'})
            return
        if not allow_rate():
            self._send_json(429, {'error': 'RATE_LIMITED'})
            return
        if self.path != '/api/tags':
            self._send_json(404, {'error': 'ROUTE_NOT_ALLOWED'})
            return
        try:
            data = local_ollama()
            filtered = [m for m in data.get('models', []) if m.get('name') in APPROVED_MODELS]
            self._send_json(200, {'models': filtered})
        except Exception:
            self._send_json(502, {'error': 'UPSTREAM_UNAVAILABLE'})

    def do_POST(self):
        if not self._check_auth():
            self._drain_request_body()
            self._send_json(401, {'error': 'UNAUTHORIZED'})
            return
        if not allow_rate():
            self._drain_request_body()
            self._send_json(429, {'error': 'RATE_LIMITED'})
            return
        if self.path != '/api/generate':
            self._drain_request_body()
            self._send_json(404, {'error': 'ROUTE_NOT_ALLOWED'})
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            self._send_json(400, {'error': 'INVALID_CONTENT_LENGTH'})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self._drain_request_body(limit=MAX_BODY_BYTES * 2)
            self._send_json(413, {'error': 'PAYLOAD_TOO_LARGE'})
            return
        try:
            req_json = json.loads(self.rfile.read(length).decode('utf-8'))
        except Exception:
            self._send_json(400, {'error': 'INVALID_JSON'})
            return
        model = str(req_json.get('model', '')).strip()
        if model not in APPROVED_MODELS:
            self._send_json(403, {'error': 'MODEL_NOT_ALLOWED'})
            return
        prompt = req_json.get('prompt')
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 12000:
            self._send_json(400, {'error': 'INVALID_PROMPT'})
            return
        opts = req_json.get('options') if isinstance(req_json.get('options'), dict) else {}
        safe_opts = {
            'num_predict': max(16, min(MAX_NUM_PREDICT, int(opts.get('num_predict', 260)))),
            'temperature': max(0.0, min(0.5, float(opts.get('temperature', 0.05)))),
        }
        upstream_body = json.dumps({
            'model': model,
            'prompt': prompt,
            'stream': False,
            'think': False,
            'options': safe_opts,
        }).encode('utf-8')
        if not conc_sem.acquire(blocking=False):
            self._send_json(429, {'error': 'CONCURRENCY_LIMITED'})
            return
        try:
            data = local_ollama(upstream_body)
            returned_model = str(data.get('model', '')).strip()
            if returned_model != model:
                self._send_json(502, {'error': 'MODEL_IDENTITY_MISMATCH'})
                return
            self._send_json(200, {
                'model': returned_model,
                'response': str(data.get('response', '')),
                'done': bool(data.get('done', True)),
            })
        except Exception:
            self._send_json(502, {'error': 'UPSTREAM_UNAVAILABLE'})
        finally:
            conc_sem.release()
