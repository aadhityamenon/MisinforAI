/**
 * Plain-language notes on what each criterion actually measures. These are
 * deliberately literal: they describe the signal, not what we wish it meant.
 */
const EXPLAINERS: Record<string, string> = {
  "factual-accuracy": "How much the writing reads like factual reporting rather than opinion. A language model's read, not a fact-check.",
  "author-credibility": "How many named people the article cites or quotes.",
  "emotional-language": "The overall tone. Heavily negative wording lowers this.",
  "extreme-statements": "Fewer superlatives like \"worst\", \"best\" or \"amazing\" scores higher.",
  objectivity: "Fewer adverbs and loaded descriptive words scores higher.",
  "language-style": "Fewer casual contractions (can't, it's, won't) scores higher.",
  "sentence-complexity": "Based on average sentence length.",
  "topic-consistency": "Based on the subject keywords the article uses (science, health, politics, and so on).",
  readability: "Highest around a 10th-grade reading level.",
  "balanced-coverage": "Whether the piece reads as presenting more than one side.",
  bias: "Fewer absolutes like \"always\", \"never\" or \"totally\" scores higher.",
};

interface Props {
  id: string;
  label: string;
  score: number; // 0..100
  details?: string;
}

export default function CriterionRow({ id, label, score, details }: Props) {
  const value = Math.max(0, Math.min(100, Math.round(score)));
  const note = details || EXPLAINERS[id];
  return (
    <li className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 border-t border-border py-4 first:border-t-0">
      <div className="min-w-0">
        <h3 className="font-semibold">{label}</h3>
        {note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
      </div>
      <div className="text-right text-lg font-semibold">
        {value}
        <span className="text-sm font-normal text-muted-foreground">/100</span>
      </div>
      {/* Meter: ink fill on a lighter track, 0..100 */}
      <div
        className="col-span-2 mt-3 h-1.5 overflow-hidden rounded-full bg-secondary"
        role="meter"
        aria-label={`${label} score`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <div className="h-full rounded-full bg-foreground" style={{ width: `${value}%` }} />
      </div>
    </li>
  );
}
