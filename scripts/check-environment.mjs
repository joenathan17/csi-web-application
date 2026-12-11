import pg from 'pg';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {existsSync} from 'node:fs';

console.log(`Node.js: ${process.version}`);
const npm = [path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'),path.resolve(path.dirname(process.execPath),'../lib/node_modules/npm/bin/npm-cli.js')].find(file=>existsSync(file));
if(!npm)throw new Error('npm was not found beside the selected Node runtime');
console.log(`npm: ${execFileSync(process.execPath, [npm, '--version'], { encoding: 'utf8' }).trim()}`);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing from .env');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  const { rows: [info] } = await pool.query("SELECT current_database() AS database, current_user AS username, current_setting('server_version') AS version, rolsuper FROM pg_roles WHERE rolname = current_user");
  if (info.rolsuper) throw new Error('The application database user must not be a superuser');
  console.log(`PostgreSQL: ${info.version}`);
  console.log(`Database: ${info.database}; application role: ${info.username}; superuser: no`);
  const connection = await pool.connect();
  try {
    await connection.query('BEGIN');
    await connection.query('CREATE TEMPORARY TABLE csi_environment_check (id integer PRIMARY KEY, value text NOT NULL)');
    await connection.query('INSERT INTO csi_environment_check VALUES ($1, $2)', [1, 'ready']);
    const { rows: [result] } = await connection.query('SELECT value FROM csi_environment_check WHERE id = $1', [1]);
    if (result.value !== 'ready') throw new Error('Database read/write verification failed');
    await connection.query('ROLLBACK');
    console.log('Database connection, transaction, and parameterized read/write: passed');
  } finally { connection.release(); }
} finally { await pool.end(); }

const dependencies = ['typescript', 'vite', 'react', 'react-dom', 'fastify', '@fastify/cookie', '@fastify/helmet', '@fastify/rate-limit', '@fastify/static', 'pg', 'zod', 'pdfkit', 'exceljs', 'lucide-react', 'vitest'];
for (const dependency of dependencies) {
  import.meta.resolve(dependency);
}
console.log('Application and test dependencies: resolved');
