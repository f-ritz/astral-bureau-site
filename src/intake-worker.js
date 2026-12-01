/**
 * The Astral Bureau — Cloudflare Worker checkout / paid-intake sync.
 *
 * INACTIVE until this file is selected as the Worker entry point and
 * INTAKE_ENABLED=true plus required secrets/bindings are configured.
 * No browser call can write to Google Sheets.
 * Google Sheets writes happen ONLY after verifying Stripe's webhook signature
 * AND checking payment_status=paid, amount, currency and bound session.
 */
const PRODUCTS = Object.freeze({
  'CARDS-22': { slug: 'five-card', name: 'Five-Card Reading', cents: 2200 },
  'OUTLOOK-28': { slug: 'outlook', name: 'Five-Year Outlook: Written Reading', cents: 2800 },
  'CARTOMANCY-35': { slug: 'written', name: 'Written Consultation', cents: 3500 },
  'LIVE-53': { slug: 'live', name: 'Live Consultation', cents: 5300 }
});

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const DB_TABLE = 'intake_orders';

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function backendConfigured(env) {
  return Boolean(env.INTAKE_DB && env.ASSETS && env.STRIPE_SECRET_KEY &&
    env.STRIPE_WEBHOOK_SECRET && env.GOOGLE_SERVICE_ACCOUNT_JSON &&
    env.SHEET_ID && env.PUBLIC_ORIGIN);
}
function ready(env) {
  return env.INTAKE_ENABLED === 'true' && backendConfigured(env);
}

function checkOrigin(req, env) {
  const configured = new URL(env.PUBLIC_ORIGIN);
  const actual = new URL(req.url);
  return req.headers.get('Origin') === configured.origin &&
    actual.origin === configured.origin &&
    req.headers.get('Sec-Fetch-Site') !== 'cross-site';
}

function clean(value, max = 700) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function validISODate(s) {
  if (!/^\d{4}-\d\d-\d\d$/.test(s || '')) return false;
  const date = new Date(s + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s;
}

function isAdult(dateISO) {
  if (!validISODate(dateISO)) return false;
  const today = new Date();
  const current = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(today);
  const o = Object.fromEntries(current.map(x => [x.type, x.value]));
  const cutoff = String(Number(o.year)-18).padStart(4,'0') + '-' + o.month + '-' + o.day;
  return dateISO <= cutoff && dateISO >= '1900-01-01';
}

function validateIntake(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid intake.');
  const product = PRODUCTS[input.product_code];
  if (!product) throw new Error('Unknown reading.');
  // The live consultation is not bookable even if this endpoint is called directly.
  if (input.product_code === 'LIVE-53') throw new Error('Live consultations are coming soon.');
  if (input.acknowledgment !== true || input.adult_confirmed !== true) {
    throw new Error('Please confirm the service terms and adult eligibility.');
  }

  const email = clean(input.email, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\r\n]/.test(email)) {
    throw new Error('A valid email address is required.');
  }
  const payload = {
    product_code: input.product_code,
    name: clean(input.name, 100),
    email,
    birth_date: '',
    birth_time: '',
    birth_time_certainty: 'Unknown',
    birth_city: '',
    birth_country: '',
    focus: [],
    context: '',
    question_one: '',
    question_two: '',
    question_three: '',
    time_zone: '',
    availability: '',
    terms_accepted: true,
    adult_confirmed: true
  };

  if (input.product_code === 'OUTLOOK-28') {
    payload.birth_date = clean(input.birth_date, 10);
    // The birth date verifies adult eligibility for this product.
    if (!isAdult(payload.birth_date)) throw new Error('A valid adult date of birth is required.');
    payload.birth_time = clean(input.birth_time, 5);
    if (payload.birth_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(payload.birth_time)) {
      throw new Error('Invalid birth time.');
    }
    payload.birth_time_certainty = ['Exact', 'Approximate', 'Unknown']
      .includes(input.birth_time_certainty) ? input.birth_time_certainty : 'Unknown';
    payload.birth_city = clean(input.birth_city, 120);
    payload.birth_country = clean(input.birth_country, 120);
    const allowed = ['Career and work', 'Relationships', 'Home and family',
      'Personal growth', 'Major decisions', 'General outlook'];
    payload.focus = Array.isArray(input.focus) ?
      [...new Set(input.focus.filter(v => allowed.includes(v)))].slice(0, 6) : [];
    payload.context = clean(input.context, 1500);
  } else {
    payload.question_one = clean(input.question_one, 700);
    if (!payload.question_one) throw new Error('Please include your question or topic.');
    if (input.product_code === 'CARTOMANCY-35') {
      payload.question_two = clean(input.question_two, 700);
      payload.question_three = clean(input.question_three, 700);
    }
    if (input.product_code === 'LIVE-53') {
      payload.time_zone = clean(input.time_zone, 100);
      if (!payload.time_zone) throw new Error('Please provide your time zone.');
      payload.availability = clean(input.availability, 250);
    }
  }
  return {product, payload};
}

async function startCheckout(req, env) {
  if (!ready(env)) return reply({error:'Checkout is not open.'}, 503);
  if (!checkOrigin(req, env)) return reply({error:'Invalid request origin.'}, 403);
  if (!req.headers.get('Content-Type')?.startsWith('application/json')) {
    return reply({error:'JSON required.'}, 415);
  }
  const maxBytes = 16000;
  if (Number(req.headers.get('Content-Length') || 0) > maxBytes) {
    return reply({error:'Submission too long.'}, 413);
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > maxBytes) return reply({error:'Submission too long.'}, 413);

  let parsed;
  try { parsed = JSON.parse(raw); } catch { return reply({error:'Invalid JSON.'}, 400); }
  let intake;
  try { intake = validateIntake(parsed); }
  catch(e) { return reply({error:e.message}, 400); }

  const id = 'AB-' + crypto.randomUUID();
  const submitted = new Date().toISOString();
  await env.INTAKE_DB.prepare(
    'INSERT INTO intake_orders (id, product_code, email, payload, submitted_at, status) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(id, intake.payload.product_code, intake.payload.email,
    JSON.stringify(intake.payload), submitted, 'pending').run();

  const origin = new URL(env.PUBLIC_ORIGIN).origin;
  const body = new URLSearchParams();
  body.set('mode','payment');
  body.set('customer_email', intake.payload.email);
  body.set('client_reference_id', id);
  body.set('line_items[0][price_data][currency]','usd');
  body.set('line_items[0][price_data][unit_amount]', String(intake.product.cents));
  body.set('line_items[0][price_data][product_data][name]', intake.product.name);
  body.set('line_items[0][quantity]', '1');
  body.set('metadata[order_id]', id);
  body.set('metadata[product_code]', intake.payload.product_code);
  body.set('success_url', origin + '/intake-complete.html?session_id={CHECKOUT_SESSION_ID}');
  body.set('cancel_url', origin + '/intake.html?service=' + encodeURIComponent(intake.product.slug) + '&cancelled=1');
  // Stripe's expiry ensures abandoned pre-payment intakes don't remain usable indefinitely.
  body.set('expires_at', String(Math.floor(Date.now()/1000) + 86400));

  const sessionResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method:'POST',
    headers:{
      'Authorization':'Bearer ' + env.STRIPE_SECRET_KEY,
      'Content-Type':'application/x-www-form-urlencoded',
      'Idempotency-Key':id
    },
    body:body.toString()
  });

  if (!sessionResponse.ok) return reply({error:'Checkout could not be created.'}, 502);
  const session = await sessionResponse.json();
  if (!session.id || !/^https:\/\/checkout\.stripe\.com\//.test(session.url || '')) {
    return reply({error:'Invalid checkout response.'}, 502);
  }
  await env.INTAKE_DB.prepare(
    'UPDATE intake_orders SET stripe_session_id=? WHERE id=? AND status=?'
  ).bind(session.id, id, 'pending').run();
  return reply({url:session.url}, 200);
}

function toHex(bytes) {
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2,'0')).join('');
}

function equalConstantTime(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff=0;
  for(let i=0;i<a.length;i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyStripeSignature(raw, sigHeader, secret) {
  if (!sigHeader) return false;
  const pieces = sigHeader.split(',').map(s => s.trim());
  const t = pieces.find(s=>s.startsWith('t='))?.slice(2);
  const signatures = pieces.filter(s=>s.startsWith('v1=')).map(s=>s.slice(3));
  if (!t || !/^\d+$/.test(t) || !signatures.length) return false;
  const stamp = Number(t);
  if (!Number.isFinite(stamp) || Math.abs(Date.now()/1000 - stamp) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature = await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(t + '.' + raw));
  const correct = toHex(signature);
  return signatures.some(s => equalConstantTime(s,correct));
}

function sheetDay(iso) {
  if (!validISODate(iso)) return '';
  const parts = iso.split('-').map(Number);
  return Date.UTC(parts[0], parts[1]-1, parts[2]) / 86400000 + 25569;
}

function sheetDateTime(iso) {
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US',{
    timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  }).formatToParts(dt);
  const obj = Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return Date.UTC(Number(obj.year), Number(obj.month)-1,Number(obj.day),
    Number(obj.hour), Number(obj.minute), Number(obj.second))/86400000 + 25569;
}

function encodeBase64Url(s) {
  const bytes = typeof s==='string' ? new TextEncoder().encode(s) : s;
  let binary = '';
  for(const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

async function googleAccessToken(env) {
  const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const ts = Math.floor(Date.now()/1000);
  const header = encodeBase64Url(JSON.stringify({alg:'RS256',typ:'JWT'}));
  const claim = encodeBase64Url(JSON.stringify({
    iss:sa.client_email,scope:SHEETS_SCOPE,aud:'https://oauth2.googleapis.com/token',
    iat:ts,exp:ts+3000
  }));
  const unsigned = header + '.' + claim;
  const keyBase64 = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----/g,'')
    .replace(/-----END PRIVATE KEY-----/g,'').replace(/\s/g,'');
  const pem = Uint8Array.from(atob(keyBase64),ch=>ch.charCodeAt(0));
  const privateKey = await crypto.subtle.importKey('pkcs8',pem,
    {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,
    new TextEncoder().encode(unsigned));
  const jwt = unsigned + '.' + encodeBase64Url(new Uint8Array(sig));
  const response = await fetch('https://oauth2.googleapis.com/token',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({
      grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion:jwt
    }).toString()
  });
  if(!response.ok) throw new Error('Google service-account authentication failed.');
  const data = await response.json();
  if(!data.access_token) throw new Error('No Sheets access token returned.');
  return data.access_token;
}

async function googleGetValues(env,token,range) {
  const url = 'https://sheets.googleapis.com/v4/spreadsheets/' +
    encodeURIComponent(env.SHEET_ID) + '/values/' + encodeURIComponent(range);
  const response = await fetch(url,{headers:{Authorization:'Bearer '+token}});
  if(!response.ok) throw new Error('Unable to read target Sheets range.');
  return (await response.json()).values || [];
}

async function syncPaidOrderToSheets(env,order,session,paidAt) {
  const token=await googleAccessToken(env);
  const orderIDs=await googleGetValues(env,token,"'Order Records'!A2:A101");
  const intakeIDs=await googleGetValues(env,token,"'Intake Responses'!A2:A101");
  const locate = (rows,id) => rows.findIndex(x=>x && x[0] === id);
  let orderRow=locate(orderIDs,order.id);
  let intakeRow=locate(intakeIDs,order.id);
  if(orderRow<0) {
    orderRow=orderIDs.findIndex(x=>!x || !x[0]);
    if(orderRow<0) orderRow=orderIDs.length;
  }
  if(intakeRow<0) {
    intakeRow=intakeIDs.findIndex(x=>!x || !x[0]);
    if(intakeRow<0) intakeRow=intakeIDs.length;
  }
  if(orderRow>=100 || intakeRow>=100) throw new Error('Sheets order capacity exceeded. Extend register templates.');

  const data=JSON.parse(order.payload);
  const product=PRODUCTS[order.product_code];
  const stripeEmail=session.customer_details?.email || session.customer_email || order.email;
  const responseId='WEB-'+order.id;
  const now=new Date().toISOString();
  // For intake completed before checkout, the SLA clock starts when BOTH intake
  // and payment exist (the later time), never before payment was processed.
  const completeAt=paidAt>=order.submitted_at ? paidAt : order.submitted_at;
  const context=[data.context,data.question_one,data.question_two,data.question_three,
    data.time_zone ? 'Time zone: '+data.time_zone : '',
    data.availability ? 'Availability: '+data.availability : ''
  ].filter(Boolean).join('\n');
  const focus = Array.isArray(data.focus)?data.focus.join(', '):'';
  const paidSerial=sheetDateTime(paidAt);
  const submittedSerial=sheetDateTime(order.submitted_at);
  const birthSerial=sheetDay(data.birth_date);
  const num=orderRow+2, intakeNum=intakeRow+2;

  const items=[];
  if(locate(orderIDs,order.id)<0) {
    items.push({range:"'Order Records'!A"+num+":K"+num,values:[[
      order.id,session.id,'Paid',paidSerial,order.product_code,product.name,
      product.cents/100,data.name,stripeEmail,'Complete',sheetDateTime(completeAt)
    ]]});
    // L:O are existing per-row SLA/deadline formulas; never overwrite them.
    items.push({range:"'Order Records'!P"+num+":AE"+num,values:[[
      'Ready','',birthSerial,data.birth_time,data.birth_time_certainty,
      data.birth_city,data.birth_country,focus,context,responseId,submittedSerial,
      'Yes','',session.payment_intent || '','',
      'Website intake — verified Stripe checkout'
    ]]});
  }
  if(locate(intakeIDs,order.id)<0) {
    items.push({range:"'Intake Responses'!A"+intakeNum+":R"+intakeNum,values:[[
      order.id,'',responseId,submittedSerial,data.name,data.name,
      stripeEmail,birthSerial,data.birth_time,data.birth_time_certainty,
      data.birth_city,data.birth_country,focus,context,'Yes','Verified',
      sheetDateTime(now),'Verified paid Stripe session'
    ]]});
  }
  if(!items.length) return;
  const response=await fetch(
    'https://sheets.googleapis.com/v4/spreadsheets/' +
    encodeURIComponent(env.SHEET_ID) + '/values:batchUpdate',{
      method:'POST',headers:{
        Authorization:'Bearer '+token,
        'Content-Type':'application/json'
      },
      body:JSON.stringify({valueInputOption:'RAW',data:items})
    });
  if(!response.ok) throw new Error('Sheets paid-order write failed.');
}


/**
 * Sync Stripe-signed refund events to paid orders, identified by Stripe
 * PaymentIntent ID; never expose intake answers through refund events.
 */
async function syncRefundToSheets(env,event) {
  const obj=event.data?.object;
  const isChargeRefund=event.type==='charge.refunded';
  if(!obj || !/^evt_[A-Za-z0-9]+$/.test(event.id || '')) {
    throw new Error('Invalid refund event.');
  }
  if(isChargeRefund && (obj.object!=='charge' ||
    !Number.isInteger(obj.amount_refunded) || !Number.isInteger(obj.amount))) {
    throw new Error('Invalid charge refund event.');
  }
  if(!isChargeRefund && obj.object!=='refund') {
    throw new Error('Invalid failed refund event.');
  }
  const paymentIntent=obj.payment_intent;
  if(typeof paymentIntent!=='string' || !/^pi_[A-Za-z0-9]+$/.test(paymentIntent)) {
    return {ignored:true};
  }
  const token=await googleAccessToken(env);
  const sheetRows=await googleGetValues(env,token,"'Order Records'!A2:AE101");
  const index=sheetRows.findIndex(x=>x && x[28]===paymentIntent); // AC: Payment Intent ID
  if(index<0) return {ignored:true}; // Unrelated to orders in this register.
  const existing=sheetRows[index];
  const product=PRODUCTS[existing[4]];
  if(!product) return {ignored:true};
  const marker='Stripe event '+event.id+':';
  const prior=String(existing[30] || ''); // AE: Internal notes
  if(prior.includes(marker)) return {already_recorded:true};
  let status,detail;
  if(event.type==='refund.failed') {
    status='Refund failed';
    detail='Refund failed — manual review in Stripe (refund '+obj.id+')';
  } else {
    if(obj.currency!=='usd' || obj.amount!==product.cents ||
      obj.amount_refunded<=0 || obj.amount_refunded>obj.amount) {
      throw new Error('Refund details do not match order.');
    }
    status=obj.amount_refunded===obj.amount ? 'Refunded' : 'Partially refunded';
    detail=status+' 
  const raw=await req.text();
  const valid=await verifyStripeSignature(raw,req.headers.get('Stripe-Signature'),
    env.STRIPE_WEBHOOK_SECRET);
  if(!valid) return reply({error:'Invalid webhook signature.'},400);
  let event;
  try { event=JSON.parse(raw); }
  catch { return reply({error:'Malformed webhook.'},400); }
  if(['charge.refunded','refund.failed'].includes(event.type)) {
    const result=await syncRefundToSheets(env,event);
    return reply({received:true,...result});
  }
  if(['checkout.session.async_payment_failed','checkout.session.expired'].includes(event.type)) {
    const session=event.data?.object;
    const id=session?.metadata?.order_id;
    if(id && session?.id && session?.client_reference_id===id) {
      // A signed failure/expiry should not leave unpaid personal answers stored.
      const failureStatus=event.type==='checkout.session.expired' ? 'expired' : 'failed';
      await env.INTAKE_DB.prepare(
        "UPDATE intake_orders SET status=?, payload='{}', email='' " +
        "WHERE id=? AND stripe_session_id=? AND synced_at IS NULL"
      ).bind(failureStatus,id,session.id).run();
    }
    return reply({received:true});
  }
  if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) {
    return reply({received:true});
  }
  const session=event.data?.object;
  if(!session || session.object!=='checkout.session' || session.payment_status!=='paid') {
    return reply({received:true});
  }
  const id=session.metadata?.order_id;
  const productCode=session.metadata?.product_code;
  const product=PRODUCTS[productCode];
  // Verify the pre-tax fixed price. A future legally configured tax charge can
  // increase amount_total without invalidating an otherwise paid order.
  const subtotal=session.amount_subtotal ?? session.amount_total;
  if(!id || !product || session.currency!=='usd' ||
     subtotal!==product.cents || session.amount_total<subtotal ||
     session.client_reference_id!==id) {
    return reply({error:'Session details mismatch.'},400);
  }
  const order=await env.INTAKE_DB.prepare('SELECT * FROM intake_orders WHERE id=?').bind(id).first();
  if(!order || order.stripe_session_id!==session.id || order.product_code!==productCode) {
    return reply({error:'Paid session not linked to an intake.'},503);
  }
  if(order.synced_at) return reply({received:true,already_synced:true});
  const eventTime=typeof event.created==='number'?new Date(event.created*1000):new Date();
  const paidAt=eventTime.toISOString();
  const lockUntil=Math.floor(Date.now()/1000)+120;
  const lock=await env.INTAKE_DB.prepare(
    'UPDATE intake_orders SET status=?, paid_at=?, sync_lock_until=? ' +
    'WHERE id=? AND synced_at IS NULL AND (sync_lock_until IS NULL OR sync_lock_until < ?)'
  ).bind('paid',paidAt,lockUntil,id,Math.floor(Date.now()/1000)).run();
  if(!lock.meta || lock.meta.changes!==1) {
    // Concurrent webhook handler is processing this same session. Retry rather
    // than acknowledging before the Google Sheets write actually succeeds.
    return reply({error:'Order sync is processing.'},503);
  }
  try {
    await syncPaidOrderToSheets(env,order,session,paidAt);
    await env.INTAKE_DB.prepare(
      "UPDATE intake_orders SET synced_at=?, status='synced', payload='{}', email='', sync_lock_until=NULL WHERE id=?"
    ).bind(new Date().toISOString(),id).run();
    return reply({received:true,recorded:true});
  } catch(err) {
    await env.INTAKE_DB.prepare('UPDATE intake_orders SET sync_lock_until=NULL WHERE id=?')
      .bind(id).run();
    // Return non-2xx so Stripe retries the webhook. No client PII in logs.
    return reply({error:'Paid order could not be recorded; retry needed.'},503);
  }
}

async function getOrderStatus(req,env) {
  if(!backendConfigured(env)) return reply({status:'unavailable'},503);
  const id=new URL(req.url).searchParams.get('session_id') || '';
  if(!/^cs_[A-Za-z0-9_]{16,}$/.test(id)) {
    return reply({status:'invalid'},400);
  }
  const record=await env.INTAKE_DB.prepare(
    'SELECT status, synced_at FROM intake_orders WHERE stripe_session_id=?'
  ).bind(id).first();
  // Never return names, birth information, questions, or payment card details.
  if(!record) return reply({status:'unconfirmed'});
  return reply({status:record.synced_at ? 'confirmed' : 'unconfirmed'});
}

export default {
  async fetch(req,env) {
    const path = new URL(req.url).pathname;
    if(path==='/api/intake-status' && req.method==='GET') {
      return reply({intake_enabled:ready(env)});
    }
    if(path==='/api/order-status' && req.method==='GET') {
      try{return await getOrderStatus(req,env);}
      catch{return reply({status:'unavailable'},503);}
    }
    if(path==='/api/start-checkout' && req.method==='POST') {
      try{return await startCheckout(req,env);}
      catch{return reply({error:'Checkout is temporarily unavailable.'},503);}
    }
    if(path==='/api/stripe-webhook' && req.method==='POST') {
      try{return await handleStripeWebhook(req,env);}
      catch{return reply({error:'Webhook processing failed; Stripe should retry.'},503);}
    }
    if(path.startsWith('/api/')) return reply({error:'Not found.'},404);
    return env.ASSETS.fetch(req);
  },
  async scheduled(event,env,ctx) {
    if(!env.INTAKE_DB) return;
    // Abandoned orders are removed 48h after creation; Stripe sessions expire
    // after 24h. Synced rows keep only IDs/status, not intake answers.
    const cutoff = new Date(Date.now()-48*60*60*1000).toISOString();
    ctx.waitUntil(env.INTAKE_DB.prepare(
      "DELETE FROM intake_orders WHERE status='pending' AND submitted_at < ?"
    ).bind(cutoff).run());
  }
};
+(obj.amount_refunded/100).toFixed(2)+' of 
  const raw=await req.text();
  const valid=await verifyStripeSignature(raw,req.headers.get('Stripe-Signature'),
    env.STRIPE_WEBHOOK_SECRET);
  if(!valid) return reply({error:'Invalid webhook signature.'},400);
  let event;
  try { event=JSON.parse(raw); }
  catch { return reply({error:'Malformed webhook.'},400); }
  if(['checkout.session.async_payment_failed','checkout.session.expired'].includes(event.type)) {
    const session=event.data?.object;
    const id=session?.metadata?.order_id;
    if(id && session?.id && session?.client_reference_id===id) {
      // A signed failure/expiry should not leave unpaid personal answers stored.
      const failureStatus=event.type==='checkout.session.expired' ? 'expired' : 'failed';
      await env.INTAKE_DB.prepare(
        "UPDATE intake_orders SET status=?, payload='{}', email='' " +
        "WHERE id=? AND stripe_session_id=? AND synced_at IS NULL"
      ).bind(failureStatus,id,session.id).run();
    }
    return reply({received:true});
  }
  if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) {
    return reply({received:true});
  }
  const session=event.data?.object;
  if(!session || session.object!=='checkout.session' || session.payment_status!=='paid') {
    return reply({received:true});
  }
  const id=session.metadata?.order_id;
  const productCode=session.metadata?.product_code;
  const product=PRODUCTS[productCode];
  // Verify the pre-tax fixed price. A future legally configured tax charge can
  // increase amount_total without invalidating an otherwise paid order.
  const subtotal=session.amount_subtotal ?? session.amount_total;
  if(!id || !product || session.currency!=='usd' ||
     subtotal!==product.cents || session.amount_total<subtotal ||
     session.client_reference_id!==id) {
    return reply({error:'Session details mismatch.'},400);
  }
  const order=await env.INTAKE_DB.prepare('SELECT * FROM intake_orders WHERE id=?').bind(id).first();
  if(!order || order.stripe_session_id!==session.id || order.product_code!==productCode) {
    return reply({error:'Paid session not linked to an intake.'},503);
  }
  if(order.synced_at) return reply({received:true,already_synced:true});
  const eventTime=typeof event.created==='number'?new Date(event.created*1000):new Date();
  const paidAt=eventTime.toISOString();
  const lockUntil=Math.floor(Date.now()/1000)+120;
  const lock=await env.INTAKE_DB.prepare(
    'UPDATE intake_orders SET status=?, paid_at=?, sync_lock_until=? ' +
    'WHERE id=? AND synced_at IS NULL AND (sync_lock_until IS NULL OR sync_lock_until < ?)'
  ).bind('paid',paidAt,lockUntil,id,Math.floor(Date.now()/1000)).run();
  if(!lock.meta || lock.meta.changes!==1) {
    // Concurrent webhook handler is processing this same session. Retry rather
    // than acknowledging before the Google Sheets write actually succeeds.
    return reply({error:'Order sync is processing.'},503);
  }
  try {
    await syncPaidOrderToSheets(env,order,session,paidAt);
    await env.INTAKE_DB.prepare(
      "UPDATE intake_orders SET synced_at=?, status='synced', payload='{}', email='', sync_lock_until=NULL WHERE id=?"
    ).bind(new Date().toISOString(),id).run();
    return reply({received:true,recorded:true});
  } catch(err) {
    await env.INTAKE_DB.prepare('UPDATE intake_orders SET sync_lock_until=NULL WHERE id=?')
      .bind(id).run();
    // Return non-2xx so Stripe retries the webhook. No client PII in logs.
    return reply({error:'Paid order could not be recorded; retry needed.'},503);
  }
}

async function getOrderStatus(req,env) {
  if(!ready(env)) return reply({status:'unavailable'},503);
  const id=new URL(req.url).searchParams.get('session_id') || '';
  if(!/^cs_[A-Za-z0-9_]{16,}$/.test(id)) {
    return reply({status:'invalid'},400);
  }
  const record=await env.INTAKE_DB.prepare(
    'SELECT status, synced_at FROM intake_orders WHERE stripe_session_id=?'
  ).bind(id).first();
  // Never return names, birth information, questions, or payment card details.
  if(!record) return reply({status:'unconfirmed'});
  return reply({status:record.synced_at ? 'confirmed' : 'unconfirmed'});
}

export default {
  async fetch(req,env) {
    const path = new URL(req.url).pathname;
    if(path==='/api/intake-status' && req.method==='GET') {
      return reply({intake_enabled:ready(env)});
    }
    if(path==='/api/order-status' && req.method==='GET') {
      try{return await getOrderStatus(req,env);}
      catch{return reply({status:'unavailable'},503);}
    }
    if(path==='/api/start-checkout' && req.method==='POST') {
      try{return await startCheckout(req,env);}
      catch{return reply({error:'Checkout is temporarily unavailable.'},503);}
    }
    if(path==='/api/stripe-webhook' && req.method==='POST') {
      try{return await handleStripeWebhook(req,env);}
      catch{return reply({error:'Webhook processing failed; Stripe should retry.'},503);}
    }
    if(path.startsWith('/api/')) return reply({error:'Not found.'},404);
    return env.ASSETS.fetch(req);
  },
  async scheduled(event,env,ctx) {
    if(!env.INTAKE_DB) return;
    // Abandoned orders are removed 48h after creation; Stripe sessions expire
    // after 24h. Synced rows keep only IDs/status, not intake answers.
    const cutoff = new Date(Date.now()-48*60*60*1000).toISOString();
    ctx.waitUntil(env.INTAKE_DB.prepare(
      "DELETE FROM intake_orders WHERE status='pending' AND submitted_at < ?"
    ).bind(cutoff).run());
  }
};
+
      (obj.amount/100).toFixed(2)+' (charge '+obj.id+')';
  }
  const row=index+2;
  const notes=(prior ? prior+'\\n' : '')+marker+' '+detail;
  const response=await fetch(
    'https://sheets.googleapis.com/v4/spreadsheets/'+
    encodeURIComponent(env.SHEET_ID)+'/values:batchUpdate',{
      method:'POST',headers:{
        Authorization:'Bearer '+token,
        'Content-Type':'application/json'
      },body:JSON.stringify({valueInputOption:'RAW',data:[
        {range:"'Order Records'!C"+row+":C"+row,values:[[status]]},
        {range:"'Order Records'!AE"+row+":AE"+row,values:[[notes]]}
      ]})
    });
  if(!response.ok) throw new Error('Refund Sheets write failed.');
  return {recorded:true};
}

async function handleStripeWebhook(req,env) {
  // Refund webhooks keep working even when new purchases are paused.
  if(!backendConfigured(env)) return reply({error:'Webhook not configured.'},503);
  const raw=await req.text();
  const valid=await verifyStripeSignature(raw,req.headers.get('Stripe-Signature'),
    env.STRIPE_WEBHOOK_SECRET);
  if(!valid) return reply({error:'Invalid webhook signature.'},400);
  let event;
  try { event=JSON.parse(raw); }
  catch { return reply({error:'Malformed webhook.'},400); }
  if(['checkout.session.async_payment_failed','checkout.session.expired'].includes(event.type)) {
    const session=event.data?.object;
    const id=session?.metadata?.order_id;
    if(id && session?.id && session?.client_reference_id===id) {
      // A signed failure/expiry should not leave unpaid personal answers stored.
      const failureStatus=event.type==='checkout.session.expired' ? 'expired' : 'failed';
      await env.INTAKE_DB.prepare(
        "UPDATE intake_orders SET status=?, payload='{}', email='' " +
        "WHERE id=? AND stripe_session_id=? AND synced_at IS NULL"
      ).bind(failureStatus,id,session.id).run();
    }
    return reply({received:true});
  }
  if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) {
    return reply({received:true});
  }
  const session=event.data?.object;
  if(!session || session.object!=='checkout.session' || session.payment_status!=='paid') {
    return reply({received:true});
  }
  const id=session.metadata?.order_id;
  const productCode=session.metadata?.product_code;
  const product=PRODUCTS[productCode];
  // Verify the pre-tax fixed price. A future legally configured tax charge can
  // increase amount_total without invalidating an otherwise paid order.
  const subtotal=session.amount_subtotal ?? session.amount_total;
  if(!id || !product || session.currency!=='usd' ||
     subtotal!==product.cents || session.amount_total<subtotal ||
     session.client_reference_id!==id) {
    return reply({error:'Session details mismatch.'},400);
  }
  const order=await env.INTAKE_DB.prepare('SELECT * FROM intake_orders WHERE id=?').bind(id).first();
  if(!order || order.stripe_session_id!==session.id || order.product_code!==productCode) {
    return reply({error:'Paid session not linked to an intake.'},503);
  }
  if(order.synced_at) return reply({received:true,already_synced:true});
  const eventTime=typeof event.created==='number'?new Date(event.created*1000):new Date();
  const paidAt=eventTime.toISOString();
  const lockUntil=Math.floor(Date.now()/1000)+120;
  const lock=await env.INTAKE_DB.prepare(
    'UPDATE intake_orders SET status=?, paid_at=?, sync_lock_until=? ' +
    'WHERE id=? AND synced_at IS NULL AND (sync_lock_until IS NULL OR sync_lock_until < ?)'
  ).bind('paid',paidAt,lockUntil,id,Math.floor(Date.now()/1000)).run();
  if(!lock.meta || lock.meta.changes!==1) {
    // Concurrent webhook handler is processing this same session. Retry rather
    // than acknowledging before the Google Sheets write actually succeeds.
    return reply({error:'Order sync is processing.'},503);
  }
  try {
    await syncPaidOrderToSheets(env,order,session,paidAt);
    await env.INTAKE_DB.prepare(
      "UPDATE intake_orders SET synced_at=?, status='synced', payload='{}', email='', sync_lock_until=NULL WHERE id=?"
    ).bind(new Date().toISOString(),id).run();
    return reply({received:true,recorded:true});
  } catch(err) {
    await env.INTAKE_DB.prepare('UPDATE intake_orders SET sync_lock_until=NULL WHERE id=?')
      .bind(id).run();
    // Return non-2xx so Stripe retries the webhook. No client PII in logs.
    return reply({error:'Paid order could not be recorded; retry needed.'},503);
  }
}

async function getOrderStatus(req,env) {
  if(!ready(env)) return reply({status:'unavailable'},503);
  const id=new URL(req.url).searchParams.get('session_id') || '';
  if(!/^cs_[A-Za-z0-9_]{16,}$/.test(id)) {
    return reply({status:'invalid'},400);
  }
  const record=await env.INTAKE_DB.prepare(
    'SELECT status, synced_at FROM intake_orders WHERE stripe_session_id=?'
  ).bind(id).first();
  // Never return names, birth information, questions, or payment card details.
  if(!record) return reply({status:'unconfirmed'});
  return reply({status:record.synced_at ? 'confirmed' : 'unconfirmed'});
}

export default {
  async fetch(req,env) {
    const path = new URL(req.url).pathname;
    if(path==='/api/intake-status' && req.method==='GET') {
      return reply({intake_enabled:ready(env)});
    }
    if(path==='/api/order-status' && req.method==='GET') {
      try{return await getOrderStatus(req,env);}
      catch{return reply({status:'unavailable'},503);}
    }
    if(path==='/api/start-checkout' && req.method==='POST') {
      try{return await startCheckout(req,env);}
      catch{return reply({error:'Checkout is temporarily unavailable.'},503);}
    }
    if(path==='/api/stripe-webhook' && req.method==='POST') {
      try{return await handleStripeWebhook(req,env);}
      catch{return reply({error:'Webhook processing failed; Stripe should retry.'},503);}
    }
    if(path.startsWith('/api/')) return reply({error:'Not found.'},404);
    return env.ASSETS.fetch(req);
  },
  async scheduled(event,env,ctx) {
    if(!env.INTAKE_DB) return;
    // Abandoned orders are removed 48h after creation; Stripe sessions expire
    // after 24h. Synced rows keep only IDs/status, not intake answers.
    const cutoff = new Date(Date.now()-48*60*60*1000).toISOString();
    ctx.waitUntil(env.INTAKE_DB.prepare(
      "DELETE FROM intake_orders WHERE status='pending' AND submitted_at < ?"
    ).bind(cutoff).run());
  }
};
