import express from 'express';
import http from 'http';
import crypto from 'crypto';
import { rawBodyJson } from './middleware/rawBody';
import { authMiddleware } from './middleware/auth';
import apiRouter from './routes/api';
import authProxyRouter from './routes/authProxy';
import webhookRouter from './routes/webhook';
import { initSocket } from './realtime/socket';
import { pool } from './db/pool';
import { logError, logWarn } from './utils/logger';

export function createServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    req.requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigin = process.env.FRONTEND_ORIGIN;
    if (origin && allowedOrigin && origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Neon-Client-Info'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') {
      return res.status(204).send();
    }
    return next();
  });

  app.get('/healthz', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', db: true });
    } catch (err) {
      res.status(503).json({ status: 'error', db: false });
    }
  });

  app.use('/webhook', rawBodyJson(), webhookRouter);
  app.use(
    '/webhook',
    (err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
      logWarn({
        event_type: 'webhook_parse_error',
        request_id: req.requestId,
        error: err.message,
      });
      res.status(200).send('Invalid JSON');
    }
  );
  app.use('/auth', express.json({ limit: '2mb' }), authProxyRouter);
  app.use('/api', express.json({ limit: '2mb' }), authMiddleware, apiRouter);

  app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    logError({
      event_type: 'unhandled_error',
      request_id: req.requestId,
      error: err.message,
    });
    res.status(500).json({ error: { message: 'Internal server error' } });
  });

  const httpServer = http.createServer(app);
  initSocket(httpServer);

  return { app, httpServer };
}
