"""Tests for the SSRF-safe fetcher. No external network access needed."""

import http.server
import threading

import pytest

import safe_fetch


@pytest.mark.parametrize("ip", [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1",
    "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "2001:db8::1",
])
def test_internal_addresses_are_not_public(ip):
    assert not safe_fetch.is_public_ip(ip)


@pytest.mark.parametrize("ip", ["8.8.8.8", "1.1.1.1", "2606:4700::1111", "::ffff:8.8.8.8"])
def test_public_addresses_are_public(ip):
    assert safe_fetch.is_public_ip(ip)


@pytest.mark.parametrize("url", [
    "http://127.0.0.1:8000/",
    "http://localhost/",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.5/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "file:///etc/passwd",
    "ftp://example.com/",
    "http://user:pw@example.com/",
])
def test_unsafe_urls_are_refused(url):
    with pytest.raises(safe_fetch.UnsafeURLError):
        safe_fetch.fetch_html(url)


def serve(handler_cls):
    srv = http.server.HTTPServer(("127.0.0.1", 0), handler_cls)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class _Quiet(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture
def allow_loopback(monkeypatch):
    """Let the first hop reach a local test server; everything else is checked normally."""
    original = safe_fetch.is_public_ip
    monkeypatch.setattr(safe_fetch, "is_public_ip", lambda a: a == "127.0.0.1" or original(a))


def test_redirect_to_internal_address_is_refused(allow_loopback):
    class Redirect(_Quiet):
        def do_GET(self):
            self.send_response(302)
            self.send_header("Location", "http://169.254.169.254/latest/meta-data/")
            self.end_headers()

    srv = serve(Redirect)
    try:
        with pytest.raises(safe_fetch.UnsafeURLError):
            safe_fetch.fetch_html(f"http://127.0.0.1:{srv.server_port}/")
    finally:
        srv.shutdown()


def test_fetches_html_and_follows_redirects(allow_loopback):
    class Site(_Quiet):
        def do_GET(self):
            if self.path == "/old":
                self.send_response(301)
                self.send_header("Location", "/new")
                self.end_headers()
            else:
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(b"<html><title>Hi</title></html>")

    srv = serve(Site)
    try:
        body, final = safe_fetch.fetch_html(f"http://127.0.0.1:{srv.server_port}/old")
        assert b"<title>Hi</title>" in body
        assert final.endswith("/new")
    finally:
        srv.shutdown()


def test_non_html_and_oversized_pages_are_refused(allow_loopback, monkeypatch):
    class Site(_Quiet):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "image/png" if self.path == "/img" else "text/html")
            self.end_headers()
            self.wfile.write(b"x" * 2048)

    srv = serve(Site)
    monkeypatch.setattr(safe_fetch, "MAX_BYTES", 1024)
    try:
        with pytest.raises(safe_fetch.FetchError, match="Not an HTML page"):
            safe_fetch.fetch_html(f"http://127.0.0.1:{srv.server_port}/img")
        with pytest.raises(safe_fetch.FetchError, match="too large"):
            safe_fetch.fetch_html(f"http://127.0.0.1:{srv.server_port}/page")
    finally:
        srv.shutdown()
