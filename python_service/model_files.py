"""Download the classifier's pickle files and refuse any that don't match a known hash.

Loading a pickle can run arbitrary code, so a file is only ever handed to
joblib.load after its SHA-256 has been checked.
"""

from __future__ import annotations

import hashlib
import os
import tempfile

import requests


def sha256_of(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_model(url: str, out_path: str, expected_sha256: str) -> None:
    """Download url to out_path unless a verified copy is already cached.

    Downloads go to a temporary file that is only moved into place once its
    checksum matches, so a partial or tampered download is never cached or loaded.
    """
    expected = expected_sha256.lower()
    if os.path.exists(out_path):
        if sha256_of(out_path) == expected:
            return
        os.remove(out_path)  # stale, partial or tampered copy

    fd, tmp_path = tempfile.mkstemp(dir=os.path.dirname(out_path) or ".", suffix=".part")
    try:
        h = hashlib.sha256()
        with os.fdopen(fd, "wb") as f, requests.get(url, stream=True, timeout=60) as r:
            r.raise_for_status()
            if "text/html" in r.headers.get("Content-Type", ""):
                raise RuntimeError(
                    f"Got an HTML page instead of a model file from {url} "
                    "(Google Drive may be showing a warning page)"
                )
            for chunk in r.iter_content(chunk_size=1 << 20):
                f.write(chunk)
                h.update(chunk)
        if h.hexdigest() != expected:
            raise RuntimeError(
                f"Checksum mismatch for {url}: got {h.hexdigest()}, expected {expected}. "
                "Refusing to load it."
            )
        os.replace(tmp_path, out_path)
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
