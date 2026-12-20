"""The rubric: each function scores one property of an article's text, 0..1.

Kept separate from app.py so the metrics can be tested without downloading
or loading the classifier. The transformer models are only loaded the first
time a metric needs them.
"""

from __future__ import annotations

import os
import re
from typing import Dict

import nltk
import textstat
from nltk.corpus import stopwords
from nltk.sentiment.vader import SentimentIntensityAnalyzer
from nltk.tokenize import word_tokenize

# nltk.data.find needs the resource path; NLTK 3.9 tokenizers use punkt_tab.
for _path, _pkg in [
    ("tokenizers/punkt_tab", "punkt_tab"),
    ("corpora/stopwords", "stopwords"),
    ("sentiment/vader_lexicon.zip", "vader_lexicon"),
]:
    try:
        nltk.data.find(_path)
    except LookupError:
        nltk.download(_pkg, quiet=True)

stop_words = set(stopwords.words("english"))
sia = SentimentIntensityAnalyzer()

# Models are pinned (these are the transformers defaults) so a library upgrade
# cannot silently change scores.
ZERO_SHOT_MODEL = os.getenv("ZERO_SHOT_MODEL", "facebook/bart-large-mnli")
NER_MODEL = os.getenv("NER_MODEL", "dbmdz/bert-large-cased-finetuned-conll03-english")
_zero_shot = None
_ner = None


def zero_shot_model():
    global _zero_shot
    if _zero_shot is None:
        from transformers import pipeline

        _zero_shot = pipeline("zero-shot-classification", model=ZERO_SHOT_MODEL)
    return _zero_shot


def ner_model():
    global _ner
    if _ner is None:
        from transformers import pipeline

        _ner = pipeline("ner", model=NER_MODEL, aggregation_strategy="simple")
    return _ner


def preprocess_text(text: str) -> str:
    text = text.lower()
    tokens = word_tokenize(text)
    tokens = [t for t in tokens if t.isalpha() and t not in stop_words]
    return " ".join(tokens)


def calculate_emotional_language(text: str) -> float:
    s = sia.polarity_scores(text)
    net = s.get("pos", 0) - s.get("neg", 0)
    scaled = (net + 1) / 2
    return max(0.0, min(1.0, scaled))


def calculate_objectivity(text_processed: str) -> float:
    words = text_processed.split()
    if not words:
        return 0.0
    adjectives = sum(1 for w in words if w.endswith("ly") or w.endswith("ive"))
    return max(0.0, min(1.0, 1 - adjectives / max(1, len(words))))


def detect_bias(text: str) -> float:
    keywords = {"always", "never", "completely", "totally", "only"}
    count = sum(1 for w in word_tokenize(text.lower()) if w in keywords)
    return 1 - min(1.0, count / 10.0)


def detect_extreme_statements(text: str) -> float:
    keywords = {"worst", "best", "amazing", "horrible"}
    count = sum(1 for w in word_tokenize(text.lower()) if w in keywords)
    return 1 - min(1.0, count / 5.0)


def calculate_readability(text: str) -> float:
    try:
        grade = textstat.flesch_kincaid_grade(text)
        scaled = grade / 20.0
        return max(0.0, min(1.0, 1 - abs(scaled - 0.5) * 2))
    except Exception:
        return 0.5


def calculate_topic_consistency(text: str) -> float:
    topics = re.findall(r"\b(computer|technology|politics|economics|science|culture|health|business)\b", text, flags=re.IGNORECASE)
    return (len(set(map(str.lower, topics))) / len(topics)) if topics else 0.0


def calculate_sentence_complexity(text: str, min_len: int = 1, max_len: int = 50) -> float:
    sentences = re.split(r"[.!?]+\s", text)
    lens = [len(s.split()) for s in sentences if s.strip()]
    if not lens:
        return 0.0
    avg = sum(lens) / len(lens)
    scaled = (avg - min_len) / (max_len - min_len)
    return max(0.0, min(1.0, scaled))


def measure_factual_accuracy(text: str) -> float:
    zs = zero_shot_model()
    res = zs(text, candidate_labels=["fact", "opinion"])
    labels = [l.lower() for l in res["labels"]]
    if "fact" in labels:
        return float(res["scores"][labels.index("fact")])
    return 0.5


NER_CHUNK_WORDS = 250  # comfortably under the model's 512-token limit
PEOPLE_FOR_FULL_SCORE = 3
NER_MAX_WORDS = 2000  # bounds the worst case (an article that names nobody)


def calculate_author_credibility(text: str) -> float:
    # The model only sees 512 tokens at a time, so read the article in chunks.
    # The score caps at PEOPLE_FOR_FULL_SCORE, so stop as soon as that many are
    # found: same result as scanning everything, without running a large model
    # over a 10,000-word article.
    words = text.split()[:NER_MAX_WORDS]
    people = 0
    for start in range(0, len(words), NER_CHUNK_WORDS):
        chunk = " ".join(words[start : start + NER_CHUNK_WORDS])
        people += sum(1 for e in ner_model()(chunk) if e.get("entity_group") == "PER")
        if people >= PEOPLE_FOR_FULL_SCORE:
            break
    return min(people / PEOPLE_FOR_FULL_SCORE, 1.0)


def measure_language_formality(text: str) -> float:
    contractions = re.findall(r"\b(can't|won't|n't|it's|i'm|he's|she's)\b", text.lower())
    return 1 - min(len(contractions) / 5.0, 1.0)


def calculate_balanced_coverage(text: str) -> float:
    zs = zero_shot_model()
    res = zs(text, candidate_labels=["balanced", "biased"], hypothesis_template="This article is {}.")
    labels = [l.lower() for l in res["labels"]]
    if "balanced" in labels:
        return float(res["scores"][labels.index("balanced")])
    return 0.5


def evaluate(text: str) -> Dict[str, float]:
    processed = preprocess_text(text)
    return {
        "Factual Accuracy": measure_factual_accuracy(text),
        "Author Credibility": calculate_author_credibility(text),
        "Emotional Language": calculate_emotional_language(text),
        "Extreme Statements": detect_extreme_statements(text),
        "Objectivity": calculate_objectivity(processed),
        "Language Style": measure_language_formality(text),
        "Sentence Complexity": calculate_sentence_complexity(text),
        "Topic Consistency": calculate_topic_consistency(text),
        "Readability": calculate_readability(text),
        "Balanced Coverage": calculate_balanced_coverage(text),
        "Bias": detect_bias(text),
    }
