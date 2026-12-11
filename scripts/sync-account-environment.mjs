import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const project='rippr-2b01c';
export const accountParameters=['SITE_MODE','LIVE_PUBLIC_ACCESS','LIVE_PURCHASES_ENABLED','STRIPE_LIVE_TOPUPS_ENABLED','FREE_TEST_TOPUPS','STRIPE_TEST_TOPUPS_ENABLED','EMAIL_ENABLED','EMAIL_SITE_URL','EMAIL_FROM','EMAIL_REPLY_TO'];
export function mergeAccountEnvironment(source,values){
 if(!['live','test'].includes(values.SITE_MODE))throw Error('The deployed account mode could not be verified; no environment file was changed.');
 let result=source;
 for(const name of accountParameters){
  if(values[name]===undefined)continue;
  const value=String(values[name]);
  if(/[\r\n]/.test(value))throw Error('Invalid account parameter; stopped.');
  // dotenv quoted values preserve spaces in a sender name and escaped quotes.
  const line=name+'='+JSON.stringify(value),pattern=new RegExp('^'+name+'=.*$','m');
  result=pattern.test(result)?result.replace(pattern,()=>line):result.trimEnd()+'\n'+line+'\n';
 }
 return result.trimStart().trimEnd()+'\n';
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const describe=name=>JSON.parse(execFileSync('gcloud',['functions','describe',name,'--gen2','--region=us-central1','--project='+project,'--format=json'],{encoding:'utf8',maxBuffer:2*1024*1024}));
 const account=describe('ripprAccount').serviceConfig?.environmentVariables||{};
 const runtime=describe('ripprRuntime').serviceConfig?.environmentVariables||{};
 if(runtime.SITE_MODE!==account.SITE_MODE)throw Error('Deployed runtime/account modes differ; stopped before changing deployment configuration.');
 const file=new URL('../functions/.env.'+project,import.meta.url);
 let source='';try{source=await readFile(file,'utf8')}catch(error){if(error.code!=='ENOENT')throw error}
 await writeFile(file,mergeAccountEnvironment(source,account),{mode:0o600});
 console.log('Preserved deployed account mode and nonsecret switches. API keys and customer records unchanged.');
}
