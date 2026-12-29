// Simulate a managed provider's broad defaults WITHOUT contacting Supabase.
import{spawnSync}from'node:child_process';import{randomUUID,randomBytes}from'node:crypto';import{fileURLToPath}from'node:url';import{readFileSync}from'node:fs';import{setTimeout as sleep}from'node:timers/promises';import assert from'node:assert/strict';import pg from'pg';
const np=randomBytes(32).toString('hex'),mp=randomBytes(32).toString('hex'),name='orchestra-db-managed-'+randomUUID().slice(0,8),database='orchestra_managed_proof',migrator='orchestra_ci_migrator';
const base=fileURLToPath(new URL('../',import.meta.url));let started=false,admin,m;
function cmd(ex,args,opts={}){const res=spawnSync(ex,args,{cwd:base,encoding:'utf8',...opts});if(res.error||res.status!==0)throw Error(String(res.error?.message??res.stderr).replaceAll(np,'[redacted]').replaceAll(mp,'[redacted]').slice(-2200));return res.stdout}
const dock=(a,opts)=>cmd('docker',a,opts);
try{
 dock(['run','--rm','-d','--name',name,'--label','orchestra.purpose=managed-principal-simulation','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB','postgres:17'],{env:{...process.env,POSTGRES_PASSWORD:np,POSTGRES_DB:database}});started=true;
 let ready=false;for(let i=0;i<75;i++){try{if(dock(['exec',name,'cat','/proc/1/comm']).trim()!=='postgres')throw Error('initializing');dock(['exec',name,'pg_isready','-U','postgres','-d',database]);ready=true;break}catch{await sleep(350)}}if(!ready)throw Error('Local database did not start.');
 const port=dock(['port',name,'5432/tcp']).trim();if(!/^127\.0\.0\.1:\d+$/.test(port))throw Error('Loopback bind required.');
 admin=new pg.Client({connectionString:'postgres://postgres:'+np+'@'+port+'/'+database});await admin.connect();
 await admin.query("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;CREATE USER "+migrator+" CREATEROLE NOINHERIT PASSWORD '"+mp+"'; ALTER DATABASE "+database+" OWNER TO "+migrator+"; ALTER SCHEMA public OWNER TO "+migrator+";GRANT ALL ON SCHEMA public TO anon,authenticated,service_role");
 for(const t of ['TABLES','FUNCTIONS','SEQUENCES']){await admin.query('ALTER DEFAULT PRIVILEGES FOR ROLE '+migrator+' GRANT ALL ON '+t+' TO anon,authenticated,service_role');await admin.query('ALTER DEFAULT PRIVILEGES FOR ROLE '+migrator+' IN SCHEMA public GRANT ALL ON '+t+' TO anon,authenticated,service_role')}
 const uri='postgres://'+migrator+':'+mp+'@'+port+'/'+database;const env={...process.env,MIGRATION_DATABASE_URL:uri,ORCHESTRA_MIGRATION_CONFIRM:database};delete env.ORCHESTRA_SUPABASE_PROJECT_REF;
 const out=cmd(process.execPath,['scripts/migrate.mjs'],{env});assert.match(out,/Applied 015_data_api_acl/);
 m=new pg.Client({connectionString:uri});await m.connect();const role=(await m.query('select rolsuper,rolbypassrls from pg_roles where rolname=current_user')).rows[0];assert.deepEqual(role,{rolsuper:false,rolbypassrls:false});
 const audit=readFileSync(new URL('../reports/data-api-audit.sql',import.meta.url),'utf8');const result=await admin.query(audit);if(result.rowCount)throw Error('Unexpected effective privilege: '+JSON.stringify(result.rows.slice(0,5)));
 await m.query('BEGIN;CREATE TABLE public.orchestra_default_priv_test(id integer);CREATE FUNCTION public.orchestra_default_priv_test_fn() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;');
 const any=(await m.query("SELECT EXISTS(SELECT FROM pg_roles r WHERE r.rolname IN('anon','authenticated','service_role') AND (has_table_privilege(r.oid,'public.orchestra_default_priv_test','SELECT') OR has_function_privilege(r.oid,'public.orchestra_default_priv_test_fn()','EXECUTE'))) AS exposed")).rows[0].exposed;assert.equal(any,false);await m.query('ROLLBACK');
 console.log('PASS: actual migration CLI completed as non-superuser CREATEROLE database/schema owner. Three simulated Data API roles, including a BYPASSRLS service role, have zero effective table/column/routine privileges; future object defaults deny access.');
 const bp=randomBytes(32).toString('hex');await admin.query("CREATE USER orchestra_ci_bootstrap PASSWORD '"+bp+"' IN ROLE orchestra_bootstrap");
 const bdsn='postgres://orchestra_ci_bootstrap:'+bp+'@'+port+'/'+database;
 cmd(process.execPath,['scripts/bootstrap.mjs'],{env:{...env,BOOTSTRAP_DATABASE_URL:bdsn,ORCHESTRA_OWNER_EMAIL:'bootstrap-proof@orchestra.example',ORCHESTRA_WORKSPACE_NAME:'Synthetic provider workspace'}});
 await admin.query('BEGIN');await admin.query('SET LOCAL ROLE orchestra_auth');
 const owner=(await admin.query("INSERT INTO users(email,display_name) VALUES('bootstrap-proof@orchestra.example','Synthetic owner') RETURNING id")).rows[0].id;
 assert.equal((await admin.query("SELECT is_login_eligible('bootstrap-proof@orchestra.example') AS allowed")).rows[0].allowed,true);
 const workspace=(await admin.query("select consume_owner_bootstrap($1::uuid) AS id",[owner])).rows[0].id;assert.ok(workspace);
 assert.equal((await admin.query("SELECT role FROM my_workspaces($1::uuid) WHERE id=$2::uuid",[owner,workspace])).rows[0].role,'owner');await admin.query('ROLLBACK');
 console.log('PASS: restricted bootstrap principal created one intent; restricted auth flow produced one matching synthetic owner membership under forced identity RLS.');

 console.log('This is a local provider-like privilege simulation, NOT a hosted Supabase acceptance test.');
}finally{if(m)await m.end();if(admin)await admin.end();if(started)dock(['stop','-t','1',name])}
