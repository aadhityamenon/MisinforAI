// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json)
// and handled by the same Express app used in development and `pnpm start`.
import { createServer } from "../server/index.js";

export default createServer();
