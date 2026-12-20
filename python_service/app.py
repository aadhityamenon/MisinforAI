from __future__ import annotations

import os
import re
import tempfile
from contextlib import asynccontextmanager
from typing import Dict, List

import joblib
from bs4 import BeautifulSoup
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from metrics import evaluate
from model_files import ensure_model
from safe_fetch import FetchError, UnsafeURLError, fetch_html

# --- Config (env or defaults) ---
BOW_URL = os.getenv("BOW_URL", "https://drive.google.com/uc?export=download&id=1PdXhuiyPwSg6gwzpyruUC77HFP09lyZ6")
RF_URL = os.getenv("RF_URL", "https://drive.google.com/uc?export=download&id=1-0ZeAZJBdzbOCkVSxZQcVbneKNfE5mPO")
# The models are pickles, and loading a pickle can run arbitrary code, so a file is
# only loaded if its SHA-256 matches. After retraining, update these (or the env vars):
#   python -c "import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest())" model.pkl
BOW_SHA256 = os.getenv("BOW_SHA256", "daa51f9e2275e6e98ac1bd928cd510ff74cfeae054c2a7ad217bc06f67db31f0")
RF_SHA256 = os.getenv("RF_SHA256", "649d3a0747450d4f6b304650af2a9ebdb81e2d6b0fed6715b2ea14bb3867d6a3")

_cache_dir = os.getenv("MODEL_CACHE", tempfile.gettempdir())
BOW_PATH = os.path.join(_cache_dir, "bow_vectorizer.pkl")
RF_PATH = os.path.join(_cache_dir, "random_forest_model.pkl")

RUBRIC_WEIGHT = 0.7  # the rest goes to the random forest
TRUE_THRESHOLD = 0.6
MODEL_VERSION = "fastapi-rf-70-30"

# Filled in at startup (see lifespan); tests can set these directly.
models: Dict[str, object] = {}


def load_models() -> None:
    ensure_model(BOW_URL, BOW_PATH, BOW_SHA256)
    ensure_model(RF_URL, RF_PATH, RF_SHA256)
    models["bow"] = joblib.load(BOW_PATH)
    models["rf"] = joblib.load(RF_PATH)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_models()
    yield


# --- API types ---
class ScoreCategory(BaseModel):
    id: str
    label: str
    weight: float
    score: float
    details: str | None = None


class ScoreRequest(BaseModel):
    url: str


class ScoreResponse(BaseModel):
    url: str
    title: str | None = None
    categories: List[ScoreCategory]
    total: float
    rfProb: float | None = None  # 0..1
    classification: bool | None = None
    classificationLabel: str | None = None
    modelVersion: str | None = None
    notes: str | None = None


def fetch_article_from_url(url: str) -> tuple[str, str | None]:
    try:
        html, _final_url = fetch_html(url)
    except UnsafeURLError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except FetchError as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch article URL: {e}")
    soup = BeautifulSoup(html, "html.parser")  # bytes: lets bs4 detect the encoding
    article_text = " ".join([p.get_text(" ", strip=True) for p in soup.find_all("p")])
    title_tag = soup.find("title")
    return article_text, title_tag.get_text(strip=True) if title_tag else None


def predict_with_random_forest(text: str) -> float:
    vec = models["bow"].transform([text])
    return float(models["rf"].predict_proba(vec)[0][1])


def build_response(url: str, title: str | None, rubric: Dict[str, float], rf_prob: float) -> ScoreResponse:
    """Combine the rubric (0..1 each) and the classifier probability into the API response."""
    avg = sum(rubric.values()) / len(rubric)
    combined = RUBRIC_WEIGHT * avg + (1 - RUBRIC_WEIGHT) * rf_prob  # 0..1
    cat_weight = RUBRIC_WEIGHT / len(rubric)  # display weight: rubric share split evenly
    categories = [
        ScoreCategory(
            id=re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-"),
            label=label,
            weight=cat_weight,
            score=round(value * 100, 2),
        )
        for label, value in rubric.items()
    ]
    is_true = combined >= TRUE_THRESHOLD
    return ScoreResponse(
        url=url,
        title=title,
        categories=categories,
        total=round(combined * 100, 2),
        rfProb=round(rf_prob, 4),
        classification=is_true,
        classificationLabel="True" if is_true else "False",
        modelVersion=MODEL_VERSION,
    )


app = FastAPI(title="Article Rubric Scorer", lifespan=lifespan)


@app.post("/score", response_model=ScoreResponse)
def score(req: ScoreRequest):
    if not req.url or not req.url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="Invalid url")

    text, title = fetch_article_from_url(req.url)
    if not text or len(text) < 100:
        raise HTTPException(status_code=422, detail="Article text too short")

    return build_response(req.url, title, evaluate(text), predict_with_random_forest(text))


@app.get("/")
def health():
    return {"status": "ok", "modelsLoaded": "rf" in models and "bow" in models}
