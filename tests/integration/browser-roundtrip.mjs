// Executes real production UI in an isolated Playwright context, against generated test credentials only.
import {chromium,expect} from '@playwright/test';
import {readdir,readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function makeLocalAssets(root) {
 const dir=path.join(root,'apps/web/dist'), assets=new Map();
 const collect=async(sub='')=>{for(const d of await readdir(path.join(dir,sub),{withFileTypes:true})){assert(!d.isSymbolicLink());const rel=path.join(sub,d.name);
  if(d.isDirectory())await collect(rel);else if(d.isFile())assets.set('/'+rel.split(path.sep).join('/'),path.join(dir,rel));}};
 await collect();assert(assets.has('/index.html'),'Build the production web client first.');
 const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.woff':'font/woff','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.json':'application/json'};
 return {fetch:async req=>{const p=new URL(req.url).pathname;const f=assets.get(p)||(!path.extname(p)&&assets.get('/index.html'));if(!f)return new Response(null,{status:404});return new Response(await readFile(f),{headers:{'content-type':mime[path.extname(f)]||'application/octet-stream'}});}};
}
export async function browserRoundtrip({pubOrigin,root,email,password,projectId,projectName}){
 const origin=new URL(pubOrigin);assert.equal(origin.hostname,'127.0.0.1'); const browser=await chromium.launch({channel:process.env.ORCHESTRA_QA_BROWSER==='chrome'?'chrome':undefined,headless:true});
 try{const ctx=await browser.newContext({locale:'en-GB',viewport:{width:1333,height:887},serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin.origin?route.continue():route.abort('blockedbyclient'));
 // Exercise the actual built login form through the same-origin signed edge, not cookie injection or local storage.
 assert(email.endsWith('@example.invalid')&&typeof password==='string'&&password.length>=24);
 const pg=await ctx.newPage();pg.setDefaultTimeout(12000);
 await pg.goto(pubOrigin+'/projects/'+projectId);
 await pg.getByLabel('Email',{exact:true}).fill(email);await pg.getByLabel('Password',{exact:true}).fill(password);
 const authResponse=pg.waitForResponse(r=>new URL(r.url()).origin===origin.origin&&new URL(r.url()).pathname==='/api/v1/auth/login'&&r.request().method()==='POST');
 await pg.getByRole('button',{name:'Sign in',exact:true}).click();assert.equal((await authResponse).status(),200);
 await expect(pg.getByRole('heading',{name:new RegExp(projectName)})).toBeVisible();
 const c=(await ctx.cookies()).find(x=>x.name==='__Host-orchestra-session');assert(c?.secure&&c?.httpOnly&&c.path==='/'&&c.sameSite==='Lax','Expected an actual secure browser session cookie.');
 await pg.getByRole('button',{name:'New task',exact:true}).click();
 const dialog=pg.getByRole('dialog');await expect(dialog).toBeVisible();
 await dialog.getByLabel('Task title',{exact:true}).fill('Browser created task');
 await dialog.getByLabel('Description',{exact:true}).fill('Saved through production UI in a disposable workspace.');
 await dialog.getByRole('button',{name:'Create task',exact:true}).click();
 await expect(pg.getByRole('heading',{name:'Browser created task'})).toBeVisible();
 const tid=new URL(pg.url()).pathname.split('/').at(-1);assert(/^[a-f0-9-]{36}$/.test(tid),'Expected a server-assigned UUID.');
 await pg.getByRole('textbox',{name:/Message team/i}).fill('A synthetic note via the browser.');
 await pg.getByRole('button',{name:/send message/i}).click();
 await expect(pg.getByRole('region',{name:'Task conversation'}).getByText('A synthetic note via the browser.',{exact:true})).toBeVisible();
 await pg.reload();await expect(pg.getByRole('region',{name:'Task conversation'}).getByText('A synthetic note via the browser.',{exact:true})).toBeVisible();
 await mkdir(path.join(root,'tests/.artifacts/visual'),{recursive:true});await pg.screenshot({path:path.join(root,'tests/.artifacts/visual/local-production-flow.png'),animations:'disabled'});
 await ctx.close();return tid;}finally{await browser.close();}
}