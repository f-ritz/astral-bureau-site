/* The Astral Bureau — product-aware intake.
 * No client data leaves the browser unless the backend explicitly reports
 * intake_enabled=true, and the customer initiates checkout.
 * Google Sheets writes happen ONLY in the verified Stripe webhook handler.
 */
(() => {
  "use strict";

  const offerings = {
    "five-card": {
      code: "CARDS-22",
      name: "Five-Card Reading",
      description: "Five traditional playing cards, interpreted around one focused question.",
      kind: "Cartomancy",
      price: "$22 USD",
      format: "Five-card interpretation",
      delivery: "Within 1 week of complete intake and payment",
      lede: "Bring one focused question. No birth information is needed for this reading.",
      cardHelp: "Ask one focused question. This service covers one question with five cards.",
      fulfillment: "Written Five-Card Readings are emailed within 1 week (7 calendar days) after complete intake and verified payment.",
      label: "FIVE-CARD READING / 01",
      formCode: "FORM 001 / FIVE-CARD READING"
    },
    outlook: {
      code: "OUTLOOK-28",
      name: "Five-Year Outlook",
      description: "A five-year numerology outlook with basic Chinese astrology context, prepared as a written report.",
      kind: "Written reading",
      price: "$28 USD",
      format: "1–3-page PDF",
      delivery: "Within 1 week of complete intake and payment",
      lede: "Start with your birth date and any themes you want your five-year reading to emphasize.",
      fulfillment: "For the $28 written outlook, delivery is due within 1 week (7 calendar days) of complete intake and confirmed payment.",
      label: "FIVE-YEAR OUTLOOK / 02",
      formCode: "FORM 002 / FIVE-YEAR OUTLOOK"
    },
    written: {
      code: "CARTOMANCY-35",
      name: "Written Consultation",
      description: "Personalized written cartomancy exploring up to three questions.",
      kind: "Written cartomancy",
      price: "$35 USD",
      format: "Written interpretation",
      delivery: "Within 1 week of complete intake and payment",
      lede: "Tell us up to three questions you want explored through the cards.",
      cardHelp: "One question is required. You may add up to two more questions.",
      fulfillment: "The $35 Written Consultation is delivered within 1 week (7 calendar days) after complete intake and verified payment.",
      label: "WRITTEN CONSULTATION / 03",
      formCode: "FORM 003 / WRITTEN CARTOMANCY"
    },
    live: {
      code: "LIVE-53",
      name: "Live Consultation",
      description: "A 30-minute conversation around the cards and your chosen question or topic; video preferred.",
      kind: "Live cartomancy",
      price: "$53 USD",
      format: "30-minute consultation",
      delivery: "Time coordinated after payment",
      lede: "Share the topic you want to discuss and your time zone so we can arrange your session.",
      cardHelp: "Tell us the main topic or question you'd like to explore during the live conversation.",
      fulfillment: "We will coordinate the live session after payment; availability details will be confirmed before booking opens.",
      label: "LIVE CONSULTATION / 04",
      formCode: "FORM 004 / LIVE CONSULTATION"
    }
  };

  const params = new URLSearchParams(window.location.search);
  const key = Object.prototype.hasOwnProperty.call(offerings, params.get("service"))
    ? params.get("service")
    : "outlook";
  const service = offerings[key];
  const el = id => document.getElementById(id);
  const setText = (id, value) => { const node = el(id); if (node) node.textContent = value; };

  setText("intake-lede", service.lede);
  setText("intake-form-code", service.formCode);
  setText("service-sheet-code", service.label);
  setText("intake-order-heading", service.name);
  setText("intake-order-description", service.description);
  setText("service-kind", service.kind);
  setText("service-price", service.price);
  setText("service-format", service.format);
  setText("service-delivery", service.delivery);
  setText("fulfillment-step", service.fulfillment);
  setText("card-question-help", service.cardHelp || "");
  el("product-code").value = service.code;
  document.title = service.name + " Intake | The Astral Bureau";

  const isOutlook = key === "outlook";
  const isCard = !isOutlook;
  const isWritten = key === "written";
  const isLive = key === "live";

  const groups = {
    "contact-fields": true,
    "outlook-fields": isOutlook,
    "outlook-context-fields": isOutlook,
    "card-fields": isCard,
    "live-fields": isLive,
    "agreement-fields": true
  };

  for (const [id, show] of Object.entries(groups)) {
    const group = el(id);
    if (!group) continue;
    group.hidden = !show;
    group.disabled = true; // fail closed; unlocked only on verified config
  }
  el("additional-questions").hidden = !isWritten;
  el("birth-date").required = isOutlook;
  el("question-one").required = isCard;
  el("client-timezone").required = isLive;

  const maxAdultBirthday = new Date();
  maxAdultBirthday.setFullYear(maxAdultBirthday.getFullYear() - 18);
  el("birth-date").max = [maxAdultBirthday.getFullYear(), String(maxAdultBirthday.getMonth()+1).padStart(2,"0"), String(maxAdultBirthday.getDate()).padStart(2,"0")].join("-");

  const form = el("reading-intake");
  const submit = el("checkout-button");
  const help = el("checkout-help");
  const notice = el("preview-notice");
  let enabled = false;

  // Live consultations require separate scheduling/fulfillment setup.
  // A direct URL to ?service=live must never unlock payment controls.
  const liveComingSoon = key === "live";
  if (liveComingSoon) {
    setText("intake-notice-title", "COMING SOON — live consultations");
    setText("intake-notice-details", "Live sessions are not bookable or payable yet. Please choose one of the available written readings.");
    setText("service-delivery", "Booking not yet available");
    setText("fulfillment-step", "Live consultations will open after scheduling and video arrangements are configured.");
    setText("checkout-help", "Live consultations are coming soon. This form does not accept bookings or payments.");
    submit.textContent = "Coming soon — bookings closed";
  }

  async function checkStatus() {
    try {
      const response = await fetch("/api/intake-status", {method:"GET", headers:{"Accept":"application/json"}, cache:"no-store"});
      if (!response.ok) throw new Error("Unavailable");
      const config = await response.json();
      if (!liveComingSoon && config && config.intake_enabled === true) {
        enabled = true;
        for (const [id, show] of Object.entries(groups)) {
          el(id).disabled = !show;
        }
        submit.disabled = false;
        submit.removeAttribute("aria-disabled");
        submit.firstChild.textContent = "Continue to secure checkout ";
        setText("intake-notice-title", "Secure intake and checkout");
        setText("intake-notice-details", "We securely hold the intake while you complete payment. Google Sheets is updated only after Stripe verifies a successful charge.");
        help.textContent = "Next: Stripe Checkout. If you don't complete payment, nothing is added to the order register.";
        notice.classList.add("intake-notice-active");
      } else if (!liveComingSoon) {
        setText("intake-notice-title", "Checkout temporarily unavailable");
        setText("intake-notice-details", "The secure payment connection is unavailable. Your answers have not been submitted. Please try again later.");
        help.textContent = "Checkout is temporarily unavailable; no payment has been taken.";
      }
    } catch (_) {
      if (!liveComingSoon) {
        setText("intake-notice-title", "Checkout temporarily unavailable");
        setText("intake-notice-details", "We cannot reach the payment service. Your answers have not been submitted.");
        help.textContent = "Checkout is temporarily unavailable; no payment has been taken.";
      }
    }
  }

  function val(id) { return el(id).value.trim(); }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!enabled || submit.disabled) return;
    if (!form.reportValidity()) return;
    const birthDate = val("birth-date");
    if (isOutlook && birthDate && birthDate > el("birth-date").max) {
      help.textContent = "Readings are currently limited to adults aged 18 and older.";
      el("birth-date").focus();
      return;
    }

    const payload = {
      product_code: service.code,
      name: val("client-name"),
      email: val("client-email"),
      birth_date: isOutlook ? birthDate : "",
      birth_time: isOutlook ? val("birth-time") : "",
      birth_time_certainty: isOutlook ? val("birth-time-certainty") : "Unknown",
      birth_city: isOutlook ? val("birth-city") : "",
      birth_country: isOutlook ? val("birth-country") : "",
      focus: isOutlook ? [...form.querySelectorAll('input[name="focus"]:checked')].map(x=>x.value) : [],
      context: isOutlook ? val("outlook-context") : "",
      question_one: isCard ? val("question-one") : "",
      question_two: isWritten ? val("question-two") : "",
      question_three: isWritten ? val("question-three") : "",
      time_zone: isLive ? val("client-timezone") : "",
      availability: isLive ? val("session-availability") : "",
      acknowledgment: el("acknowledgment").checked,
      adult_confirmed: el("adult-confirmation").checked
    };

    if (!payload.acknowledgment || !payload.adult_confirmed) {
      help.textContent = "Please confirm the service terms and that you are at least 18.";
      return;
    }
    submit.disabled = true;
    help.textContent = "Opening secure checkout…";
    try {
      const response = await fetch("/api/start-checkout", {
        method:"POST",
        credentials:"same-origin",
        headers:{"Content-Type":"application/json","Accept":"application/json"},
        body:JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok || !data || !data.url || !/^https:\/\/checkout\.stripe\.com\//.test(data.url)) {
        throw new Error((data && data.error) || "Checkout is not available right now.");
      }
      window.location.assign(data.url);
    } catch(err) {
      help.textContent = err.message || "We couldn't start checkout. Please try again.";
      submit.disabled = false;
    }
  });

  checkStatus();
})();
