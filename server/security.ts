import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function hasDangerousKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousKeys(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) return true;
    if (hasDangerousKeys(obj[key], depth + 1)) return true;
  }
  return false;
}

export function blockPrototypePollution(req: Request, res: Response, next: NextFunction): void {
  if (hasDangerousKeys(req.body) || hasDangerousKeys(req.query)) {
    res.status(400).json({ error: 'Invalid payload structure detected.' });
    return;
  }
  next();
}

export function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (isProd) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
    );
  }
  const requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);
  (req as Request & { requestId?: string }).requestId = requestId;
  next();
}

const SUSPICIOUS_PATH_PATTERNS = [
  /\/\.env(\b|\.)/i,
  /\/\.git(\b|\/)/i,
  /\/\.aws(\b|\/)/i,
  /\/\.ssh(\b|\/)/i,
  /\/wp-admin(\b|\/)/i,
  /\/wp-login\.php/i,
  /\/xmlrpc\.php/i,
  /\/phpinfo\.php/i,
  /\/server-status/i,
  /\/actuator(\b|\/)/i,
  /\/dump\.sql/i,
  /\/backup\.zip/i,
  /\.bak$/i,
  /\.\.[/\\]/,
];

export function blockSuspiciousProbes(req: Request, res: Response, next: NextFunction): void {
  let decoded = req.path;
  try {
    decoded = decodeURIComponent(req.path);
  } catch {
    res.status(400).json({ error: 'Malformed request path.' });
    return;
  }

  for (const pattern of SUSPICIOUS_PATH_PATTERNS) {
    if (pattern.test(req.path) || pattern.test(decoded)) {
      logStructured('security_probe_blocked', {
        requestId: (req as Request & { requestId?: string }).requestId,
        method: req.method,
        path: req.path.slice(0, 120),
      });
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
  }
  next();
}

export function logStructured(event: string, data: Record<string, unknown>): void {
  const safe: Record<string, unknown> = {
    ts: new Date().toISOString(),
    event,
  };
  for (const [key, val] of Object.entries(data)) {
    if (/password|token|secret|authorization|cookie/i.test(key)) continue;
    safe[key] = val;
  }
  if (process.env.NODE_ENV !== 'test') {
    console.log(JSON.stringify(safe));
  }
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }
  const start = Date.now();
  res.on('finish', () => {
    logStructured('api_request', {
      requestId: (req as Request & { requestId?: string }).requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - start,
    });
  });
  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (buckets.size > 2000) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) buckets.delete(k);
      }
    }

    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').toString();
    const key = `${options.keyPrefix}:${clientIp}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many attempts. For security, please wait ${retryAfterSec} seconds before trying again.`,
        retryAfter: retryAfterSec,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

interface IdempotencyEntry {
  status: number;
  body: unknown;
  expiresAt: number;
}

const idempotencyCache = new Map<string, IdempotencyEntry>();

export function getIdempotentResponse(scopeKey: string): IdempotencyEntry | undefined {
  const now = Date.now();
  if (idempotencyCache.size > 1000) {
    for (const [k, v] of idempotencyCache.entries()) {
      if (v.expiresAt <= now) idempotencyCache.delete(k);
    }
  }
  const hit = idempotencyCache.get(scopeKey);
  if (hit && hit.expiresAt > now) return hit;
  return undefined;
}

export function storeIdempotentResponse(scopeKey: string, status: number, body: unknown): void {
  idempotencyCache.set(scopeKey, {
    status,
    body,
    expiresAt: Date.now() + 1000 * 60 * 10, // 10 minutes
  });
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
