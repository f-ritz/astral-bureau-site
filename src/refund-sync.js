/**
 * Reconcile signed Stripe refund events against the private Sheets order register.
 * Called only after webhook signature verification by intake-worker.js.
 * PaymentIntent ID (column AC) is the stable key; no private questions leave Sheets.
 */
export async function syncStripeRefund(env, event, {googleAccessToken,googleGetValues,PRODUCTS}) {
  const obj=event.data?.object;
  if(!obj || !/^evt_[A-Za-z0-9]+$/.test(event.id || '')) {
    throw new Error('Malformed refund event.');
  }
  const chargeRefund=event.type==='charge.refunded';
  if(chargeRefund && (obj.object!=='charge' ||
    !Number.isInteger(obj.amount) || !Number.isInteger(obj.amount_refunded))) {
    throw new Error('Malformed charge.refunded event.');
  }
  if(!chargeRefund && (event.type!=='refund.failed' || obj.object!=='refund')) {
    throw new Error('Unexpected refund event.');
  }
  const paymentIntent=obj.payment_intent;
  if(typeof paymentIntent!=='string' || !/^pi_[A-Za-z0-9_]+$/.test(paymentIntent)) {
    return {ignored:true};
  }
  const token=await googleAccessToken(env);
  const rows=await googleGetValues(env,token,"'Order Records'!A2:AE101");
  const i=rows.findIndex(row=>row?.[28]===paymentIntent);
  if(i<0) return {ignored:true};
  const order=rows[i];
  const product=PRODUCTS[order[4]];
  if(!product) return {ignored:true};
  const marker='Stripe event '+event.id+':';
  const prior=String(order[30] || ''); // AE: Internal notes
  if(prior.includes(marker)) return {already_recorded:true};

  let status,detail;
  if(event.type==='refund.failed') {
    status='Refund failed';
    detail='Refund failed — review in Stripe (refund '+obj.id+')';
  } else {
    if(obj.currency!=='usd' || obj.amount!==product.cents ||
      obj.amount_refunded<=0 || obj.amount_refunded>obj.amount) {
      throw new Error('Refund does not match the original paid product.');
    }
    status=obj.amount_refunded===obj.amount ? 'Refunded' : 'Partially refunded';
    detail=status+' $'+(obj.amount_refunded/100).toFixed(2)+' of $'+
      (obj.amount/100).toFixed(2)+' (charge '+obj.id+')';
  }

  const rowNumber=i+2;
  const newNotes=[prior,marker+' '+detail].filter(Boolean).join('\n');
  const updates=[
    {range:"'Order Records'!C"+rowNumber+":C"+rowNumber,values:[[status]]},
    {range:"'Order Records'!AE"+rowNumber+":AE"+rowNumber,values:[[newNotes]]}
  ];
  // Close refunded undelivered readings in the work queue, but preserve
  // the fact that an already delivered reading was actually delivered.
  if(status==='Refunded' && !['Delivered','Cancelled','Refunded'].includes(order[15])) {
    updates.push({range:"'Order Records'!P"+rowNumber+":P"+rowNumber,values:[['Refunded']]});
  }
  const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+
    encodeURIComponent(env.SHEET_ID)+'/values:batchUpdate',{
      method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({valueInputOption:'RAW',data:updates})
    });
  if(!response.ok) throw new Error('Stripe refund could not be written to Sheets.');
  return {recorded:true};
}
