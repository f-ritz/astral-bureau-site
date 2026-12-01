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
          target.textContent="Your order is confirmed. We will send your reading to the email address you provided.";
          return;
        }
      }
    } catch (_) { /* Network interruptions are not proof of a failed payment. */ }
    target.textContent="We are still confirming your order. Please keep your receipt and contact contactus@astralbureau.com if you need help.";
    if(attempts<10) window.setTimeout(check,3000);
  }
  check();
})();
