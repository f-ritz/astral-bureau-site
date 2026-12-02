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
      name: "Multi-Question Card Reading",
      description: "A personalized card reading for up to three questions.",
      kind: "Written cartomancy",
      price: "$35 USD",
      format: "Written interpretation",
      delivery: "Within 1 week of complete intake and payment",
      lede: "Tell us up to three questions you want explored through the cards.",
      cardHelp: "One question is required. You may add up to two more questions.",
      fulfillment: "The $35 Multi-Question Card Reading is delivered within 1 week (7 calendar days) after complete intake and verified payment.",
      label: "MULTI-QUESTION CARD READING / 03",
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
      fulfillment: "Live consultations are coming soon.",
      label: "LIVE CONSULTATION / 04",
      formCode: "FORM 004 / LIVE CONSULTATION"
    }
  };

  // Product details and fixed prices are staged for future intake pages.
  // No premium intake is offered until a corresponding server-side launch.
  const premium = [
    ["single-system-report", "REPORT-125", "Single-System Report", "$125 USD", "One chosen system: Western astrology, Chinese astrology, or numerology.", "Written report"],
    ["single-system-synastry", "SYNASTRY-188", "Single-System Synastry Report", "$188 USD", "Compatibility analysis using one chosen system: Western astrology, Chinese astrology, or numerology.", "Relationship report"],
    ["comprehensive-report", "REPORT-280", "Comprehensive Written Report", "$280 USD", "A full personal analysis combining Western astrology, Chinese astrology, and numerology, with up to three questions.", "Three-system report"],
    ["comprehensive-synastry", "SYNASTRY-440", "Comprehensive Synastry Report", "$440 USD", "Comprehensive compatibility analysis combining Western astrology, Chinese astrology, and numerology.", "Three-system relationship report"],
    ["report-consultation", "REPORT-CALL-791", "Comprehensive Report + Consultation", "$791 USD", "A full three-system written report and a 30-minute private consultation.", "Written report + 30-minute call"],
    ["electional-one-year", "ELECTIONAL-1340", "One-Year Electional Astrology", "$1,340 USD", "Individualized electional planning within a one-year horizon.", "Electional report"],
    ["electional-extended", "ELECTIONAL-2240", "Extended Electional Astrology", "$2,240 USD", "Long-range electional planning across five or ten years.", "Electional report"]
  ];
  for (const [slug, code, name, price, description, format] of premium) {
    offerings[slug] = {
      code, name, price, description, format, comingSoon: true,
      kind: "Detailed written analysis",
      delivery: code.startsWith("ELECTIONAL-") ? "Estimated 3 weeks after complete intake and payment (ordering not yet open)" : "Estimated 2 weeks after complete intake and payment (ordering not yet open)",
      lede: "This service is coming soon. Ordering is not yet open.",
      fulfillment: code.startsWith("ELECTIONAL-") ? "Estimated delivery: 3 weeks after complete intake and payment. Orders are not yet open." : "Estimated written-report delivery: 2 weeks after complete intake and payment. Orders are not yet open.",
      label: name.toUpperCase(), formCode: "UPCOMING / " + name.toUpperCase()
    };
  }
  offerings.live.comingSoon = true;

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
  const isCard = key === "five-card" || key === "written" || key === "live";
  const isWritten = key === "written";
  const isLive = key === "live";
  const comingSoon = service.comingSoon === true;

  const groups = {
    "contact-fields": !comingSoon,
    "outlook-fields": isOutlook && !comingSoon,
    "outlook-context-fields": isOutlook && !comingSoon,
    "card-fields": isCard && !comingSoon,
    "live-fields": isLive && !comingSoon,
    "agreement-fields": !comingSoon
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

  // Coming Soon stays blocked regardless of the site's general checkout status.
  if (comingSoon) {
    setText("intake-notice-title", "COMING SOON");
    setText("intake-notice-details", "This service is not available to order yet.");
    setText("service-delivery", key === "live" ? "Booking not yet available" : service.delivery);
    setText("checkout-help", "Orders and payments are not being accepted for this service.");
    submit.textContent = "Coming soon — ordering closed";
  }

  async function checkStatus() {
    try {
      const response = await fetch("/api/intake-status", {method:"GET", headers:{"Accept":"application/json"}, cache:"no-store"});
      if (!response.ok) throw new Error("Unavailable");
      const config = await response.json();
      if (!comingSoon && config && config.intake_enabled === true) {
        enabled = true;
        for (const [id, show] of Object.entries(groups)) {
          el(id).disabled = !show;
        }
        submit.disabled = false;
        submit.removeAttribute("aria-disabled");
        submit.firstChild.textContent = "Continue to secure checkout ";
        setText("intake-notice-title", "Your reading request");
        setText("intake-notice-details", "Complete your details to continue to secure payment.");
        help.textContent = "Next: Secure payment through Stripe.";
        notice.classList.add("intake-notice-active");
      } else if (!comingSoon) {
        setText("intake-notice-title", "Ordering is temporarily unavailable");
        setText("intake-notice-details", "We're unable to accept orders right now. Please try again later.");
        help.textContent = "No payment has been taken. Please try again later.";
      }
    } catch (_) {
      if (!comingSoon) {
        setText("intake-notice-title", "Ordering is temporarily unavailable");
        setText("intake-notice-details", "We're unable to accept orders right now. Please try again later.");
        help.textContent = "No payment has been taken. Please try again later.";
      }
    }
  }

  function val(id) { return el(id).value.trim(); }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (comingSoon || !enabled || submit.disabled) return;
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
