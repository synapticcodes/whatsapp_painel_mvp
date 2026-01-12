import crypto from 'crypto';

type Jwk = {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
  use?: string;
};

type JwtPayload = {
  sub?: string;
  exp?: number;
  nbf?: number;
  iss?: string;
  [key: string]: unknown;
};

let cachedJwks: { keys: Jwk[]; fetchedAt: number } | null = null;
const cacheTtlMs = 10 * 60 * 1000;

function base64UrlToBuffer(input: string) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

function parseJwt(token: string) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid token format');
  }
  const header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8')) as {
    kid?: string;
    alg?: string;
    typ?: string;
  };
  const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8')) as JwtPayload;
  const signature = base64UrlToBuffer(parts[2]);
  return { header, payload, signature, signingInput: `${parts[0]}.${parts[1]}` };
}

async function fetchJwks(authUrl: string) {
  const now = Date.now();
  if (cachedJwks && now - cachedJwks.fetchedAt < cacheTtlMs) {
    return cachedJwks.keys;
  }
  const response = await fetch(`${authUrl}/.well-known/jwks.json`);
  if (!response.ok) {
    throw new Error('Failed to fetch JWKS');
  }
  const data = (await response.json()) as { keys: Jwk[] };
  cachedJwks = { keys: data.keys, fetchedAt: now };
  return data.keys;
}

function verifySignature(params: {
  signingInput: string;
  signature: Buffer;
  jwk: Jwk;
}) {
  const { signingInput, signature, jwk } = params;
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  return crypto.verify('RSA-SHA256', Buffer.from(signingInput), key, signature);
}

export async function verifyNeonJwt(token: string) {
  const authUrl = process.env.NEON_AUTH_URL;
  if (!authUrl) {
    throw new Error('NEON_AUTH_URL is required');
  }

  const { header, payload, signature, signingInput } = parseJwt(token);
  if (!header.kid) {
    throw new Error('Missing token kid');
  }

  const keys = await fetchJwks(authUrl);
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) {
    throw new Error('Unknown token kid');
  }

  const isValid = verifySignature({ signingInput, signature, jwk });
  if (!isValid) {
    throw new Error('Invalid token signature');
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.nbf && payload.nbf > now) {
    throw new Error('Token not active yet');
  }
  if (payload.exp && payload.exp < now) {
    throw new Error('Token expired');
  }

  return payload;
}

export async function verifyNeonSessionToken(token: string) {
  const authUrl = process.env.NEON_AUTH_URL;
  if (!authUrl) {
    throw new Error('NEON_AUTH_URL is required');
  }
  const url = authUrl.endsWith('/') ? `${authUrl}get-session` : `${authUrl}/get-session`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    throw new Error('Invalid session token');
  }
  return response.json();
}
