/* Display only the verified paid-order sync state. Never infer payment from a URL. */
(() => {
  'use strict';
  const target=document.getElementById('order-status');
  const id=new URLSearchParams(window.location.search).get('session_id');
  if(!target || !id || !/^cs_[A-Za-z0-9_]{16,}$/.test(id)) return;
  let attempts=0;
  async function check() {
    attempts++;
    try {
      const response=await fetch('/api/order-status?session_id='+encodeURIComponent(id), {
        headers:{'Accept':'application/json'}, cache:'no-store'
      });
      if(response.ok) {
        const data=await response.json();
        if(data?.status==='confirmed') {
          target.textContent='Payment confirmed and your intake has been securely recorded. Please keep your Stripe receipt for reference.';
          return;
        }
      }
    } catch (_) { /* Network interruptions are not proof of a failed payment. */ }
    target.textContent='Payment verification is still pending. Keep your Stripe receipt. If your order is not acknowledged, contact the Bureau using the published contact channel.';
    if(attempts<10) window.setTimeout(check,3000);
  }
  check();
})();
