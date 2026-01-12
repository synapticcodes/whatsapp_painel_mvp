import express from 'express';

export function rawBodyJson() {
  return express.json({
    verify: (req, _res, buf) => {
      (req as express.Request).rawBody = buf;
    },
    limit: '2mb',
  });
}
