export function assertMigrationTarget(uri, env) {
 const p=new URL(uri);if(!['postgres:','postgresql:'].includes(p.protocol))throw new Error('PostgreSQL URL required');
 const keys=[...p.searchParams.keys()];if(keys.length!==new Set(keys).size||keys.some(k=>!['sslmode','sslrootcert','connect_timeout','application_name'].includes(k)))throw Error('Ambiguous or unsupported database URL options; use an explicit host, port and TLS setting.');
 const db=decodeURIComponent(p.pathname.slice(1));if(!db||env.ORCHESTRA_MIGRATION_CONFIRM!==db)throw new Error('Confirm the exact dedicated database name in ORCHESTRA_MIGRATION_CONFIRM');
 const loop=['localhost','127.0.0.1','[::1]'].includes(p.hostname);
 if(loop){if(env.ORCHESTRA_SUPABASE_PROJECT_REF)throw Error('Refusing local URL with a hosted project reference');return {local:true}}
 const ref=env.ORCHESTRA_SUPABASE_PROJECT_REF;if(!/^[a-z0-9]{20}$/.test(ref??''))throw Error('Expected a dedicated ORCHESTRA_SUPABASE_PROJECT_REF');
 const direct=p.hostname==='db.'+ref+'.supabase.co',pool=p.hostname.endsWith('.pooler.supabase.com')&&decodeURIComponent(p.username).endsWith('.'+ref);
 if((!direct&&!pool)||(p.port&&p.port!=='5432')||p.searchParams.get('pgbouncer')==='true')throw Error('Only a direct or session-pooler endpoint for the exact confirmed Supabase project is permitted');
 if(p.searchParams.get('sslmode')!=='verify-full')throw Error('TLS verify-full required');
 if(env.ORCHESTRA_DATA_API_DISABLED!=='confirmed')throw Error('First verify Data API is disabled in the dedicated project; set ORCHESTRA_DATA_API_DISABLED=confirmed locally after verification');
 return {local:false}
}