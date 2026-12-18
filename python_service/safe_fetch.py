"""Fetch user-supplied URLs without letting them reach internal addresses (SSRF).

Every hop (including each redirect) is resolved and checked, and the connection
is made to the exact IP that was checked, so a hostname cannot pass the check
and then re-resolve to an internal address (DNS rebinding).
"""

from __future__ import annotations

import ipaddress
import socket
import time
from urllib.parse import urljoin, urlsplit

import certifi
import urllib3

MAX_BYTES = 5 * 1024 * 1024
MAX_REDIRECTS = 5
TOTAL_TIMEOUT_S = 30
_TIMEOUT = urllib3.Timeout(connect=10, read=20)
_REDIRECT_STATUSES = {301, 302, 303, 307, 308}
_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; MisinforAI/1.0; +https://github.com/aadhityamenon/MisinforAI)",
    "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
    "Accept-Language": "en-US,en;q=0.9",
}


class UnsafeURLError(ValueError):
    """The URL is not allowed (bad scheme, or it points at a non-public address)."""


class FetchError(RuntimeError):
    """The URL was allowed but could not be fetched as an HTML page."""


def is_public_ip(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%", 1)[0])  # drop IPv6 zone id
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def _resolve_public(host: str, port: int) -> str:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise FetchError(f"Could not resolve {host}") from e
    addresses = {info[4][0] for info in infos}
    # Refuse if *any* answer is internal, so mixed answers cannot be abused.
    if not addresses or not all(is_public_ip(a) for a in addresses):
        raise UnsafeURLError("URL points to a private or reserved address")
    return sorted(addresses)[0]


def fetch_html(url: str) -> tuple[bytes, str]:
    """Return (raw HTML bytes, final URL after redirects)."""
    deadline = time.monotonic() + TOTAL_TIMEOUT_S
    for _ in range(MAX_REDIRECTS + 1):
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise UnsafeURLError("Only http(s) URLs are allowed")
        if parts.username or parts.password:
            raise UnsafeURLError("URLs with credentials are not allowed")

        https = parts.scheme == "https"
        port = parts.port or (443 if https else 80)
        ip = _resolve_public(parts.hostname, port)
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        headers = {**_HEADERS, "Host": parts.netloc}

        if https:
            pool = urllib3.HTTPSConnectionPool(
                ip, port, timeout=_TIMEOUT, retries=False,
                cert_reqs="CERT_REQUIRED", ca_certs=certifi.where(),
                server_hostname=parts.hostname, assert_hostname=parts.hostname,
            )
        else:
            pool = urllib3.HTTPConnectionPool(ip, port, timeout=_TIMEOUT, retries=False)

        with pool:
            try:
                resp = pool.urlopen("GET", path, headers=headers, redirect=False,
                                    preload_content=False, retries=False)
            except urllib3.exceptions.HTTPError as e:
                raise FetchError(f"Request failed: {e}") from e
            try:
                if resp.status in _REDIRECT_STATUSES:
                    location = resp.headers.get("Location")
                    if not location:
                        raise FetchError("Redirect without a Location header")
                    url = urljoin(url, location)
                    continue
                if resp.status != 200:
                    raise FetchError(f"Page returned HTTP {resp.status}")
                ctype = resp.headers.get("Content-Type", "").lower()
                if ctype and "html" not in ctype:
                    raise FetchError(f"Not an HTML page ({ctype.split(';')[0]})")

                body = bytearray()
                for chunk in resp.stream(64 * 1024):  # decompresses gzip/deflate
                    body += chunk
                    if len(body) > MAX_BYTES:
                        raise FetchError("Page is too large")
                    if time.monotonic() > deadline:
                        raise FetchError("Timed out reading the page")
                return bytes(body), url
            finally:
                resp.release_conn()
    raise FetchError("Too many redirects")
