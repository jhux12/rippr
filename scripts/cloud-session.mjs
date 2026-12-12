import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {writeFile,chmod} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

export async function existingSession({cloudToken,accounts,selectAccount,firebaseAccount,refreshFirebase,now=Date.now()}){
 try{const token=cloudToken();if(token)return token}catch{}
 const available=accounts(),firebase=firebaseAccount();
 const selected=available.find(account=>account.account===firebase?.user?.email)||(available.length===1?available[0]:null);
 if(selected){try{selectAccount(selected.account);const token=cloudToken();if(token)return token}catch{}}
 if(firebase?.tokens){
  const saved=firebase.tokens;
  if(saved.access_token&&saved.access_token!==saved.refresh_token&&saved.expires_at>now+600000)return saved.access_token;
  if(saved.refresh_token){const fresh=await refreshFirebase(saved.refresh_token);if(fresh?.access_token&&fresh.access_token!==saved.refresh_token&&fresh.expires_at>now+60000)return fresh.access_token;}
 }
 throw Error('No usable Google or saved Firebase credentials were found. This script cannot deploy without an authorized session.');
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const require=createRequire(import.meta.url),auth=require('firebase-tools/lib/auth');
  const run=args=>execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
  const token=await existingSession({
   cloudToken:()=>run(['auth','print-access-token']),
   accounts:()=>{try{return JSON.parse(run(['auth','list','--format=json']))}catch{return[]}},
   selectAccount:account=>run(['config','set','account',account]),
   firebaseAccount:()=>auth.getProjectDefaultAccount(process.cwd()),
   refreshFirebase:refresh=>auth.getAccessToken(refresh,['https://www.googleapis.com/auth/cloud-platform'])
  });
  const destination=process.argv[2];if(!destination)throw Error('A private temporary token file is required.');
  await writeFile(destination,token+'\n',{mode:0o600});await chmod(destination,0o600);
  console.log('Using existing authorized credentials. No new login was started.');
 }catch{console.error('Could not reuse a Google or saved Firebase session. No deployment was attempted.');process.exitCode=1}
}
