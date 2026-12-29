// Run locally; send only the public registry to Vercel. Never print secret keys.
import { mkdir,writeFile } from 'node:fs/promises'; import { randomUUID, webcrypto } from 'node:crypto'; import { resolve } from 'node:path';
const dir=resolve('.release-secrets',randomUUID()); await mkdir(dir,{recursive:true,mode:0o700});
const worker={},server={}; for(const [prefix,tag] of [['GATEWAY','browser'],['JOBS','jobs']]){const kid=tag+'-'+randomUUID();const key=await webcrypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 worker[prefix+'_KEY_ID']=kid;worker[prefix+'_PRIVATE_JWK']=JSON.stringify(await webcrypto.subtle.exportKey('jwk',key.privateKey));
 server[prefix+'_PUBLIC_KEYS_JSON']=JSON.stringify({[kid]:await webcrypto.subtle.exportKey('jwk',key.publicKey)});}
await writeFile(resolve(dir,'worker-secrets.json'),JSON.stringify(worker,null,2),{mode:0o600,flag:'wx'});await writeFile(resolve(dir,'vercel-public.json'),JSON.stringify(server,null,2),{mode:0o600,flag:'wx'});console.log('Created service keys in '+dir+'. Restrict ACLs to the deployment owner on Windows; never commit or share this folder.');
