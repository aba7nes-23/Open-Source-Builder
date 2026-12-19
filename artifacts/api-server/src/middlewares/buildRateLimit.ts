import type { RequestHandler } from "express";

const rateWindowMs = 60 * 60 * 1000;
const buildRequests = new Map<string, { count: number; resetAt: number }>();

export const buildRateLimit: RequestHandler = (req, res, next) => {
  if (req.method !== "POST") {
    next();
    return;
  }

  const now = Date.now();
  for (const [key, value] of buildRequests) {
    if (value.resetAt <= now) buildRequests.delete(key);
  }

  const key = req.ip || "unknown";
  const current = buildRequests.get(key);
  if (current && current.count >= 4 && current.resetAt > now) {
    res.setHeader("Retry-After", Math.ceil((current.resetAt - now) / 1000));
    res.status(429).json({ error: "Build limit reached. Try again later." });
    return;
  }

  buildRequests.set(
    key,
    current && current.resetAt > now
      ? { count: current.count + 1, resetAt: current.resetAt }
      : { count: 1, resetAt: now + rateWindowMs },
  );
  next();
};
