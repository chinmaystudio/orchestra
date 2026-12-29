import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
export type TenantContext = Readonly<{userId:string;workspaceId:string}>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createDatabasePool(connectionString:string,options:Pick<PoolConfig,'max'|'application_name'>={}) {
 const parsed=new URL(connectionString); if(!['postgres:','postgresql:'].includes(parsed.protocol)) throw new Error('PostgreSQL URL required');
 const local=['localhost','127.0.0.1','[::1]'].includes(parsed.hostname);
 if(!local && parsed.searchParams.get('sslmode')!=='verify-full') throw new Error('Remote database URL requires sslmode=verify-full');
 const pool = new Pool({connectionString,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,...options});
 pool.on('error',()=>console.error('orchestra_db_idle_connection_error'));
 return pool;
}
export async function withTenant<T>(pool:Pool, context:TenantContext, fn:(client:PoolClient,db:NodePgDatabase)=>Promise<T>):Promise<T>{
 if(!uuid.test(context.userId)||!uuid.test(context.workspaceId))throw new Error('Invalid tenant context');
 const c=await pool.connect();let discard=false;
 try{await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');await c.query("SELECT set_config('app.user_id',$1,true), set_config('app.workspace_id',$2,true)",[context.userId,context.workspaceId]);
 const checked=await c.query<{role:string|null}>("SELECT member_role($1::uuid) AS role FROM pg_roles r WHERE r.rolname=current_user AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND pg_has_role(current_user,'orchestra_app','USAGE') AND NOT pg_has_role(current_user,'orchestra_gate','MEMBER') AND NOT EXISTS(SELECT FROM pg_class c WHERE c.oid='public.tasks'::regclass AND pg_has_role(current_user,c.relowner,'MEMBER'))",[context.workspaceId]);if(!checked.rows[0]?.role){throw Object.assign(new Error('No active workspace membership'),{code:'42501'})}
 const result=await fn(c,drizzle(c));await c.query('COMMIT');return result;
 }catch(error){try{await c.query('ROLLBACK')}catch{discard=true};throw error;}finally{c.release(discard);}
}
export {drizzle};
export * from './schema.js';
