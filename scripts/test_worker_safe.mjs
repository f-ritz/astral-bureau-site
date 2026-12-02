import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const config=JSON.parse(readFileSync(join(fileURLToPath(new URL('..',import.meta.url)),'wrangler.jsonc'),'utf8'));
assert.deepEqual(config.triggers.crons,['0 * * * *']);
assert.equal(config.vars.INTAKE_ENABLED,'true');
assert.equal(config.d1_databases?.length,1);
assert.equal(config.d1_databases[0].binding,'INTAKE_DB');
assert.equal(config.d1_databases[0].database_name,'astral-bureau-intake');
assert.equal(config.d1_databases[0].database_id,'3f07b280-9ef9-42e6-b570-28cedea2d606');


import worker from '../src/intake-worker.js';

const origin='https://astralbureau.com';
const env={
  ASSETS:{fetch:async()=>new Response('public site',{status:200})},
  INTAKE_ENABLED:'false',
  PUBLIC_ORIGIN:origin,
  SHEET_ID:'test-sheet-id'
};
const req=(path,method='GET')=>new Request(origin+path,{
  method,
  ...(method==='POST'?{
    headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({product_code:'CARDS-22'})
  }:{})
});
const getJSON=async path=>{
  const response=await worker.fetch(req(path),env);
  return {status:response.status,body:await response.json()};
};
let r=await getJSON('/api/intake-status');
assert.equal(r.status,200);
assert.equal(r.body.intake_enabled,false);
r=await getJSON('/api/order-status?session_id=cs_test_12345678901234567890');
assert.equal(r.status,503);
assert.equal(r.body.status,'unavailable');
let response=await worker.fetch(req('/api/start-checkout','POST'),env);
assert.equal(response.status,503);
response=await worker.fetch(req('/api/stripe-webhook','POST'),env);
assert.equal(response.status,503);
response=await worker.fetch(req('/'),env);
assert.equal(response.status,200);
assert.equal(await response.text(),'public site');
env.INTAKE_ENABLED='true';
r=await getJSON('/api/intake-status');
assert.equal(r.body.intake_enabled,false);
// The production site can be open for three written readings while all
// staged premium products and the original live consultation remain closed.
const staged = ['LIVE-53','REPORT-125','SYNASTRY-188','REPORT-280',
  'SYNASTRY-440','REPORT-CALL-791','ELECTIONAL-1340','ELECTIONAL-2240'];
env.INTAKE_DB = {prepare: () => {throw new Error('Blocked products must not write to D1.');}};
env.STRIPE_SECRET_KEY = 'sk_test_dummy';
env.STRIPE_WEBHOOK_SECRET = 'whsec_dummy';
env.GOOGLE_SERVICE_ACCOUNT_JSON = '{}';
r=await getJSON('/api/intake-status');
assert.equal(r.body.intake_enabled,true);
for (const product_code of staged) {
  const purchase = new Request(origin+'/api/start-checkout',{
    method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({product_code, email:'example@example.com',
      acknowledgment:true, adult_confirmed:true})
  });
  const rejected=await worker.fetch(purchase,env);
  assert.equal(rejected.status,400, product_code+' must remain unavailable');
  assert.match((await rejected.json()).error,/coming soon/i);
}
console.log('PASS: checkout fails closed and static site remains accessible');
