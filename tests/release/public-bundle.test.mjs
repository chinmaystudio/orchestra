import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../../apps/web/dist/', import.meta.url));
async function walk(dir) {
  const all=[];
  for(const d of await readdir(dir,{withFileTypes:true})) {
    const p=path.join(dir,d.name);
    assert(!d.isSymbolicLink(), 'Symlinks must not be packaged into the public build.');
    if(d.isDirectory()) all.push(...await walk(p)); else if(d.isFile()) all.push(p);
  }
  return all;
}
test('production static output exists and only includes safe distributable files', async ()=>{
  const index=path.join(dist,'index.html'); assert((await stat(index)).size>0,'Build apps/web in production mode first.');
  const files=await walk(dist);
  assert(files.some(p=>p.endsWith('.js')),'Missing browser JavaScript bundle.');
  const secretsOrSource = /(?:^|[\\/])\.env(?:\.|$)|\.(?:map|pem|key|pfx|sql|ts|tsx)$/i;
  for(const p of files) assert(!secretsOrSource.test(path.relative(dist,p)),'Unexpected public file: '+path.relative(dist,p));
});
test('production bundle excludes development identities, demo output and credential material',async()=>{
  const features=[
    ['demo project',/BrightDesk launch/i],['screenshot task copy',/Review faculty feedback|Compare campus pilots/i],
    ['fixture message',/Invite faculty to a 20-minute demo on 8 January/i],
    ['private-key marker',/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/],
    ['database URL with credentials', /postgres(?:ql)?:\/\/[^\s/:@]+:[^\s/@]+@/i],
    ['Google OAuth private client secret',/GOCSPX-[A-Za-z0-9_-]{16,}/],
    ['Supabase server key',/sb_(?:publishable|secret)_[A-Za-z0-9_-]{16,}/],
    ['Legacy Google sign-in',/Continue with Google|\/auth\/google\/(?:start|callback)/i],
    ['code-host credential marker',/gh[pousr]_[A-Za-z0-9]{24,}/],
  ];
  const files=(await walk(dist)).filter(p=>/\.(?:js|css|html|json|svg)$/.test(p));
  assert(files.length,'No output to inspect.'); 
  for(const p of files){const s=await readFile(p,'utf8');for(const [type,rule] of features) assert(!rule.test(s),type+' must not be present: '+path.relative(dist,p));}
});
test('entry uses local script/style assets, not public CDN dependencies',async()=>{
  const html=await readFile(path.join(dist,'index.html'),'utf8');
  const resources=[...html.matchAll(/<(?:script\b[^>]*?src|link\b[^>]*?href)\s*=\s*["']([^"']+)["']/gi)].map(x=>x[1]);
  assert(resources.length,'Missing application resources.');
  for(const u of resources){assert(!/^(?:https?:)?\/\//i.test(u),'External public resource '+u);assert(!/^javascript:/i.test(u));}
});