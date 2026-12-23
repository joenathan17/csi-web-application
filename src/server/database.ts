import pg, { type PoolClient } from 'pg';
export function createDatabase(connectionString: string) { return new pg.Pool({ connectionString, max:10, idleTimeoutMillis:30000, keepAlive:true, connectionTimeoutMillis:5000, statement_timeout:15000 }); }
export type Database = ReturnType<typeof createDatabase>;
export async function transaction<T>(database:Database, work:(client:PoolClient)=>Promise<T>):Promise<T> {
  const client = await database.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch(error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
