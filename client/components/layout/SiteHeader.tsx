import { Link } from "react-router-dom";

const today = new Date().toLocaleDateString("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

export default function SiteHeader() {
  return (
    <header className="container pt-6">
      <div className="flex items-center justify-between gap-4 pb-3">
        <span className="kicker hidden sm:inline">{today}</span>
        <span className="kicker">Credibility desk</span>
      </div>
      <div className="border-y-2 border-foreground py-4 text-center">
        <Link to="/" className="inline-block font-display text-4xl font-semibold tracking-tight sm:text-5xl">
          Misinfor<span className="italic text-accent">AI</span>
        </Link>
      </div>
      <div className="mt-[3px] border-t border-foreground" />
    </header>
  );
}
