const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
require('dotenv').config();

const migrationsDir = path.join(__dirname, '..', 'migrations');
const command = process.argv[2];
const nameArg = process.argv[3];

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const useSsl = !connectionString.includes('sslmode=disable');
const pool = new Pool({
  connectionString,
  max: 1,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined,
});

async function ensureMigrationsTable() {
  await pool.query('CREATE SCHEMA IF NOT EXISTS wa_inbox');
  await pool.query('SET search_path TO wa_inbox');
  await pool.query(
    `CREATE TABLE IF NOT EXISTS migrations (
       id SERIAL PRIMARY KEY,
       name TEXT NOT NULL UNIQUE,
       run_on TIMESTAMPTZ NOT NULL DEFAULT now()
     )`
  );
}

async function getAppliedMigrations() {
  const result = await pool.query('SELECT name FROM migrations ORDER BY name ASC');
  return result.rows.map((row) => row.name);
}

async function applyMigration(fileName) {
  const filePath = path.join(migrationsDir, fileName);
  const sql = await fs.promises.readFile(filePath, 'utf8');
  await pool.query('BEGIN');
  try {
    await pool.query(sql);
    await pool.query('INSERT INTO migrations (name) VALUES ($1)', [fileName]);
    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

async function migrateUp() {
  await ensureMigrationsTable();
  const files = (await fs.promises.readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql') && !file.includes('_down.sql'))
    .sort();
  const applied = new Set(await getAppliedMigrations());

  for (const file of files) {
    if (!applied.has(file)) {
      console.log(`Applying ${file}`);
      await applyMigration(file);
    }
  }
}

async function migrateDown() {
  await ensureMigrationsTable();
  const result = await pool.query('SELECT name FROM migrations ORDER BY run_on DESC LIMIT 1');
  const latest = result.rows[0]?.name;
  if (!latest) {
    console.log('No migrations to roll back');
    return;
  }
  const downFile = latest.replace('.sql', '_down.sql');
  const downPath = path.join(migrationsDir, downFile);
  if (!fs.existsSync(downPath)) {
    throw new Error(`Missing down migration: ${downFile}`);
  }
  const sql = await fs.promises.readFile(downPath, 'utf8');
  await pool.query('BEGIN');
  try {
    await pool.query(sql);
    await pool.query('DELETE FROM migrations WHERE name = $1', [latest]);
    await pool.query('COMMIT');
    console.log(`Rolled back ${latest}`);
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

async function migrateCreate() {
  if (!nameArg) {
    throw new Error('Migration name is required');
  }
  const files = (await fs.promises.readdir(migrationsDir)).filter((file) => file.endsWith('.sql'));
  const numbers = files
    .map((file) => parseInt(file.split('_')[0], 10))
    .filter((num) => Number.isFinite(num));
  const next = numbers.length ? Math.max(...numbers) + 1 : 1;
  const prefix = String(next).padStart(3, '0');
  const safeName = nameArg.replace(/[^a-z0-9_]+/gi, '_').toLowerCase();
  const fileName = `${prefix}_${safeName}.sql`;
  const filePath = path.join(migrationsDir, fileName);
  await fs.promises.writeFile(filePath, '-- Write migration SQL here\n');
  console.log(`Created ${fileName}`);
}

async function main() {
  try {
    if (command === 'up') {
      await migrateUp();
    } else if (command === 'down') {
      await migrateDown();
    } else if (command === 'create') {
      await migrateCreate();
    } else {
      throw new Error('Usage: node scripts/migrate.js <up|down|create> [name]');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
