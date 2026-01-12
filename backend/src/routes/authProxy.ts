import express from 'express';
import { logError } from '../utils/logger';

const router = express.Router();

function getTargetUrl(req: express.Request) {
  const authUrl = process.env.NEON_AUTH_URL;
  if (!authUrl) {
    throw new Error('NEON_AUTH_URL is required');
  }
  const base = authUrl.endsWith('/') ? authUrl.slice(0, -1) : authUrl;
  const path = req.path.startsWith('/') ? req.path : `/${req.path}`;
  return `${base}${path}`;
}

router.use(async (req, res) => {
  let targetUrl: string;
  try {
    targetUrl = getTargetUrl(req);
  } catch (err) {
    return res.status(500).json({ error: { message: (err as Error).message } });
  }

  const headers: Record<string, string> = {};
  const authHeader = req.header('authorization');
  if (authHeader) {
    headers.Authorization = authHeader;
  }
  if (req.header('content-type')) {
    headers['Content-Type'] = req.header('content-type') as string;
  }
  const neonClientInfo = req.header('x-neon-client-info');
  if (neonClientInfo) {
    headers['X-Neon-Client-Info'] = neonClientInfo;
  }
  const cookieHeader = req.header('cookie');
  if (cookieHeader) {
    headers.Cookie = cookieHeader;
  }

  try {
    const response = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : JSON.stringify(req.body),
    });
    const text = await response.text();
    res.status(response.status);
    const contentType = response.headers.get('content-type');
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) {
      res.setHeader('Set-Cookie', setCookie);
    }
    return res.send(text);
  } catch (err) {
    logError({
      event_type: 'auth_proxy_failed',
      request_id: req.requestId,
      error: (err as Error).message,
    });
    return res.status(502).json({ error: { message: 'Auth proxy failed' } });
  }
});

export default router;
