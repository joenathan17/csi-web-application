import pg, { type PoolClient } from 'pg';
export function createDatabase(connectionString: string, onConnectionLost:(error:Error)=>void=()=>{}) {
  const pool=new pg.Pool({ connectionString, max:10, idleTimeoutMillis:30000, keepAlive:true, connectionTimeoutMillis:5000, statement_timeout:15000 });
  // Without a listener, a PostgreSQL restart that drops an idle connection would end the process.
  pool.on('error',onConnectionLost);
  return pool;
}
export type Database = ReturnType<typeof createDatabase>;
export async function transaction<T>(database:Database, work:(client:PoolClient)=>Promise<T>):Promise<T> {
  const client = await database.connect();
  let broken:Error|undefined;
  // The pool only listens while a connection is idle; an unhandled error here would end the process.
  const lost=(error:Error)=>{broken=error;};
  client.on('error',lost);
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch(error) {
    try { await client.query('ROLLBACK'); } catch(rollbackError) { broken??=rollbackError as Error; }
    throw error;
  }
  // A broken connection is discarded, and keeps its listener for errors that arrive while it closes.
  finally { client.release(broken); if(!broken)client.off('error',lost); }
}
