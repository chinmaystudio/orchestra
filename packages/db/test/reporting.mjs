import{readFileSync,writeFileSync,mkdirSync}from'node:fs';
export function reportAndRehearse({base,sql,dock,name}) {
  const schema=readFileSync(new URL('reports/dictionary.sql',base),'utf8').replace(/^--.*$/gm,'').trim().replace(/;$/,'');
  const rows=JSON.parse(sql('SELECT coalesce(json_agg(x),\'[]\') FROM ('+schema+') x'));
  console.log('Verified dictionary:',new Set(rows.map(x=>x.relation)).size,'relations,',rows.length,'physical fields');
  if(process.argv.includes('--dictionary')){
    const dest=new URL('../../docs/database/',base);
    mkdirSync(dest,{recursive:true});
    const out=['# Orchestra data dictionary','','Generated from the PostgreSQL catalog after the versioned Orchestra migrations, on a synthetic local database. Reproduce with `node test/run-postgres.mjs --dictionary` from `packages/db`. Required excludes nullable columns. Each listed constraint is the database-enforced definition.','','[Relationship map and normalization](./README.md)'];let prev;
    for(const r of rows){if(r.relation!==prev){prev=r.relation;out.push('','## '+r.relation,'','| Column | PostgreSQL type | Required | Default | Keys and checks |','|---|---|---|---|---|')}
     const safe=x=>String(x??'').replaceAll('|','\\|').replace(/\s+/g,' ').trim();out.push('| '+[r.column_name,r.data_type,r.required?'yes':'no',r.default_expression||'—',r.key_or_constraint||'—'].map(safe).join(' | ')+' |')}
    writeFileSync(new URL('data-dictionary.md',dest),out.join('\n')+'\n','utf8');
  }
  sql("BEGIN; SET LOCAL ROLE orchestra_app; SELECT set_config('app.workspace_id','10000000-0000-4000-8000-000000000001',true),set_config('app.user_id','20000000-0000-4000-8000-000000000001',true);\n"+readFileSync(new URL('reports/dbms.sql',base),'utf8')+'\nROLLBACK;');
  console.log('PASS: six DBMS reports via runtime RLS');
  sql(readFileSync(new URL('reports/rollback-demo.sql',base),'utf8'));
  console.log('PASS: rollback demo under runtime RLS');
  dock(['exec',name,'createdb','-U','postgres','orchestra_test_restore']);
  dock(['exec',name,'pg_dump','-U','postgres','-Fc','-f','/tmp/orchestra-synthetic.dump','postgres']);
  dock(['exec',name,'pg_restore','-U','postgres','--exit-on-error','-d','orchestra_test_restore','/tmp/orchestra-synthetic.dump']);
  const restored=dock(['exec',name,'psql','-X','-At','-U','postgres','-d','orchestra_test_restore','-c',"select concat((select count(*) from tasks),':',(select count(*) from current_assignments),':',(select relforcerowsecurity from pg_class where oid='tasks'::regclass))"]);
  if(restored.trim()!=='6:6:t')throw Error('Restore row counts / RLS mismatch: '+restored);
  console.log('PASS: isolated synthetic backup and restore to a new database, including six tasks/assignments and forced RLS');
}