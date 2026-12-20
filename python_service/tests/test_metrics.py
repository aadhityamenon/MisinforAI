"""Tests for the rubric metrics.

Tests marked xfail describe what a metric is *meant* to measure but currently
doesn't (see the code review). xfail_strict is on, so when a metric is fixed
its test starts passing, pytest reports it, and the marker should be removed.
"""

import pytest

import metrics


def in_range(x: float) -> bool:
    return 0.0 <= x <= 1.0


# --- keyword metrics -------------------------------------------------------


def test_bias_counts_absolute_words():
    assert metrics.detect_bias("The plan was reviewed by the council.") == 1.0
    assert metrics.detect_bias("They always lie and never stop.") == pytest.approx(0.8)
    assert metrics.detect_bias("always " * 20) == 0.0  # floors at 0


def test_extreme_statements_counts_superlatives():
    assert metrics.detect_extreme_statements("Rainfall was near average.") == 1.0
    assert metrics.detect_extreme_statements("The best and the worst.") == pytest.approx(0.6)
    assert metrics.detect_extreme_statements("amazing " * 10) == 0.0


def test_language_formality_counts_contractions():
    assert metrics.measure_language_formality("The committee did not agree.") == 1.0
    assert metrics.measure_language_formality("It's true, I'm sure, can't argue.") < 1.0
    assert metrics.measure_language_formality("can't " * 10) == 0.0


# --- structure metrics -----------------------------------------------------


def test_sentence_complexity_rises_with_sentence_length():
    short = "Prices rose. Rents fell. People moved. "
    long_ = "Prices across the region rose sharply over the last quarter as demand outpaced the limited supply of housing. "
    assert metrics.calculate_sentence_complexity(short) < metrics.calculate_sentence_complexity(long_)
    assert metrics.calculate_sentence_complexity("") == 0.0


def test_readability_is_bounded_and_handles_empty_text():
    text = "The city council approved the budget on Tuesday after a long debate. " * 5
    assert in_range(metrics.calculate_readability(text))
    assert in_range(metrics.calculate_readability(""))


def test_preprocess_removes_stopwords_and_punctuation():
    assert metrics.preprocess_text("The Senate, after a vote, passed it!") == "senate vote passed"


def test_topic_consistency_is_zero_without_topic_words():
    assert metrics.calculate_topic_consistency("A cat sat on a mat.") == 0.0


@pytest.mark.xfail(reason="Known bug: scores rise as an article jumps between MORE topics")
def test_topic_consistency_prefers_a_focused_article():
    focused = "Health officials said the health plan improves public health."
    scattered = "Health, politics, science and business all featured."
    assert metrics.calculate_topic_consistency(focused) > metrics.calculate_topic_consistency(scattered)


# --- tone metrics ----------------------------------------------------------


def test_emotional_language_is_bounded():
    assert in_range(metrics.calculate_emotional_language("The meeting is on Monday."))


@pytest.mark.xfail(reason="Known bug: measures positive sentiment, so calm reports of bad news score low")
def test_emotional_language_does_not_reward_hype_over_calm_reporting():
    calm_bad_news = "The flood killed 12 people and destroyed 300 homes, officials said."
    hype = "This amazing, wonderful, incredible product is the best thing ever!"
    assert metrics.calculate_emotional_language(calm_bad_news) > metrics.calculate_emotional_language(hype)


def test_objectivity_penalises_descriptive_words():
    plain = metrics.preprocess_text("The council met and voted on the budget.")
    loaded = metrics.preprocess_text("The council aggressively and massively voted.")
    assert metrics.calculate_objectivity(plain) > metrics.calculate_objectivity(loaded)
    assert metrics.calculate_objectivity("") == 0.0


@pytest.mark.xfail(reason="Known bug: any word ending in -ly/-ive counts, e.g. 'only', 'family', 'live'")
def test_objectivity_ignores_ordinary_words_that_end_in_ly_or_ive():
    assert metrics.calculate_objectivity("only family members live nearby") == 1.0


# --- model-backed metrics (models replaced with fakes) ---------------------


class FakeNER:
    """Returns one PER entity for every capitalised name in `names` found in the chunk."""

    def __init__(self, names):
        self.names = names
        self.calls = 0

    def __call__(self, chunk):
        self.calls += 1
        return [{"entity_group": "PER", "word": n} for n in self.names if n in chunk.split()]


def test_author_credibility_counts_people_and_caps_at_three(monkeypatch):
    ner = FakeNER(["Alice", "Bob", "Carol", "Dan"])
    monkeypatch.setattr(metrics, "ner_model", lambda: ner)
    assert metrics.calculate_author_credibility("Alice spoke.") == pytest.approx(1 / 3)
    assert metrics.calculate_author_credibility("Alice Bob Carol Dan spoke.") == 1.0


def test_author_credibility_reads_past_the_first_chunk_and_stops_early(monkeypatch):
    ner = FakeNER(["Alice", "Bob", "Carol"])
    monkeypatch.setattr(metrics, "ner_model", lambda: ner)
    filler = "word " * metrics.NER_CHUNK_WORDS
    # People only appear in the 3rd chunk; nothing after it should be read.
    text = filler * 2 + "Alice Bob Carol " + filler * 5
    assert metrics.calculate_author_credibility(text) == 1.0
    assert ner.calls == 3


def test_author_credibility_scan_is_bounded(monkeypatch):
    ner = FakeNER([])
    monkeypatch.setattr(metrics, "ner_model", lambda: ner)
    metrics.calculate_author_credibility("word " * 50_000)
    assert ner.calls == metrics.NER_MAX_WORDS // metrics.NER_CHUNK_WORDS


def fake_zero_shot(scores):
    def classify(text, candidate_labels, **kwargs):
        return {"labels": list(candidate_labels), "scores": [scores[l] for l in candidate_labels]}

    return classify


def test_factual_and_balanced_read_the_right_label(monkeypatch):
    monkeypatch.setattr(
        metrics, "zero_shot_model",
        lambda: fake_zero_shot({"fact": 0.8, "opinion": 0.2, "balanced": 0.3, "biased": 0.7}),
    )
    assert metrics.measure_factual_accuracy("text") == pytest.approx(0.8)
    assert metrics.calculate_balanced_coverage("text") == pytest.approx(0.3)


def test_evaluate_returns_all_eleven_metrics_in_range(monkeypatch):
    monkeypatch.setattr(metrics, "ner_model", lambda: FakeNER(["Alice"]))
    monkeypatch.setattr(
        metrics, "zero_shot_model",
        lambda: fake_zero_shot({"fact": 0.6, "opinion": 0.4, "balanced": 0.5, "biased": 0.5}),
    )
    result = metrics.evaluate("Alice said the health budget passed on Tuesday after a long debate. " * 10)
    assert len(result) == 11
    assert all(in_range(v) for v in result.values())
