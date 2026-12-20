import "dotenv/config";
import express from "express";
import cors from "cors";
import { handleScore } from "./routes/score.js";

export function createServer() {
  const app = express();

  // Middleware
  app.use(cors());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", pythonService: Boolean(process.env.PYTHON_API_URL) });
  });
  app.post("/api/score", handleScore);

  return app;
}
