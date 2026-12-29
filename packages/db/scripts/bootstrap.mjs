import {assertMigrationTarget} from './target.mjs';
import pg from 'pg';
const {BOOTSTRAP_DATABASE_URL:url, ORCHESTRA_OWNER_EMAIL:email, ORCHESTRA_WORKSPACE_NAME:name}=process.env;
if(!url||!email||!name||!/^\S+@\S+\.\S+$/.test(email)||name.length>160)throw Error('Provide BOOTSTRAP_DATABASE_URL, ORCHESTRA_OWNER_EMAIL and ORCHESTRA_WORKSPACE_NAME');
assertMigrationTarget(url,process.env);
const u=new URL(url);if(!['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.searchParams.get('sslmode')!=='verify-full')throw Error('TLS verify-full required');
const db=new pg.Client({connectionString:url});await db.connect();
try{await db.query("INSERT INTO owner_bootstraps(email,workspace_name,expires_at) VALUES(lower($1),$2,now()+interval '1 day')",[email.trim(),name.trim()]);console.log('Single-use owner bootstrap registered; expires in 24 hours.')}finally{await db.end()}