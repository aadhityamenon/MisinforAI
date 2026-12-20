import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("../lib/safe-fetch.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/safe-fetch.js")>();
  return { ...actual, safeFetchHtml: vi.fn() };
});

import { FetchError, UnsafeUrlError, safeFetchHtml } from "../lib/safe-fetch.js";
import { computeHeuristicScores, handleScore } from "./score.js";

const ARTICLE_HTML = `<html><head><title>Budget passes</title></head><body>
  <p>By Jane Doe. The council approved the budget on Tuesday after a long debate.</p>
  <p>However, critics said the data behind the study was limited. Both sides agreed to review the results.</p>
</body></html>`;

function call(body: unknown) {
  const res = {
    statusCode: 200,
    body: undefined as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return Promise.resolve(handleScore({ body } as Request, res as unknown as Response, () => {})).then(() => res);
}

describe("computeHeuristicScores", () => {
  it("returns 11 categories with scores in 0..100 and weights summing to 70%", () => {
    const r = computeHeuristicScores("The council approved the budget. However, critics disagreed.");
    expect(r.categories).toHaveLength(11);
    for (const c of r.categories) {
      expect(c.score).toBeGreaterThanOrEqual(0);
      expect(c.score).toBeLessThanOrEqual(100);
      expect(c.id).toMatch(/^[a-z0-9-]+$/);
    }
    expect(r.categories.reduce((a, c) => a + c.weight, 0)).toBeCloseTo(0.7);
    expect(r.total).toBeGreaterThanOrEqual(0);
    expect(r.total).toBeLessThanOrEqual(100);
  });

  it("scores loaded, emotional writing lower than measured writing", () => {
    const measured = computeHeuristicScores(
      "The study measured results across the dataset. However, the method has limits, and both sides agree.",
    );
    const loaded = computeHeuristicScores(
      "This shocking, unbelievable scandal is the worst disaster ever! Everyone always knew! Totally horrible!",
    );
    expect(loaded.total).toBeLessThan(measured.total);
  });
});

describe("handleScore", () => {
  beforeEach(() => {
    vi.mocked(safeFetchHtml).mockReset();
    delete process.env.PYTHON_API_URL;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.PYTHON_API_URL;
  });

  it("rejects a missing url", async () => {
    const res = await call({});
    expect(res.statusCode).toBe(400);
  });

  it("uses the heuristic and says so when no Python service is configured", async () => {
    vi.mocked(safeFetchHtml).mockResolvedValue({ html: ARTICLE_HTML, finalUrl: "https://news.test/a" });
    const res = await call({ url: "https://news.test/a" });
    expect(res.statusCode).toBe(200);
    expect(res.body.title).toBe("Budget passes");
    expect(res.body.modelVersion).toBe("heuristic-fallback");
    expect(res.body.notes).toMatch(/No PYTHON_API_URL/);
  });

  it("returns the Python service's result when it succeeds", async () => {
    process.env.PYTHON_API_URL = "http://python.internal/score";
    const pyResult = { url: "https://news.test/a", categories: [], total: 64, modelVersion: "fastapi-rf-70-30" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(pyResult), { status: 200 })));
    const res = await call({ url: "https://news.test/a" });
    expect(res.body).toEqual(pyResult);
    expect(safeFetchHtml).not.toHaveBeenCalled();
  });

  it("falls back to the heuristic, labelled honestly, when the Python service fails", async () => {
    process.env.PYTHON_API_URL = "http://python.internal/score";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("boom", { status: 500 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(safeFetchHtml).mockResolvedValue({ html: ARTICLE_HTML, finalUrl: "https://news.test/a" });
    const res = await call({ url: "https://news.test/a" });
    expect(res.statusCode).toBe(200);
    expect(res.body.modelVersion).toBe("heuristic-fallback");
    expect(res.body.notes).toMatch(/Python ML service unavailable/);
  });

  it("returns 400 for internal addresses", async () => {
    vi.mocked(safeFetchHtml).mockRejectedValue(new UnsafeUrlError("URL points to a private or reserved address"));
    const res = await call({ url: "http://169.254.169.254/" });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/private or reserved/);
  });

  it("returns 502 when the page can't be fetched", async () => {
    vi.mocked(safeFetchHtml).mockRejectedValue(new FetchError("Page returned HTTP 404"));
    const res = await call({ url: "https://news.test/missing" });
    expect(res.statusCode).toBe(502);
    expect(res.body.error).toMatch(/HTTP 404/);
  });
});
