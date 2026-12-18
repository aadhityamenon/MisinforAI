import { useEffect, useRef, useState } from "react";
import { ArrowRight, BadgeCheck, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import CriterionRow from "@/components/rubric/CriterionRow";
import ScoreRangeChart from "@/components/rubric/ScoreRangeChart";
import { tierFor, type Tier } from "@/lib/verdict";
import type { ScoreResponse } from "@shared/api";

const EXAMPLE_URL = "https://en.wikipedia.org/wiki/Misinformation";

// What the backend does, in order. Shown while waiting so the pause feels less blank.
const STEPS = ["Fetching the page", "Pulling out the article text", "Reading it for tone and sourcing", "Adding it all up"];

const STAMP_ICON: Record<Tier["id"], typeof ShieldAlert> = {
  "dont-trust": ShieldAlert,
  caution: TriangleAlert,
  trustworthy: ShieldCheck,
  "very-likely": BadgeCheck,
};

function hostnameOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

async function readError(res: Response) {
  const text = await res.text();
  try {
    const body = JSON.parse(text);
    return body.error || body.detail || text;
  } catch {
    return text || `Request failed (${res.status})`;
  }
}

export default function Index() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScoreResponse | null>(null);
  const reportRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!loading) return;
    setStep(0);
    const id = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 4000);
    return () => clearInterval(id);
  }, [loading]);

  useEffect(() => {
    if (result) reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [result]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const target = url.trim();
    if (!/^https?:\/\//i.test(target)) {
      setError("That doesn't look like a web link. It should start with http:// or https://");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setResult((await res.json()) as ScoreResponse);
    } catch (err: any) {
      setError(err?.message || "Something went wrong. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  };

  const tier = result ? tierFor(result.total) : undefined;
  const signalAvg = result?.categories.length
    ? Math.round(result.categories.reduce((a, c) => a + c.score, 0) / result.categories.length)
    : undefined;
  const StampIcon = tier ? STAMP_ICON[tier.id] : null;

  return (
    <div>
      {/* Hero */}
      <section className="container pt-14 md:pt-20">
        <div className="max-w-3xl">
          <p className="kicker">Read it before you repost it</p>
          <h1 className="mt-4 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl md:text-7xl">
            Before you share it, <span className="italic text-accent">check&nbsp;it.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-foreground/80">
            Paste a link to a news article. MisinforAI reads it the way a skeptical editor would, looking at sourcing,
            tone, loaded language and balance, and gives it a score out of 100.
          </p>

          <form onSubmit={handleSubmit} className="mt-10">
            <label htmlFor="article-url" className="kicker">
              Article link
            </label>
            <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-stretch">
              <input
                id="article-url"
                className="h-14 w-full min-w-0 rounded border border-input bg-card px-4 font-mono text-[15px] shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)] outline-none placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
                placeholder="https://"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
              />
              <button
                type="submit"
                disabled={loading}
                className="group inline-flex h-14 shrink-0 items-center justify-center gap-2 rounded bg-foreground px-6 font-semibold text-background transition hover:bg-accent disabled:cursor-wait disabled:bg-foreground/80"
              >
                {loading ? "Checking…" : "Check this article"}
                {!loading && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
              </button>
            </div>

            <div className="mt-3 min-h-6 text-sm" aria-live="polite">
              {loading ? (
                <span className="font-mono text-muted-foreground">
                  {STEPS[step]}
                  <span className="animate-pulse">…</span>
                  <span className="ml-2 font-sans text-muted-foreground/80">This can take up to a minute.</span>
                </span>
              ) : error ? (
                <span className="text-accent">{error}</span>
              ) : (
                <span className="text-muted-foreground">
                  No link handy?{" "}
                  <button
                    type="button"
                    onClick={() => setUrl(EXAMPLE_URL)}
                    className="underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground"
                  >
                    Try Wikipedia's page on misinformation
                  </button>
                </span>
              )}
            </div>
          </form>
        </div>
      </section>

      {/* Report */}
      {result && tier && (
        <section ref={reportRef} className={`container mt-16 scroll-mt-6 transition-opacity ${loading ? "opacity-50" : ""}`}>
          <div className="border-t-2 border-foreground pt-6">
            <p className="kicker">Report · {hostnameOf(result.url)}</p>
            <h2 className="mt-2 max-w-4xl font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              <a href={result.url} target="_blank" rel="noreferrer" className="hover:underline hover:decoration-2 hover:underline-offset-4">
                {result.title || hostnameOf(result.url)}
              </a>
            </h2>

            <div className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-6">
              <div>
                <div className="kicker">Overall score</div>
                <div className="mt-1 text-7xl font-bold leading-none tracking-tight">
                  {Math.round(result.total)}
                  <span className="ml-1 text-2xl font-medium text-muted-foreground">/100</span>
                </div>
              </div>
              {/* Verdict stamp */}
              <div
                className="inline-flex -rotate-3 items-center gap-2.5 rounded-md border-[3px] px-4 py-2 font-mono text-sm font-medium uppercase tracking-[0.12em]"
                style={{ color: tier.stamp, borderColor: tier.stamp }}
              >
                {StampIcon && <StampIcon className="h-5 w-5" aria-hidden />}
                {tier.name}
              </div>
            </div>
            <p className="mt-5 max-w-2xl text-foreground/80">{tier.advice}</p>
          </div>

          <div className="mt-12 grid gap-12 lg:grid-cols-[1fr_320px]">
            <div>
              <h3 className="kicker border-b border-foreground pb-2">The {result.categories.length} signals</h3>
              <ul>
                {result.categories.map((c) => (
                  <CriterionRow key={c.id} id={c.id} label={c.label} score={c.score} details={c.details} />
                ))}
              </ul>
            </div>

            <aside className="self-start rounded border border-border bg-card p-6 lg:sticky lg:top-6">
              <h3 className="font-display text-xl font-semibold">How we got {Math.round(result.total)}</h3>
              <dl className="mt-4 space-y-4 text-sm">
                {signalAvg !== undefined && (
                  <div>
                    <dt className="flex justify-between">
                      <span className="text-muted-foreground">Average of the signals</span>
                      <span className="font-semibold">{signalAvg}</span>
                    </dt>
                    <dd className="kicker mt-0.5 normal-case tracking-normal">counts for 70%</dd>
                  </div>
                )}
                {typeof result.rfProb === "number" && (
                  <div>
                    <dt className="flex justify-between">
                      <span className="text-muted-foreground">Classifier's confidence</span>
                      <span className="font-semibold">{Math.round(result.rfProb * 100)}%</span>
                    </dt>
                    <dd className="kicker mt-0.5 normal-case tracking-normal">
                      {result.modelVersion === "heuristic-fallback"
                        ? "estimated from the signals, counts for 30%"
                        : "a model trained on labelled articles, counts for 30%"}
                    </dd>
                  </div>
                )}
              </dl>
              {result.notes && (
                <p className="mt-5 border-t border-border pt-4 text-sm text-accent">{result.notes}</p>
              )}
              <p className="kicker mt-5 normal-case tracking-normal">Model: {result.modelVersion || "unknown"}</p>
            </aside>
          </div>
        </section>
      )}

      {/* Score ranges */}
      <section className="container mt-20">
        <div className="border-t-2 border-foreground pt-6">
          <ScoreRangeChart score={result?.total} />
        </div>
      </section>
    </div>
  );
}
