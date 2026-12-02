#!/usr/bin/env python3
"""Exercise the Bash checks against controlled local HTTP fixtures."""
import http.server
import json
import os
from pathlib import Path
import subprocess
import threading
import unittest

ROOT = Path(__file__).resolve().parent
MARKER = "synthetic-private-marker-ami08"

class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True

class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def do_GET(self):
        self.server.requests.append(self.path)
        mode = self.server.mode
        payload = json.dumps({"status": "ok", "service": self.server.service,
                              "extra": MARKER}).encode()
        if mode == "invalid":
            payload = b"not JSON " + MARKER.encode()
        elif mode == "wrong-service":
            payload = b'{"status":"ok","service":"wrong"}'
        elif mode == "oversize":
            payload = b"x" * 5000
        self.send_response(302 if mode == "redirect" else 503 if mode == "error" else 200)
        if mode == "redirect":
            self.send_header("Location", "http://127.0.0.1:3000/forbidden")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass

class OperationsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.servers = []
        try:
            for service, port in (("web", 3000), ("api", 3001), ("ai", 8000)):
                server = Server(("127.0.0.1", port), Handler)
                server.service, server.mode, server.requests = service, "ok", []
                threading.Thread(target=server.serve_forever, daemon=True).start()
                cls.servers.append(server)
        except Exception:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        for server in cls.servers:
            server.shutdown()
            server.server_close()

    def setUp(self):
        for server in self.servers:
            server.mode = "ok"
            server.requests.clear()

    def run_script(self, filename, *args):
        env = {**os.environ, "HTTP_PROXY": "http://127.0.0.1:1",
               "http_proxy": "http://127.0.0.1:1", "AMI_SYNTHETIC_PRIVATE": MARKER}
        result = subprocess.run(["bash", str(ROOT / filename), *args],
                                text=True, capture_output=True, timeout=15, env=env)
        self.assertNotIn(MARKER, result.stdout + result.stderr)
        return result

    def test_preflight(self):
        result = self.run_script("preflight.sh")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("online_cpus=", result.stdout)

    def test_health_success(self):
        result = self.run_script("health.sh")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(result.stdout.splitlines(), ["web liveness=ok", "api liveness=ok", "ai liveness=ok"])

    def test_health_failures(self):
        for mode in ("invalid", "wrong-service", "oversize", "error", "redirect"):
            with self.subTest(mode=mode):
                self.servers[1].mode = mode
                result = self.run_script("health.sh")
                self.assertEqual(result.returncode, 1)
                self.assertIn("api liveness=failed", result.stdout)
                self.assertNotIn("/forbidden", self.servers[0].requests)

    def test_reject_arguments(self):
        for name in ("health.sh", "preflight.sh"):
            self.assertEqual(self.run_script(name, "https://example.invalid").returncode, 2)
        self.assertTrue(all(not server.requests for server in self.servers))

if __name__ == "__main__":
    unittest.main(verbosity=2)
