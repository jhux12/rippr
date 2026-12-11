import {fileURLToPath} from 'node:url';
export async function verifyAccountEndpoints(request=fetch){
 const call=async(name,data)=>{
  const response=await request('https://us-central1-rippr-2b01c.cloudfunctions.net/'+name,{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://www.rippr.gg'},body:JSON.stringify({data}),signal:AbortSignal.timeout(45000)});
  const body=await response.json();
  if(response.headers.get('access-control-allow-origin')!=='https://www.rippr.gg')throw Error(name+': browser CORS check failed.');
  return{status:response.status,body};
 };
 const runtime=await call('ripprRuntime',{});
 if(runtime.status!==200||!['live','test'].includes(runtime.body.result?.mode))throw Error('Runtime endpoint check failed.');
 const mode=runtime.body.result.mode;
 for(const name of ['ripprAccount','ripprMuseum']){
  const result=await call(name,{action:name==='ripprMuseum'?'own':'snapshot',runtimeMode:mode});
  if(result.status!==401||result.body.error?.status!=='UNAUTHENTICATED')throw Error(name+': expected the authentication guard; received HTTP '+result.status+'.');
 }
 return mode;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const mode=await verifyAccountEndpoints();
 console.log(`PASS: runtime mode ${mode}; account/museum endpoints reachable, browser CORS valid, anonymous account access blocked.`);
}
