import dotenv from 'dotenv';
import { Pool, PoolClient } from 'pg';

dotenv.config();

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}

const useSsl = !connectionString.includes('sslmode=disable');

export const pool = new Pool({
  connectionString,
  max: 20,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined,
});

pool.on('connect', (client: PoolClient) => {
  client.query('SET search_path TO wa_inbox');
});

pool.on('error', (err: Error) => {
  console.error(
    JSON.stringify({
      level: 'error',
      event_type: 'db_pool_error',
      message: err.message,
    })
  );
});
