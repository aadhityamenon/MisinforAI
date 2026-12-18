import { useState } from "react";
import { TIERS, tierFor, type Tier } from "@/lib/verdict";

interface Props {
  /** The current article's 0..100 score, if one has been scored. */
  score?: number;
}

// Band edges on the 0..100 axis. Integer scores 0-20 fall in the first band,
// 21-50 in the second, and so on, so each block spans from the previous max.
const edges = [0, ...TIERS.map((t) => t.max)];
const widthOf = (i: number) => edges[i + 1] - edges[i];
const rangeLabel = (t: Tier) => `${t.min}–${t.max}`;

export default function ScoreRangeChart({ score }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);
  const current = typeof score === "number" ? tierFor(score) : undefined;
  const marker = typeof score === "number" ? Math.max(0, Math.min(100, Math.round(score))) : undefined;

  // Keep the marker's label inside the chart at either end.
  const markerAlign = marker === undefined ? "" : marker < 10 ? "translate-x-0" : marker > 90 ? "-translate-x-full" : "-translate-x-1/2";

  return (
    <figure aria-labelledby="score-ranges-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="score-ranges-title" className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
          What the score means
        </h2>
        <span className="kicker">Overall score, 0 to 100</span>
      </div>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Every article lands in one of four bands. Where the score falls tells you how much homework to do before you
        trust it.
      </p>

      <div className="relative mt-10">
        {marker !== undefined && current && (
          <div className="pointer-events-none absolute -top-8 bottom-0 z-10" style={{ left: `${marker}%` }}>
            <div className={`absolute top-0 whitespace-nowrap font-mono text-xs font-medium ${markerAlign}`}>
              This article · {marker}
            </div>
            {/* reference line: secondary ink, dashed, runs across the bar */}
            <div className="absolute bottom-6 top-5 -translate-x-1/2 border-l-[1.5px] border-dashed border-foreground/70" />
          </div>
        )}

        {/* Tall segmented bar: 28px, 2px surface gap between blocks, 4px corners. */}
        <div className="flex h-7 gap-[2px]" role="list" aria-label="Score bands">
          {TIERS.map((t, i) => (
            <div
              key={t.id}
              role="listitem"
              tabIndex={0}
              aria-label={`${t.name}: scores ${rangeLabel(t)}. ${t.advice}`}
              onPointerEnter={() => setHovered(i)}
              onPointerLeave={() => setHovered(null)}
              onFocus={() => setHovered(i)}
              onBlur={() => setHovered(null)}
              className="relative flex items-center rounded-[4px] px-2 outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              style={{ flexBasis: `${widthOf(i)}%`, background: t.fill, color: t.ink }}
            >
              <span className="font-mono text-[11px] font-medium tabular-nums">{rangeLabel(t)}</span>
            </div>
          ))}
        </div>

        {hovered !== null && (
          <div
            role="tooltip"
            className="absolute top-10 z-20 w-64 rounded border border-foreground/15 bg-card p-3 text-sm shadow-lg"
            style={{
              left: `${Math.min(edges[hovered] + widthOf(hovered) / 2, 100)}%`,
              transform: `translateX(${hovered === 0 ? "-15%" : hovered === TIERS.length - 1 ? "-85%" : "-50%"})`,
            }}
          >
            <div className="font-semibold text-foreground">{rangeLabel(TIERS[hovered])}</div>
            <div className="text-muted-foreground">{TIERS[hovered].name}</div>
            <p className="mt-1 text-foreground/80">{TIERS[hovered].advice}</p>
          </div>
        )}

        {/* Axis: band edges only. */}
        <div className="relative mt-2 h-4 font-mono text-[11px] tabular-nums text-muted-foreground" aria-hidden>
          {edges.map((e, i) => (
            <span
              key={e}
              className="absolute"
              style={{ left: `${e}%`, transform: i === 0 ? "none" : i === edges.length - 1 ? "translateX(-100%)" : "translateX(-50%)" }}
            >
              {e}
            </span>
          ))}
        </div>
      </div>

      {/* Legend: names in block order, with what to do. Ranges live on the blocks. */}
      <ol className="mt-8 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        {TIERS.map((t) => {
          const isCurrent = current?.id === t.id;
          return (
            <li key={t.id} className={`border-t pt-3 ${isCurrent ? "border-foreground" : "border-border"}`}>
              <div className="flex items-center gap-2">
                <span className="inline-block h-3 w-3 shrink-0 rounded-[2px]" style={{ background: t.fill }} aria-hidden />
                <span className="font-semibold">{t.name}</span>
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">{t.advice}</p>
              {isCurrent && <p className="kicker mt-2 text-foreground">← This article</p>}
            </li>
          );
        })}
      </ol>

      {/* Table view for screen readers. */}
      <table className="sr-only">
        <caption>Score bands</caption>
        <thead>
          <tr>
            <th scope="col">Band</th>
            <th scope="col">Scores</th>
            <th scope="col">What to do</th>
          </tr>
        </thead>
        <tbody>
          {TIERS.map((t) => (
            <tr key={t.id}>
              <th scope="row">{t.name}</th>
              <td>{rangeLabel(t)}</td>
              <td>{t.advice}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
