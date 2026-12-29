import { chromium } from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const origin=new URL(process.env.ORCHESTRA_QA_WEB||'http://127.0.0.1:5173');
if(!['localhost','127.0.0.1','[::1]'].includes(origin.hostname)||origin.pathname!=='/'||origin.username||origin.password)throw new Error('Local fixture origin required.');
const b=await chromium.launch({headless:true,channel:process.env.ORCHESTRA_QA_BROWSER==='chrome'?'chrome':undefined});
try{const ctx=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin.origin?r.continue():r.abort('blockedbyclient'));
const p=await ctx.newPage();const reports=[];for(const route of ['/demo/projects/brightdesk?theme=light','/demo/tasks/launch-email?theme=dark']){
 await p.goto(new URL(route,origin).href);await p.getByRole('heading',{name:/BrightDesk launch|Draft the launch email/i}).first().waitFor();await p.evaluate(()=>document.fonts.ready);
 const checks=await p.evaluate(()=>Array.from(document.querySelectorAll('button:not([disabled]),a[href],textarea:not([disabled]),input:not([disabled]):not([hidden])')).filter(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();return c.visibility!=='hidden'&&c.display!=='none'&&r.width>0&&r.height>0&&r.x>=0&&r.y<innerHeight&&r.y+r.height>0&&!e.closest('[hidden]')}).map(e=>{const r=e.getBoundingClientRect();return{name:e.getAttribute('aria-label')||e.getAttribute('title')||(e.textContent||'').trim().slice(0,35)||e.getAttribute('placeholder')||e.tagName.toLowerCase(),width:Math.round(r.width),height:Math.round(r.height)}}));
 reports.push({route,targets:checks,under44:checks.filter(x=>x.width<44||x.height<44)});
}const result=reports.map(x=>({route:x.route,total:x.targets.length,under44:x.under44}));console.log(JSON.stringify(result,null,2));await mkdir('tests/.artifacts/visual',{recursive:true});await writeFile('tests/.artifacts/visual/touch-targets.json',JSON.stringify(reports,null,2));if(reports.some(x=>x.under44.length))process.exitCode=1;
}finally{await b.close();}