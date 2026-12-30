// Fail closed on likely private artifacts. Never print matching content or credentials.
import{spawnSync}from'node:child_process';import{lstat,readFile}from'node:fs/promises';import{fileURLToPath}from'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));const mode=process.argv[2]??'candidate';
if(!['candidate','staged'].includes(mode))throw Error('Expected candidate or staged');
const git=(args)=>{const r=spawnSync('git',args,{cwd:root,encoding:'buffer',windowsHide:true,maxBuffer:32*1024*1024});if(r.error||r.status!==0)throw Error('Git inspection failed');return r.stdout;};
const names=git(mode==='staged'?['ls-files','-z']:['ls-files','-c','-o','--exclude-standard','-z']).toString().split('\0').filter(Boolean);
const deniedPath=/(?:^|\/)(?:node_modules|\.git|\.reference|\.artifacts|\.release-secrets|\.wrangler|\.vercel|dist|playwright-report|test-results|coverage|private-backups?|secrets)(?:\/|$)|(?:^|\/)(?:\.env(?:\..+)?|\.dev\.vars(?:\..+)?)$|\.(?:pem|pfx|p12|key|keystore|jks|dump|backup|zip|tar|tgz|har|mp[34]|mov|log|tsbuildinfo)$/i;
const example=/(?:^|\/)(?:\.env\.example|\.dev\.vars\.example)$/;
const rules=[
 ['Private key block',/-----BEGIN (?:RSA |EC |DSA |ENCRYPTED |OPENSSH )?PRIVATE KEY-----/],
 ['GitHub credential',/\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{25,})\b/],
 ['Google OAuth credential',/\bGOCSPX-[a-zA-Z0-9_-]{20,}/],
 ['Provider key or secret',/\b(?:sb_publishable_|sb_secret_|sbp_|sk-proj-|sk-live-|sk-or-v1-|xox[baprs]-)[A-Za-z0-9_-]{25,}/],
 ['AWS credential',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
 ['Private JWK',/["']d["']\s*:\s*["'][A-Za-z0-9_-]{28,}["']/],
 ['Embedded session/JWT',/\beyJ[A-Za-z0-9_-]{14,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{20,}\b/]
];
let files=0,bytes=0;const failures=[];for(const p of names){if(p.includes('..')&&p.split('/').includes('..')){failures.push(p+': unsafe path');continue;}if(deniedPath.test(p)&&!example.test(p)){failures.push(p+': private/generated path');continue;}
 const stat=await lstat(new URL('../'+p.split('/').map(encodeURIComponent).join('/'),import.meta.url));if(stat.isSymbolicLink()||stat.size>3*1024*1024){failures.push(p+': unreviewed large or symlinked file');continue;}
 const b=mode==='staged'?git(['show',':'+p]):await readFile(new URL('../'+p.split('/').map(encodeURIComponent).join('/'),import.meta.url));files++;bytes+=b.length;if(/\.(?:png|jpe?g|ico|gif|webp|woff2?|pdf)$/i.test(p))continue;
 const s=b.toString('utf8');if(s.includes('\0')){failures.push(p+': unexpected binary');continue;}for(const [label,pattern]of rules)if(pattern.test(s))failures.push(p+': '+label);
 // Direct URI literals in code may be synthetic, but no credentials should ever target a real managed provider hostname.
 if(/postgres(?:ql)?:\/\/[^\s/@]+:[^\s/@<>${}]+@[^\s/'"`]+\.(?:supabase\.co|pooler\.supabase\.com)[/:]/i.test(s))failures.push(p+': managed data connection literal');
 if(/(?:^|\/)(?:\.env\.example|\.dev\.vars\.example)$/.test(p)){for(const line of s.split('\n'))if(/^(?:.*(?:PASSWORD|PRIVATE_JWK|SECRET|DATABASE_URL|TOKEN|SUPABASE_AUTH_PUBLISHABLE_KEY|GATEWAY_PUBLIC_KEYS_JSON|JOBS_PUBLIC_KEYS_JSON))=.+/.test(line)&&!line.includes('=\r'))failures.push(p+': populated secret example');}
}
if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}else console.log('Release file check passed: '+files+' files, '+bytes+' bytes, '+mode+' view. Repository paths and common credential patterns checked; not a guarantee against all sensitive content.');
