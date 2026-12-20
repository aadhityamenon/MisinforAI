"""Tests for verified model downloads, against a local HTTP server."""

import hashlib
import http.server
import threading

import pytest

from model_files import ensure_model, sha256_of

PAYLOAD = b"pretend this is a pickled model" * 100
GOOD_HASH = hashlib.sha256(PAYLOAD).hexdigest()


@pytest.fixture
def server():
    hits = {"count": 0}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            hits["count"] += 1
            self.send_response(200)
            if self.path == "/warning-page":
                self.send_header("Content-Type", "text/html")
                self.end_headers()
                self.wfile.write(b"<html>Google Drive can't scan this file</html>")
            else:
                self.send_header("Content-Type", "application/octet-stream")
                self.end_headers()
                self.wfile.write(PAYLOAD)

        def log_message(self, *args):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}", hits
    srv.shutdown()


def test_downloads_and_verifies(server, tmp_path):
    base, _ = server
    out = tmp_path / "model.pkl"
    ensure_model(f"{base}/model", str(out), GOOD_HASH)
    assert out.read_bytes() == PAYLOAD


def test_valid_cached_copy_is_not_downloaded_again(server, tmp_path):
    base, hits = server
    out = tmp_path / "model.pkl"
    ensure_model(f"{base}/model", str(out), GOOD_HASH)
    ensure_model(f"{base}/model", str(out), GOOD_HASH)
    assert hits["count"] == 1


def test_tampered_cache_is_replaced(server, tmp_path):
    base, hits = server
    out = tmp_path / "model.pkl"
    out.write_bytes(b"tampered")
    ensure_model(f"{base}/model", str(out), GOOD_HASH)
    assert sha256_of(str(out)) == GOOD_HASH
    assert hits["count"] == 1


def test_wrong_hash_is_refused_and_nothing_is_left_behind(server, tmp_path):
    base, _ = server
    out = tmp_path / "model.pkl"
    with pytest.raises(RuntimeError, match="Checksum mismatch"):
        ensure_model(f"{base}/model", str(out), "0" * 64)
    assert list(tmp_path.iterdir()) == []


def test_html_warning_page_is_refused(server, tmp_path):
    base, _ = server
    with pytest.raises(RuntimeError, match="HTML page"):
        ensure_model(f"{base}/warning-page", str(tmp_path / "model.pkl"), GOOD_HASH)
    assert list(tmp_path.iterdir()) == []
