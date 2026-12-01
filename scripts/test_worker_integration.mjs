import assert from 'node:assert/strict';
import { webcrypto, createHmac } from 'node:crypto';
import worker from '../src/intake-worker.js';

// Isolated integration test: no live Stripe, Cloudflare, or Google credentials.
// Node 22+ exposes Web Crypto natively on globalThis.crypto.
const origin='https://astralbureau.com';
const stripeSecret='sk_test_LOCAL_ONLY_FAKE';
const webhookSecret='whsec_LOCAL_ONLY_FAKE';
const rows=new Map();
const writes=[];
const sessions=[];
let refundNote='Website intake — verified Stripe checkout';
let refundStatus='Paid';
const replies=(json,status=200)=>new Response(JSON.stringify(json),{
  status,headers:{'Content-Type':'application/json'}
});

const mockD1={
  prepare(sql) {
    let args=[];
    return {
      bind(...values){args=values;return this;},
      async first(){
        if(sql.includes('WHERE id=?'))return rows.get(args[0]) || null;
        if(sql.includes('WHERE stripe_session_id=?')) {
          return [...rows.values()].find(x=>x.stripe_session_id===args[0]) || null;
        }
        throw new Error('Unexpected D1 SELECT '+sql);
      },
      async run(){
        if(sql.startsWith('INSERT INTO intake_orders')) {
          const [id,product_code,email,payload,submitted_at,status]=args;
          rows.set(id,{id,product_code,email,payload,submitted_at,status,
            stripe_session_id:null,synced_at:null,sync_lock_until:null});
          return {meta:{changes:1}};
        }
        if(sql.includes('SET stripe_session_id=?')) {
          const [stripe_session_id,id]=args;
          rows.get(id).stripe_session_id=stripe_session_id;
          return {meta:{changes:1}};
        }
        if(sql.includes('SET status=?, paid_at=?, sync_lock_until=?')) {
          const [status,paid_at,sync_lock_until,id]=args;
          Object.assign(rows.get(id),{status,paid_at,sync_lock_until});
          return {meta:{changes:1}};
        }
        if(sql.includes("SET synced_at=?, status='synced'")) {
          const [synced_at,id]=args;
          Object.assign(rows.get(id),{synced_at,status:'synced',
            payload:'{}',email:'',sync_lock_until:null});
          return {meta:{changes:1}};
        }
        if(sql.includes("SET status=?, payload='{}', email=''")) {
          const [status,id,session]=args;
          const r=rows.get(id);
          if(r.stripe_session_id===session && !r.synced_at) {
            Object.assign(r,{status,payload:'{}',email:''});
            return {meta:{changes:1}};
          }
          return {meta:{changes:0}};
        }
        if(sql.includes('SET sync_lock_until=NULL')) {
          const [id]=args;rows.get(id).sync_lock_until=null;
          return {meta:{changes:1}};
        }
        throw new Error('Unexpected D1 UPDATE '+sql);
      }
    };
  }
};

const keys=await webcrypto.subtle.generateKey({
  name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
  publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'
},true,['sign','verify']);
const der=await webcrypto.subtle.exportKey('pkcs8',keys.privateKey);
const b64=Buffer.from(der).toString('base64');
const private_key='-----BEGIN PRIVATE KEY-----\n'+b64+
  '\n-----END PRIVATE KEY-----';
const env={
  ASSETS:{fetch:async()=>new Response('site')},
  INTAKE_ENABLED:'true', INTAKE_DB:mockD1,
  PUBLIC_ORIGIN:origin, SHEET_ID:'sandbox-sheet-id',
  STRIPE_SECRET_KEY:stripeSecret, STRIPE_WEBHOOK_SECRET:webhookSecret,
  GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({
    client_email:'integration@example.invalid',private_key
  })
};
const oldFetch=globalThis.fetch;
globalThis.fetch=async (url,opts={})=>{
  const target=String(url);
  if(target==='https://api.stripe.com/v1/checkout/sessions') {
    const form=new URLSearchParams(opts.body);
    assert.equal(form.get('line_items[0][price_data][unit_amount]'),'2200');
    assert.equal(form.has('payment_method_types[0]'),false);
    assert.equal(form.get('metadata[product_code]'),'CARDS-22');
    assert.equal(form.has('metadata[birth_date]'),false);
    const session={id:'cs_test_INTEGRATION'+(sessions.length+1)+'123456789012',
      url:'https://checkout.stripe.com/c/pay/test-session-'+sessions.length};
    sessions.push({session,form});
    return replies(session);
  }
  if(target==='https://oauth2.googleapis.com/token')return replies({access_token:'fake-token'});
  if(target.includes('sheets.googleapis.com') && target.includes('values:batchUpdate')) {
    const write=JSON.parse(opts.body);
    writes.push(write);
    for(const item of write.data) {
      if(item.range==="'Order Records'!C3:C3") refundStatus=item.values[0][0];
      if(item.range==="'Order Records'!AE3:AE3") refundNote=item.values[0][0];
    }
    return replies({totalUpdatedRows:2});
  }
  if(target.includes('sheets.googleapis.com') && target.includes('/values/')) {
    if(decodeURIComponent(target).includes("'Order Records'!A2:AE101")) {
      const record=Array(31).fill('');
      record[0]='ORDER-RECONCILED';
      record[2]=refundStatus;
      record[4]='CARDS-22';
      record[28]='pi_test_123';
      record[30]=refundNote;
      return replies({values:[['DEMO-ORDER'],record]});
    }
    return replies({values:[['DEMO-ORDER']]});
  }
  throw new Error('Unexpected network request '+target);
};

const makeIntake=()=>new Request(origin+'/api/start-checkout',{
  method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
  body:JSON.stringify({
    product_code:'CARDS-22',
    name:'Test Client',email:'test@example.invalid',
    question_one:'One question?', acknowledgment:true,adult_confirmed:true,
    amount:1 // Tampering with browser price must not alter server price.
  })
});
const sign=raw=>{
  const ts=Math.floor(Date.now()/1000);
  const digest=createHmac('sha256',webhookSecret).update(ts+'.'+raw).digest('hex');
  return 't='+ts+',v1='+digest;
};
const hook=async (type,session,valid=true)=>{
  const raw=JSON.stringify({id:'evt_'+type.replace(/[^a-z]/g,'')+'12345',created:Math.floor(Date.now()/1000),
    type,data:{object:session}});
  return worker.fetch(new Request(origin+'/api/stripe-webhook',{
    method:'POST',
    headers:{'Stripe-Signature':valid?sign(raw):'t=1,v1=bad',
      'Content-Type':'application/json'},
    body:raw
  }),env);
};
try {
  const init=await worker.fetch(makeIntake(),env);
  assert.equal(init.status,200);
  assert.equal(writes.length,0,'No intake records before payment');

  assert.equal(sessions.length,1);
  const liveAttempt=await worker.fetch(new Request(origin+'/api/start-checkout',{
    method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
    body:JSON.stringify({product_code:'LIVE-53',email:'test@example.invalid',
      question_one:'test',time_zone:'America/Chicago',acknowledgment:true,adult_confirmed:true})
  }),env);
  assert.equal(liveAttempt.status,400);
  assert.match((await liveAttempt.json()).error,/coming soon/i);
  assert.equal(sessions.length,1,'Live sessions cannot create Stripe checkouts');
  const sessionId=sessions[0].session.id;
  const orderId=sessions[0].form.get('metadata[order_id]');
  assert.ok(rows.get(orderId));
  const paidSession={object:'checkout.session',id:sessionId,
    metadata:{order_id:orderId,product_code:'CARDS-22'},
    client_reference_id:orderId,payment_status:'paid',currency:'usd',
    amount_subtotal:2200,amount_total:2200,
    customer_details:{email:'test@example.invalid'},
    payment_intent:'pi_test_123'};
  const bad=await hook('checkout.session.completed',paidSession,false);
  assert.equal(bad.status,400);
  assert.equal(writes.length,0);
  const paid=await hook('checkout.session.completed',paidSession);
  assert.equal(paid.status,200);
  assert.equal(writes.length,1);
  assert.equal(writes[0].valueInputOption,'RAW');
  assert.equal(writes[0].data.length,3);
  const duplicate=await hook('checkout.session.completed',paidSession);
  assert.equal(duplicate.status,200);
  assert.equal(writes.length,1,'Replay must not duplicate Sheets entry');
  assert.equal(rows.get(orderId).payload,'{}','Synced private answers cleared from D1');
  const check=await worker.fetch(new Request(origin+
    '/api/order-status?session_id='+encodeURIComponent(sessionId)),env);
  assert.equal((await check.json()).status,'confirmed');

  const refundedCharge={object:'charge',id:'ch_test_123',payment_intent:'pi_test_123',
    amount:2200,amount_refunded:2200,currency:'usd',refunded:true};
  const badRefund=await hook('charge.refunded',refundedCharge,false);
  assert.equal(badRefund.status,400);
  const refunded=await hook('charge.refunded',refundedCharge);
  assert.equal(refunded.status,200);
  assert.equal((await refunded.json()).recorded,true);
  assert.equal(refundStatus,'Refunded');
  assert.match(refundNote,/Refunded \$22\.00 of \$22\.00/);
  assert.ok(writes.at(-1).data.some(x=>x.range==="'Order Records'!P3:P3" &&
    x.values[0][0]==='Refunded'),'Full refund closes an undelivered order');
  const refundWrites=writes.length;
  const replay=await hook('charge.refunded',refundedCharge);
  assert.equal(replay.status,200);
  assert.equal(writes.length,refundWrites,'Replayed refund must not duplicate notes');
  assert.equal(rows.get(orderId).payload,'{}','Refund must not restore D1 intake PII');

  await worker.fetch(makeIntake(),env);
  const second=sessions[1];
  const failedId=second.form.get('metadata[order_id]');
  const failed={...paidSession,id:second.session.id,client_reference_id:failedId,
    metadata:{order_id:failedId,product_code:'CARDS-22'},payment_status:'unpaid'};
  const failRes=await hook('checkout.session.async_payment_failed',failed);
  assert.equal(failRes.status,200);
  assert.equal(rows.get(failedId).payload,'{}');
  assert.equal(writes.length,2,'Failed payment must not enter Sheets');
  console.log('PASS: server fixed price, no live checkout, signed payment and refund, idempotent Sheets sync, and failed-payment privacy');
} finally {
  globalThis.fetch=oldFetch;
}
