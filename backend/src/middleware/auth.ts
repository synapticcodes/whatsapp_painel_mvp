import type { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import { verifyNeonJwt, verifyNeonSessionToken } from './neonAuth';

type Credentials = { user: string; pass: string };

function parseBasicAuth(authHeader: string): Credentials | null {
  if (!authHeader.startsWith('Basic ')) {
    return null;
  }
  const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator === -1) {
    return null;
  }
  return {
    user: decoded.slice(0, separator),
    pass: decoded.slice(separator + 1),
  };
}

function isValidBasicAuthHeader(authHeader?: string): boolean {
  if (!authHeader) {
    return false;
  }
  const creds = parseBasicAuth(authHeader);
  if (!creds) {
    return false;
  }
  return (
    creds.user === process.env.BASIC_AUTH_USER &&
    creds.pass === process.env.BASIC_AUTH_PASS
  );
}

function isValidN8nSecret(req: Request): boolean {
  const secret = process.env.N8N_WEBHOOK_SECRET;
  const header = req.header('x-n8n-webhook-secret');
  if (!secret || !header) {
    return false;
  }
  const secretBuffer = Buffer.from(secret, 'utf8');
  const headerBuffer = Buffer.from(header, 'utf8');
  if (secretBuffer.length !== headerBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(secretBuffer, headerBuffer);
}

async function isValidBearer(authHeader?: string) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const token = authHeader.slice(7);
  try {
    await verifyNeonJwt(token);
    return true;
  } catch {
    await verifyNeonSessionToken(token);
    return true;
  }
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (req.method === 'POST' && req.path === '/messages/n8n' && isValidN8nSecret(req)) {
    return next();
  }
  try {
    if (await isValidBearer(authHeader)) {
      return next();
    }
  } catch {
    return res.status(401).send('Unauthorized');
  }

  if (isValidBasicAuthHeader(authHeader)) {
    return next();
  }

  return res.status(401).send('Unauthorized');
}
