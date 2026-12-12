import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existingSession} from '../scripts/cloud-session.mjs';
const now=1800000000000;
const defaults=()=>({cloudToken:()=>{throw Error('No active account')},accounts:()=>[],selectAccount:()=>{throw Error('Unexpected selection')},firebaseAccount:()=>null,refreshFirebase:()=>{throw Error('Unexpected refresh')},now});
test('active Cloud identity is reused without any sign-in or account selection',async()=>{
 assert.equal(await existingSession({...defaults(),cloudToken:()=> 'existing-access'}),'existing-access');
});
test('a single saved Google account is selected when none is active',async()=>{
 let selected=false;
 assert.equal(await existingSession({...defaults(),accounts:()=>[{account:'owner@example.com'}],selectAccount:email=>{assert.equal(email,'owner@example.com');selected=true},cloudToken:()=>{if(!selected)throw Error('No active account');return 'selected-access'}}),'selected-access');
});
test('saved Firebase access and refreshed sessions work without a gcloud account',async()=>{
 const firebase={user:{email:'owner@example.com'},tokens:{access_token:'saved-access',expires_at:now+3600000}};
 assert.equal(await existingSession({...defaults(),firebaseAccount:()=>firebase}),'saved-access');
 firebase.tokens={refresh_token:'private-refresh',expires_at:0};
 assert.equal(await existingSession({...defaults(),firebaseAccount:()=>firebase,refreshFirebase:async token=>{assert.equal(token,'private-refresh');return{access_token:'renewed-access',expires_at:now+3600000}}}),'renewed-access');
});
test('ambiguous accounts are not picked arbitrarily, and unusable refresh tokens cannot masquerade as access tokens',async()=>{
 await assert.rejects(existingSession({...defaults(),accounts:()=>[{account:'a'},{account:'b'}]}),/No usable/);
 await assert.rejects(existingSession({...defaults(),firebaseAccount:()=>({tokens:{refresh_token:'private-refresh'}}),refreshFirebase:async()=>({access_token:'private-refresh',expires_at:now+3600000})}),/No usable/);
});
