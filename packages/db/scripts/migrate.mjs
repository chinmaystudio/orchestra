import{promises as fs}from'node:fs';import{createHash}from'node:crypto';import pg from'pg';import{assertMigrationTarget}from'./target.mjs';
const uri=process.env.MIGRATION_DATABASE_URL;if(!uri)throw Error('MIGRATION_DATABASE_URL is required.');
const target=assertMigrationTarget(uri,process.env);const db=new pg.Client({connectionString:uri,application_name:'orchestra-migrator',connectionTimeoutMillis:10000});
const dir=new URL('../migrations/',import.meta.url),barrier=await fs.readFile(new URL('015_data_api_acl.sql',dir),'utf8');
const runTx=async(fn)=>{await db.query('BEGIN');try{await db.query('SET LOCAL search_path=public,pg_catalog');await fn();await db.query(barrier);await db.query('COMMIT')}catch(e){await db.query('ROLLBACK');throw e}};
await db.connect();
try{
 await db.query("select pg_advisory_lock(hashtext('orchestra:db:migrations'))");
 const meta=(await db.query("select current_setting('server_version_num')::int AS version, to_regclass('public.orchestra_migrations') AS ledger")).rows[0];
 if(meta.version<170000)throw Error('PostgreSQL 17 or later required.');
 if(!target.local){const platform=(await db.query("SELECT count(*)::int n FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')")).rows[0];if(platform.n!==3)throw Error('Supabase role preflight failed; refusing remote write');}
 if(!meta.ledger){const unknown=(await db.query(`SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S') AND NOT EXISTS(SELECT FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')) OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND NOT EXISTS(SELECT FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')) AS occupied`)).rows[0];
 if(unknown.occupied)throw Error('Refusing to initialize an unrecognized nonempty public schema.');
 await runTx(()=>db.query('CREATE TABLE public.orchestra_migrations(name text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())'))}
 const files=(await fs.readdir(dir)).filter(s=>/^\d+[a-z]?_.*\.sql$/.test(s)).sort();
 const existing=await db.query('SELECT name FROM public.orchestra_migrations');
 if(existing.rows.some(row=>!files.includes(row.name)))throw Error('Database contains a newer or unknown migration; stopping.');
 for(const name of files){const sql=await fs.readFile(new URL(name,dir),'utf8'),hash=createHash('sha256').update(sql.replace(/\r\n/g,'\n')).digest('hex');
 const row=await db.query('SELECT sha256 FROM public.orchestra_migrations WHERE name=$1',[name]);if(row.rowCount){if(row.rows[0].sha256!==hash)throw Error('Migration checksum mismatch: '+name);continue}
 await runTx(async()=>{await db.query(sql);await db.query('INSERT INTO public.orchestra_migrations(name,sha256) VALUES($1,$2)',[name,hash])});console.log('Applied',name)}
 // Check effective grants even when nothing changed.
 await runTx(async()=>{});
}finally{await db.end()}
