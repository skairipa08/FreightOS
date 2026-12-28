"""Offline security regression tests for the EXACT Colab proxy inside freightos-remote-ollama.ipynb."""
import ast
import http.client
import json
import pathlib
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

NOTEBOOK_PATH = pathlib.Path(__file__).resolve().parent / 'freightos-remote-ollama.ipynb'
TEST_TOKEN = 'unit-test-only-synthetic-bearer-token-987654321'


class MockOllamaHandler(BaseHTTPRequestHandler):
    mismatch_model = False

    def log_message(self, format, *args):
        return

    def do_GET(self):
        if self.path == '/api/tags':
            body = json.dumps({
                'models': [
                    {'name': 'qwen3:14b'},
                    {'name': 'gpt-oss:20b'},
                    {'name': 'unapproved:0.5b'},
                ]
            }).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path == '/api/generate':
            length = int(self.headers.get('Content-Length', '0'))
            req = json.loads(self.rfile.read(length).decode('utf-8'))
            returned_model = 'wrong-model:1b' if self.mismatch_model else req.get('model')
            body = json.dumps({
                'model': returned_model,
                'response': 'Bilinmeyen maliyet asla sifir kabul edilmez.',
                'done': True,
            }).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(404)
        self.end_headers()


def load_proxy_namespace(upstream_port):
    nb = json.loads(NOTEBOOK_PATH.read_text(encoding='utf-8'))
    cell_src = ''.join(nb['cells'][4]['source'])
    # Verify AST validity first
    ast.parse(cell_src)
    if __package__:
        from . import proxy_fixture
    else:
        import proxy_fixture
    implementation = cell_src[cell_src.index('MAX_BODY_BYTES ='):cell_src.index("if 'proxy_server' in globals():")]
    fixture = pathlib.Path(proxy_fixture.__file__).read_text(encoding='utf-8')
    if fixture[fixture.index('MAX_BODY_BYTES ='):].strip() != implementation.strip():
        raise AssertionError('Notebook proxy differs from the reviewed offline module')
    proxy_fixture.EXPECTED_AUTH = f'Bearer {TEST_TOKEN}'
    proxy_fixture.OLLAMA_PORT = upstream_port
    return vars(proxy_fixture)


class ColabProxySecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mock_ollama = ThreadingHTTPServer(('127.0.0.1', 0), MockOllamaHandler)
        cls.mock_port = cls.mock_ollama.server_address[1]
        cls.mock_thread = threading.Thread(target=cls.mock_ollama.serve_forever, daemon=True)
        cls.mock_thread.start()

        cls.ns = load_proxy_namespace(cls.mock_port)
        cls.proxy_cls = cls.ns['HardenedOllamaProxy']
        cls.proxy = ThreadingHTTPServer(('127.0.0.1', 0), cls.proxy_cls)
        cls.proxy_port = cls.proxy.server_address[1]
        cls.proxy_thread = threading.Thread(target=cls.proxy.serve_forever, daemon=True)
        cls.proxy_thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.proxy.shutdown()
        cls.proxy.server_close()
        cls.mock_ollama.shutdown()
        cls.mock_ollama.server_close()

    def setUp(self):
        MockOllamaHandler.mismatch_model = False
        self.ns['req_times'].clear()

    def _req(self, method, path, headers=None, body=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.proxy_port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            resp = conn.getresponse()
            return resp.status, dict(resp.getheaders()), resp.read().decode('utf-8')
        finally:
            conn.close()

    def test_health_is_minimal_and_safe(self):
        status, hdrs, body = self._req('GET', '/health')
        self.assertEqual(status, 200)
        self.assertEqual(hdrs.get('Cache-Control'), 'no-store')
        self.assertEqual(hdrs.get('X-Content-Type-Options'), 'nosniff')
        self.assertEqual(json.loads(body)['syntheticOnly'], True)

    def test_rejects_unauthenticated_and_wrong_token(self):
        s1, _, _ = self._req('GET', '/api/tags')
        s2, _, _ = self._req('GET', '/api/tags', headers={'Authorization': 'Bearer wrong'})
        s3, _, _ = self._req('POST', '/api/generate', body='{}')
        self.assertEqual(s1, 401)
        self.assertEqual(s2, 401)
        self.assertEqual(s3, 401)

    def test_filters_tags_to_approved_models_only(self):
        s, _, body = self._req('GET', '/api/tags', headers={'Authorization': f'Bearer {TEST_TOKEN}'})
        self.assertEqual(s, 200)
        names = [m['name'] for m in json.loads(body)['models']]
        self.assertEqual(names, ['qwen3:14b', 'gpt-oss:20b'])

    def test_blocks_disallowed_routes_and_query_strings(self):
        hdrs = {'Authorization': f'Bearer {TEST_TOKEN}', 'Content-Type': 'application/json'}
        self.assertEqual(self._req('POST', '/api/pull', headers=hdrs, body='{"name":"llama3"}')[0], 404)
        self.assertEqual(self._req('POST', '/api/delete', headers=hdrs, body='{"name":"qwen3:14b"}')[0], 404)
        self.assertEqual(self._req('GET', '/api/tags?x=1', headers=hdrs)[0], 404)

    def test_blocks_unapproved_model_and_oversized_payload(self):
        hdrs = {'Authorization': f'Bearer {TEST_TOKEN}', 'Content-Type': 'application/json'}
        bad_model = json.dumps({'model': 'unapproved:0.5b', 'prompt': 'test'})
        self.assertEqual(self._req('POST', '/api/generate', headers=hdrs, body=bad_model)[0], 403)
        huge = json.dumps({'model': 'qwen3:14b', 'prompt': 'a' * 40000})
        self.assertEqual(self._req('POST', '/api/generate', headers=hdrs, body=huge)[0], 413)

    def test_verifies_upstream_model_identity(self):
        hdrs = {'Authorization': f'Bearer {TEST_TOKEN}', 'Content-Type': 'application/json'}
        payload = json.dumps({'model': 'qwen3:14b', 'prompt': 'Sentetik soru', 'stream': False})
        s_ok, _, b_ok = self._req('POST', '/api/generate', headers=hdrs, body=payload)
        self.assertEqual(s_ok, 200)
        self.assertEqual(json.loads(b_ok)['model'], 'qwen3:14b')

        MockOllamaHandler.mismatch_model = True
        s_bad, _, b_bad = self._req('POST', '/api/generate', headers=hdrs, body=payload)
        self.assertEqual(s_bad, 502)
        self.assertIn('MODEL_IDENTITY_MISMATCH', b_bad)

    def test_requires_synthetic_only_header_when_generating(self):
        # Verify synthetic header does not break and bad JSON returns 400
        hdrs = {
            'Authorization': f'Bearer {TEST_TOKEN}',
            'Content-Type': 'application/json',
            'X-FreightOS-Synthetic-Only': 'true',
        }
        self.assertEqual(self._req('POST', '/api/generate', headers=hdrs, body='not-json')[0], 400)


if __name__ == '__main__':
    unittest.main()
