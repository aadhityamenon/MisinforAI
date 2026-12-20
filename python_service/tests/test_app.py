"""Tests for the API. Models and article fetching are replaced with fakes."""

import pytest
from fastapi.testclient import TestClient

import app as service

ARTICLE = "The city council approved the new budget on Tuesday after a long debate. " * 5
RUBRIC = {"Factual Accuracy": 0.8, "Bias": 0.4}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(service, "fetch_article_from_url", lambda url: (ARTICLE, "Budget passes"))
    monkeypatch.setattr(service, "evaluate", lambda text: dict(RUBRIC))
    monkeypatch.setattr(service, "predict_with_random_forest", lambda text: 0.9)
    # No `with`: the startup hook (which downloads the real models) doesn't run.
    return TestClient(service.app)


def test_build_response_combines_70_30():
    resp = service.build_response("https://x.test/a", "T", RUBRIC, rf_prob=0.9)
    # rubric average 0.6 -> 0.7 * 0.6 + 0.3 * 0.9 = 0.69
    assert resp.total == pytest.approx(69.0)
    assert resp.classification is True and resp.classificationLabel == "True"
    assert [c.id for c in resp.categories] == ["factual-accuracy", "bias"]
    assert [c.score for c in resp.categories] == [80.0, 40.0]
    assert sum(c.weight for c in resp.categories) == pytest.approx(0.7)


def test_build_response_below_threshold_is_false():
    resp = service.build_response("https://x.test/a", None, {"A": 0.2}, rf_prob=0.1)
    assert resp.classification is False and resp.classificationLabel == "False"


def test_score_endpoint(client):
    r = client.post("/score", json={"url": "https://news.test/story"})
    assert r.status_code == 200
    body = r.json()
    assert body["title"] == "Budget passes"
    assert body["total"] == pytest.approx(69.0)
    assert body["modelVersion"] == service.MODEL_VERSION


def test_score_rejects_non_http_urls(client):
    assert client.post("/score", json={"url": "ftp://news.test/story"}).status_code == 400


def test_score_rejects_short_articles(client, monkeypatch):
    monkeypatch.setattr(service, "fetch_article_from_url", lambda url: ("Too short.", None))
    assert client.post("/score", json={"url": "https://news.test/story"}).status_code == 422


def test_score_blocks_internal_urls(monkeypatch):
    # Uses the real fetcher: the address check fails before any request is sent.
    monkeypatch.setattr(service, "evaluate", lambda text: pytest.fail("should not score"))
    r = TestClient(service.app).post("/score", json={"url": "http://169.254.169.254/latest/meta-data/"})
    assert r.status_code == 400
    assert "private or reserved" in r.json()["detail"]


def test_health_reports_whether_models_are_loaded(client):
    assert client.get("/").json() == {"status": "ok", "modelsLoaded": False}
