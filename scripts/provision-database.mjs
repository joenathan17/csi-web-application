import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { access, readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseEnv } from 'node:util';

const existing = await access('.env').then(() => true, () => false);
if (existing) {
  const configuration = parseEnv(await readFile('.env', 'utf8'));
  const existingPool = new pg.Pool({ connectionString: configuration.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try { await existingPool.query('SELECT 1'); }
  finally { await existingPool.end(); }
  console.log('Existing application database configuration verified; credentials preserved.');
  process.exit(0);
}
if (!process.env.CSI_BOOTSTRAP_ADMIN_PASSWORD) throw new Error('Run scripts/Initialize-Database.ps1');
const pool = new pg.Pool({
  host: '127.0.0.1', port: 5432, user: 'postgres', database: 'postgres',
  password: process.env.CSI_BOOTSTRAP_ADMIN_PASSWORD, connectionTimeoutMillis: 5000,
});
try {
  const password = randomBytes(32).toString('hex');
  const roleExists = (await pool.query('SELECT 1 FROM pg_roles WHERE rolname = $1', ['csi_app'])).rowCount > 0;
  // Password is internally generated hexadecimal; never accept SQL text from user input here.
  await pool.query(`${roleExists ? 'ALTER' : 'CREATE'} ROLE csi_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '${password}'`);
  const databaseExists = (await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', ['csi_development'])).rowCount > 0;
  if (!databaseExists) await pool.query('CREATE DATABASE csi_development OWNER csi_app');
  const template = await readFile('.env.example', 'utf8');
  await writeFile('.env', template.replace('REPLACE_WITH_PASSWORD', password), { flag: 'wx', mode: 0o600 });
  await mkdir('.local/files', { recursive: true });
  await mkdir('.local/mail', { recursive: true });
  console.log('Application database csi_development and non-superuser csi_app are ready.');
  console.log('Local connection configuration saved in .env; credentials were not printed.');
} catch (error) {
  console.error(`Database provisioning failed: ${error.message}`);
  process.exitCode = 1;
} finally { await pool.end(); }
