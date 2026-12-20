# MisinforAI

Paste a link to a news article and MisinforAI scores how credible its writing looks, from 0 to 100, with a breakdown across 11 signals such as sourcing, tone, loaded language and balance.

It looks at *how* an article is written, not whether its claims are true. Treat the score as a reason to look closer, never as a verdict.

This project is the basis of a research paper: [read it here](https://docs.google.com/document/d/1OAHky6uaVVYbb084GjncF5apxJc-1xMG/edit?usp=sharing).

## How it works

```
browser ──► Node/Express server ──► Python scoring service
             (website + /api)         (FastAPI + ML models)
                    │
                    └── fallback: simple keyword scorer if the Python service is unavailable
```

1. The server fetches the article and extracts its text.
2. The Python service scores 11 signals, each from 0 to 1:

   | Signal | What it currently measures |
   |---|---|
   | Factual Accuracy | Whether the writing reads as fact rather than opinion (zero-shot model) |
   | Author Credibility | How many named people the article mentions (named-entity model) |
   | Emotional Language | Overall sentiment (VADER) |
   | Extreme Statements | Superlatives such as "worst" or "amazing" |
   | Objectivity | Share of words ending in -ly / -ive |
   | Language Style | Casual contractions |
   | Sentence Complexity | Average sentence length |
   | Topic Consistency | Variety of subject keywords |
   | Readability | Flesch-Kincaid grade, best around grade 10 |
   | Balanced Coverage | Whether the piece reads as balanced (zero-shot model) |
   | Bias | Absolute words such as "always" or "never" |

3. A random forest classifier trained on labelled articles gives a probability that the article is reliable.
4. **Score = 70% × average of the 11 signals + 30% × classifier probability**, shown on a 0–100 scale:

   | Score | Verdict |
   |---|---|
   | 0–20 | Don't trust this |
   | 21–50 | Proceed with caution |
   | 51–70 | Trustworthy |
   | 71–100 | Almost certainly true |

If no Python service is configured, or it fails, the Node server falls back to a simpler keyword-based scorer, and the result says so.

## Running it locally

You need **Node.js 20+**, **pnpm** (`npm install -g pnpm`) and **Python 3.11+**.

### 1. The website and API server

```bash
git clone https://github.com/aadhityamenon/MisinforAI.git
cd MisinforAI
pnpm install
pnpm dev
```

Open http://localhost:8080. On its own this uses the fallback scorer.

### 2. The Python scoring service (for the real model)

```bash
cd python_service
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --port 8765
```

The first start downloads the classifier files (~85 MB) and the first article downloads two language models (~3 GB in total), so give it a few minutes. After that, scoring a long article takes up to a minute or so on a laptop CPU.

Then point the website at it. Create a `.env` file in the project root:

```bash
PYTHON_API_URL=http://127.0.0.1:8765/score
```

and restart `pnpm dev`.

## Tests

```bash
pnpm test                 # website and server (Vitest)
pnpm typecheck

cd python_service
pip install -r requirements-dev.txt
pytest                    # scoring service
```

A few Python tests are marked `xfail`: they describe what a metric is meant to measure but currently doesn't. When a metric is fixed, its test starts passing and pytest flags it so the marker can be removed.

## Configuration

**Website/server** (`.env` in the project root):

| Variable | Purpose |
|---|---|
| `PYTHON_API_URL` | URL of the Python service's `/score` endpoint. Without it, the fallback scorer is used. |
| `PORT` | Port for the production server (default 3000). |

**Python service** (environment variables, all optional):

| Variable | Purpose |
|---|---|
| `MODEL_CACHE` | Folder for the downloaded classifier files (default: system temp folder). |
| `BOW_URL`, `RF_URL` | Where to download the vectorizer and random forest. |
| `BOW_SHA256`, `RF_SHA256` | Expected SHA-256 of those files. A file that doesn't match is refused, because loading a pickle can run code. **Update these if you retrain the model.** |
| `ZERO_SHOT_MODEL`, `NER_MODEL` | Hugging Face models used by the language-based signals. |

## Production build

```bash
pnpm build
pnpm start    # serves the website and API on PORT (default 3000)
```

## Deploying

**Website and API on Vercel.** The repo is ready to import: [vercel.json](vercel.json) builds the site from `dist/spa` and runs the Express API as a serverless function (`api/index.ts`, up to 5 minutes per request). In Vercel, choose *Add New → Project*, import this GitHub repo and deploy. Every push to `main` then redeploys.

**Python service elsewhere.** Its language models need about 3 GB of memory, more than a Vercel function allows, so host it on a service that runs containers or long-lived Python apps. Then, in Vercel, set the environment variable `PYTHON_API_URL` to its public `/score` URL and redeploy. Without it, the site uses the fallback scorer.

## Project layout

```
client/            React website (Vite + Tailwind)
  pages/Index.tsx    the main page
  components/rubric/ the signal list and score-range chart
  lib/verdict.ts     score bands, shared by the verdict and the chart
api/index.ts       Vercel entry point for the API
server/            Express API
  routes/score.ts    /api/score: calls the Python service or the fallback scorer
  lib/safe-fetch.ts  fetches article pages without reaching internal addresses
shared/api.ts      types shared by the website and server
python_service/    FastAPI scoring service
  app.py             API and model loading
  metrics.py         the 11 signals
  safe_fetch.py      safe article fetching
  model_files.py     verified model downloads
```

## Known limitations

- Several signals are rough proxies; the "What it currently measures" column above is literal. Improving them is ongoing work.
- The score reflects writing style. A well-written false article can score well, and a clumsy true one can score badly.
- The language models make the Python service slow on CPU and need about 3 GB of memory.
