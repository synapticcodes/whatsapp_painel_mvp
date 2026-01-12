import type { NextFunction, Request, Response } from 'express';

type RateEntry = { count: number; resetAt: number };

const windowMs = 60_000;
const maxRequests = 10;
const store = new Map<string, RateEntry>();

export function rateLimit(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = store.get(key);

  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return next();
  }

  if (entry.count >= maxRequests) {
    res.set('Retry-After', Math.ceil((entry.resetAt - now) / 1000).toString());
    return res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please retry later.',
      },
    });
  }

  entry.count += 1;
  store.set(key, entry);
  return next();
}
