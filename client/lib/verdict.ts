/**
 * The score bands. The verdict shown for an article and the score-range chart
 * both read from this list, so they can never disagree.
 *
 * Colors are a diverging red <-> blue scale (two steps per arm), checked with the
 * dataviz validator on the page surface. `ink` is the text color for a label
 * printed inside the colored block; `stamp` is a darker step for text on paper.
 */
export interface Tier {
  id: "dont-trust" | "caution" | "trustworthy" | "very-likely";
  name: string;
  min: number; // inclusive, on the rounded 0..100 score
  max: number; // inclusive
  advice: string;
  fill: string;
  ink: string;
  stamp: string;
}

export const TIERS: Tier[] = [
  {
    id: "dont-trust",
    name: "Don't trust this",
    min: 0,
    max: 20,
    advice: "Lots of red flags. Find the story somewhere else before you believe or share it.",
    fill: "#c8322f",
    ink: "#ffffff",
    stamp: "#a3261f",
  },
  {
    id: "caution",
    name: "Proceed with caution",
    min: 21,
    max: 50,
    advice: "Mixed signals. Check the key claims against a source you already trust.",
    fill: "#ec8580",
    ink: "#0b0b0b",
    stamp: "#a3261f",
  },
  {
    id: "trustworthy",
    name: "Trustworthy",
    min: 51,
    max: 70,
    advice: "Reads like careful reporting. Still worth a glance at who published it.",
    fill: "#6aabf1",
    ink: "#0b0b0b",
    stamp: "#154f96",
  },
  {
    id: "very-likely",
    name: "Almost certainly true",
    min: 71,
    max: 100,
    advice: "Strong signals across the board. The writing looks like solid, sourced journalism.",
    fill: "#1b64be",
    ink: "#ffffff",
    stamp: "#154f96",
  },
];

export function tierFor(score: number): Tier {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  return TIERS.find((t) => s >= t.min && s <= t.max) ?? TIERS[0];
}
