// An independent client-level integration exercise, isolated to a new random local container.
import {spawnSync} from 'node:child_process';import {randomUUID,randomBytes} from 'node:crypto';import {fileURLToPath} from 'node:url';import {readFileSync} from 'node:fs';import {setTimeout as sleep} from 'node:timers/promises';import assert from 'node:assert/strict';import pg from 'pg';import {createDatabasePool,withTenant,tasks} from '../src/index.ts';
const name='orchestra-db-client-'+randomUUID().slice(0,8),pwd=randomBytes(32).toString('hex'),rpwd=randomBytes(32).toString('hex'),database='orchestra_client_proof';
const dir=fileURLToPath(new URL('../',import.meta.url));let started=false,admin,pool;
const run=(ex,args,opts={})=>{const p=spawnSync(ex,args,{encoding:'utf8',cwd:dir,maxBuffer:1024*1024,...opts});if(p.error||p.status!==0){throw Error('Local test command failed: '+String(p.error?.message??p.stderr??p.stdout).replaceAll(pwd,'[redacted]').replaceAll(rpwd,'[redacted]').slice(-1000))}return p.stdout};
const docker=(args,opts)=>run('docker',args,opts);
try{
 docker(['run','--rm','-d','--name',name,'--label','orchestra.purpose=isolated-pg-client-test','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB','postgres:17'],{env:{...process.env,POSTGRES_PASSWORD:pwd,POSTGRES_DB:database}});started=true;
 for(let i=0;i<60;i++){try{if(docker(['exec',name,'cat','/proc/1/comm']).trim()!=='postgres')throw Error('Waiting for permanent postgres process');docker(['exec',name,'pg_isready','-U','postgres','-d',database]);break}catch{await sleep(400)}}
 const mapping=docker(['port',name,'5432/tcp']).trim();if(!/^127\.0\.0\.1:\d+$/.test(mapping))throw Error('Unexpected port mapping');
 const dsn='postgres://postgres:'+pwd+'@'+mapping+'/'+database,env={...process.env,MIGRATION_DATABASE_URL:dsn,ORCHESTRA_MIGRATION_CONFIRM:database};
 const first=run(process.execPath,['scripts/migrate.mjs'],{env});assert.match(first,/Applied 001_core/);
 admin=new pg.Client({connectionString:dsn});await admin.connect();
 await admin.query(readFileSync(new URL('../fixtures/dev.sql',import.meta.url),'utf8'));
 const second=run(process.execPath,['scripts/migrate.mjs'],{env});assert.doesNotMatch(second,/Applied /);
 assert.equal((await admin.query("SELECT count(*)::int AS n FROM tasks")).rows[0].n,6);
 console.log('PASS: migrate CLI creates ledger, rechecks checksums and leaves data intact on rerun');
 await admin.query("CREATE USER orchestra_local_proof PASSWORD '"+rpwd+"' IN ROLE orchestra_app");
 const rdsn='postgres://orchestra_local_proof:'+rpwd+'@'+mapping+'/'+database;
 pool=createDatabasePool(rdsn,{max:1,application_name:'orchestra_client_proof'});
 const userId='20000000-0000-4000-8000-000000000001',workspaceId='10000000-0000-4000-8000-000000000001';
 const overview=await withTenant(pool,{userId,workspaceId},async(c,db)=>({rows:await db.select({id:tasks.id}).from(tasks),pid:(await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid}));
 assert.equal(overview.rows.length,6);assert.equal((await pool.query('select count(*)::int as n from tasks')).rows[0].n,0);
 await assert.rejects(()=>withTenant(pool,{userId,workspaceId:'10000000-0000-4000-8000-000000000002'},async()=>true),{code:'42501'});
 console.log('PASS: actual pg+Drizzle entry point and same-connection tenant context reset');
 const observed=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Pool idle error not observed')),10000);pool.once('error',()=>{clearTimeout(timer);resolve()})});
 const stop=await admin.query("SELECT pg_terminate_backend(pid) AS stopped FROM pg_stat_activity WHERE pid=$1 AND usename='orchestra_local_proof' AND datname=current_database() AND application_name='orchestra_client_proof'",[overview.pid]);
 assert.equal(stop.rows[0]?.stopped,true);await observed;
 assert.equal(await withTenant(pool,{userId,workspaceId},async(c)=>(await c.query('SELECT count(*)::int AS n FROM tasks')).rows[0].n),6);
 console.log('PASS: idle connection loss was handled and the next verified transaction recovered');
}finally{if(pool)await pool.end();if(admin)await admin.end();if(started)docker(['stop','-t','1',name])}
