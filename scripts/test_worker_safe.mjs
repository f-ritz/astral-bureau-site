import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const config=JSON.parse(readFileSync(join(fileURLToPath(new URL('..',import.meta.url)),'wrangler.jsonc'),'utf8'));
assert.deepEqual(config.triggers.crons,['0 * * * *']);
assert.equal(config.vars.INTAKE_ENABLED,'false');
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
console.log('PASS: checkout fails closed and static site remains accessible');
