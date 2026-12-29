import {queueRaces} from './queue-races.mjs';
import {reportAndRehearse} from './reporting.mjs';
import {spawnSync,spawn} from 'node:child_process';import {randomUUID} from 'node:crypto';import {readFileSync,readdirSync} from 'node:fs';import {setTimeout as sleep} from 'node:timers/promises';
const name='orchestra-db-test-'+randomUUID().slice(0,8);const base=new URL('../',import.meta.url);
function dock(args,opts={}){const r=spawnSync('docker',args,{encoding:'utf8',maxBuffer:8*1024*1024,...opts});if(r.error||r.status!==0)throw Error((r.error?.message??r.stderr??r.stdout).slice(-4000));return r.stdout}
const args=['exec','-i',name,'psql','-X','-q','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-At'];
const sql=(s)=>dock(args,{input:s});
const pgAsync=(s)=>new Promise((resolve,reject)=>{let out='',err='';const c=spawn('docker',args,{stdio:['pipe','pipe','pipe']});c.stdout.on('data',d=>out+=d);c.stderr.on('data',d=>err+=d);c.on('error',reject);c.on('exit',code=>resolve({code,out,err}));c.stdin.end(s)});
let booted=false;
try{dock(['run','--rm','-d','--network','none','--name',name,'--label','orchestra.purpose=isolated-db-test','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);booted=true;
let ready=false;for(let i=0;i<60;i++){try{if(dock(['exec',name,'cat','/proc/1/comm']).trim()!=='postgres')throw Error('Waiting for permanent postgres process');dock(['exec',name,'pg_isready','-U','postgres']);ready=true;break}catch{await sleep(500)}}if(!ready)throw Error('Postgres did not become ready');
const paths=readdirSync(new URL('migrations/',base)).filter(s=>s.endsWith('.sql')).sort();for(const file of paths){sql('BEGIN;\n'+readFileSync(new URL('migrations/'+file,base),'utf8')+'\nCOMMIT;');console.log('Migration OK:',file)}
sql(readFileSync(new URL('fixtures/dev.sql',base),'utf8'));console.log('Loaded synthetic fixture');
for(const file of readdirSync(new URL('test/sql/',base)).filter(s=>s.endsWith('.sql')).sort()){const out=sql(readFileSync(new URL('test/sql/'+file,base),'utf8'));console.log('PASS:',file,out.trim().slice(-160))}
const root='10000000-0000-4000-8000-000000000001',user='20000000-0000-4000-8000-000000000001',task='40000000-0000-4000-8000-000000000001',employee='50000000-0000-4000-8000-000000000001';
const race="BEGIN; SET LOCAL ROLE orchestra_app; SELECT set_config('app.workspace_id','"+root+"',true),set_config('app.user_id','"+user+"',true); SELECT reassign_task('"+task+"',1,'"+employee+"',NULL); COMMIT;";
const result=await Promise.all([pgAsync(race),pgAsync(race)]);if(result.filter(x=>x.code===0).length!==1||result.filter(x=>x.err.includes('Version conflict')).length!==1)throw Error('Concurrent reassignment did not yield one winner. '+JSON.stringify(result));
if(sql("SELECT count(*) FROM task_assignments WHERE task_id='"+task+"' AND ended_at IS NULL").trim()!=='1')throw Error('Incorrect active assignment count');
console.log('PASS: two independent clients, one committed reassignment, one stale conflict');
const p=sql("EXPLAIN (ANALYZE,FORMAT TEXT) SELECT id FROM tasks WHERE project_id='30000000-0000-4000-8000-000000000001' ORDER BY due_date,id LIMIT 20");console.log('Synthetic EXPLAIN ANALYZE:',p.replace(/\n/g,' ').slice(0,800));
await queueRaces(sql,pgAsync);
reportAndRehearse({base,sql,dock,name});
}finally{if(booted)dock(['stop','-t','1',name]);}