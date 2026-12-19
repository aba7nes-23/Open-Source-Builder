import type { RequestHandler } from "express";

const rateWindowMs = 60 * 60 * 1000;
const buildRequests = new Map<string, { count: number; resetAt: number }>();
const userBuildRequests = new Map<string, { count: number; resetAt: number }>();
const buildLimit = 4;
const maxTrackedActors = 10_000;

function pruneExpired(
  requests: Map<string, { count: number; resetAt: number }>,
  now: number,
) {
  for (const [key, value] of requests) {
    if (value.resetAt <= now) requests.delete(key);
  }
}

export const buildRateLimit: RequestHandler = (req, res, next) => {
  if (req.method !== "POST") {
    next();
    return;
  }

  const now = Date.now();
  pruneExpired(buildRequests, now);

  const key = req.ip || "unknown";
  const current = buildRequests.get(key);
  if (current && current.count >= buildLimit && current.resetAt > now) {
    res.setHeader("Retry-After", Math.ceil((current.resetAt - now) / 1000));
    res.status(429).json({ error: "Build limit reached. Try again later." });
    return;
  }
  if (!current && buildRequests.size >= maxTrackedActors) {
    res.status(503).json({ error: "Build service is temporarily busy. Try again later." });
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

export const userBuildRateLimit: RequestHandler = (_req, res, next) => {
  const userId: unknown = res.locals.userId;
  if (typeof userId !== "string" || userId.length === 0) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  const now = Date.now();
  pruneExpired(userBuildRequests, now);
  const current = userBuildRequests.get(userId);
  if (current && current.count >= buildLimit && current.resetAt > now) {
    res.setHeader("Retry-After", Math.ceil((current.resetAt - now) / 1000));
    res.status(429).json({ error: "Your hourly build limit has been reached. Try again later." });
    return;
  }
  if (!current && userBuildRequests.size >= maxTrackedActors) {
    res.status(503).json({ error: "Build service is temporarily busy. Try again later." });
    return;
  }

  userBuildRequests.set(
    userId,
    current && current.resetAt > now
      ? { count: current.count + 1, resetAt: current.resetAt }
      : { count: 1, resetAt: now + rateWindowMs },
  );
  next();
};
