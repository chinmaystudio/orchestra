import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
// Validate configuration shapes only: never connects, prints a URL, changes grants, or reads a secret file.
const freshRef=/^[a-z0-9]{20}$/;
const protectedRoles=new Set(["postgres","supabase_admin","supabase_auth_admin","supabase_storage_admin","authenticator","service_role","anon","authenticated","pgbouncer"]);
export function checkSupabaseConfig(env,scope="runtime"){
 const errors=[],ref=env.ORCHESTRA_SUPABASE_PROJECT_REF;
 if(!freshRef.test(ref??""))errors.push("ORCHESTRA_SUPABASE_PROJECT_REF: supply the dedicated 20-character project reference");
 if(!["runtime","migration","bootstrap"].includes(scope)){errors.push("Choose runtime, migration or bootstrap.");return errors;}
 const vars=scope==="runtime"?["DATABASE_URL","AUTH_DATABASE_URL","WORKER_DATABASE_URL"]:scope==="migration"?["MIGRATION_DATABASE_URL"]:["BOOTSTRAP_DATABASE_URL"];
 const seen=new Set();
 for(const name of vars){
  const raw=env[name];if(!raw){errors.push(name+": missing");continue;}
  let u,user;try{u=new URL(raw);user=decodeURIComponent(u.username);}catch{errors.push(name+": invalid connection URI");continue;}
  const host=u.hostname.toLowerCase(),pool=/^[a-z0-9.-]+\.pooler\.supabase\.com$/.test(host),direct=host==="db."+ref+".supabase.co";const port=u.port||"5432";const login=pool?user.slice(0,-("."+ref).length):user;
  const bad=msg=>errors.push(name+": "+msg);
  if(!["postgres:","postgresql:"].includes(u.protocol)||u.hash||!u.password||u.pathname!=="/postgres")bad("requires a password-authenticated Postgres URI and the named managed database");
  if(u.searchParams.getAll("sslmode").length!==1||u.searchParams.get("sslmode")!=="verify-full")bad("requires sslmode=verify-full");
  if(!pool&&!direct||pool&&!user.endsWith("."+ref))bad("connection does not match the dedicated managed project");
  if(scope==="runtime"&&(!pool||port!=="6543"))bad("serverless runtime requires the managed transaction pooler on port 6543");
  if(scope!=="runtime"&&(port!=="5432"||u.searchParams.get("pgbouncer")==="true"))bad("use direct or session mode on port 5432");
  if(!/^orchestra_[a-z][a-z0-9_]*$/.test(login)||protectedRoles.has(login)||/^pg_|^supabase_/.test(login))bad("use a provisioned Orchestra-specific login, never the provider owner or an API role");
  if(scope==="runtime"&&["orchestra_gate","orchestra_bootstrap","orchestra_migrator"].includes(login))bad("migration or owner capability cannot serve requests");if(seen.has(login))bad("each capability needs a distinct login");seen.add(login);
 }
 if(scope==="migration"&&env.ORCHESTRA_MIGRATION_CONFIRM!=="postgres")errors.push("ORCHESTRA_MIGRATION_CONFIRM must equal the dedicated managed database name");
 if(scope==="migration"&&env.ORCHESTRA_DATA_API_DISABLED!=="confirmed")errors.push("Confirm the actual hosted Data API is disabled before migration");
 return errors;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const failures=checkSupabaseConfig(process.env,process.argv[2]??"runtime");if(failures.length){console.error(failures.join("\n"));process.exitCode=1;}else console.log("Configuration shape OK. No connection, grant or hosted setting was verified.");}
