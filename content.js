// content.js — Injected into every tab.
// Source behaviour : detect form fills / submits → POST to localhost:5000
// Target behaviour : poll localhost:5000 every 600 ms → fill / submit when an
//                    order arrives that targets this profile.

(function () {
  if (window.__orderReplicatorLoaded) return;
  window.__orderReplicatorLoaded = true;

  // ----------------------------------------------------------------
  // Field selectors  (first match wins)
  // ICICI Direct specific IDs are listed first, generic fallbacks follow.
  // ----------------------------------------------------------------

  const FIELDS = {
    symbol:       ['#stcode',                                          // ICICI Direct
                   '#txtScrip', '#txtSymbol',
                   'input[placeholder*="Symbol" i]', 'input[name*="symbol" i]', 'input[name*="scrip" i]'],
    quantity:     ['#FML_QTY',                                         // ICICI Direct
                   '#txtQty', '#txtQuantity',
                   'input[placeholder*="Qty" i]', 'input[placeholder*="quantity" i]',
                   'input[name*="qty" i]', 'input[name*="quantity" i]'],
    price:        ['#FML_ORD_LMT_RT',                                  // ICICI Direct
                   '#txtPrice', '#txtLimitPrice',
                   'input[placeholder*="Price" i]', 'input[name*="price" i]'],
    order_type:   ['#ddlOrderType', 'select[name="orderType"]', 'select[id*="orderType" i]'],
    product_type: ['#ddlProduct',   'select[name="productType"]', 'select[id*="product" i]'],
    stop_loss:    ['#FML_ORD_STP_LSS',                                 // ICICI Direct
                   '#txtStopLoss', 'input[placeholder*="Stop" i]', 'input[name*="stopLoss" i]'],
    lot_size:     ['#txtLot', 'input[placeholder*="Lot" i]', 'input[name*="lot" i]'],
  };

  // Radio button groups — snapshot stores the checked radio's id,
  // fill finds and clicks the radio with that id.
  const RADIO_GROUPS = {
    exchange:         'input[name="exchange-radio"]',  // ICICI: rdonse / rdobse
    action:           'input[name="action-radio"]',    // ICICI: rdobuy / rdosell
    order_type_radio: 'input[name="order-type"]',      // ICICI: rdolimit / rdomarket
    product_radio:    'input[name="order-prod"]',      // ICICI: rdocash / droflexi
  };

  const SUBMIT_SELECTORS = [
    '#btnbuysell',                                                      // ICICI Direct
    '#btnBuy', '#btnSell', '#btnSubmit',
    'button[id*="Buy" i]', 'button[id*="Sell" i]', 'button[id*="Submit" i]',
    'input[type="submit"]', 'button[type="submit"]',
    'input.btn-theme',                                                  // ICICI Direct fallback
  ];

  // ----------------------------------------------------------------
  // Runtime state
  // ----------------------------------------------------------------

  let profileId            = null;   // stable ID for this Chrome profile
  let targetProfileIds     = [];     // which other profiles should receive orders
  let isEnabled            = true;   // source sending on/off
  let isReplicating        = false;  // true while this tab is filling a received order
  let lastSnapshot         = {};     // last form values snapshot
  let lastProcessedOrderId = null;   // prevents processing the same order twice
  let currentPath          = location.pathname;
  let pollInterval         = null;
  let submitObserverAttached = false;
  let tickCount            = 0;

  // ----------------------------------------------------------------
  // DOM helpers
  // ----------------------------------------------------------------

  function findEl(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el) return el;
      } catch (_) {}
    }
    return null;
  }

  function snapshotFields() {
    const snap = {};
    // Text inputs + selects
    for (const [field, sels] of Object.entries(FIELDS)) {
      const el = findEl(sels);
      if (el) snap[field] = el.value;
    }
    // Radio groups — store the checked radio's id so target can replay it exactly
    for (const [field, selector] of Object.entries(RADIO_GROUPS)) {
      const checked = document.querySelector(selector + ':checked');
      if (checked) snap[field] = checked.id || checked.value;
    }
    return snap;
  }

  function snapshotsEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // React-compatible setter — bypasses synthetic event deduplication
  function setNativeValue(el, value) {
    const proto = el.tagName === 'SELECT'
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  }

  function fireEvents(el) {
    ['input', 'change', 'keyup', 'blur'].forEach(type =>
      el.dispatchEvent(new Event(type, { bubbles: true }))
    );
  }

  // fillFields is async because radio clicks can trigger ICICI Direct's own
  // JS handlers that reset text fields (e.g. exchange click wipes quantity).
  // We fire radios first, wait 350 ms for any resets to settle, then write
  // the text inputs so their values are the last thing on the form.
  async function fillFields(fields) {
    let filled = 0;

    // ── Step 1: Radio buttons first ──────────────────────────────────
    for (const [field] of Object.entries(RADIO_GROUPS)) {
      if (fields[field] === undefined) continue;
      const radio = document.getElementById(fields[field]);
      if (radio) {
        radio.checked = true;
        radio.dispatchEvent(new MouseEvent('click',  { bubbles: true }));
        radio.dispatchEvent(new Event('change', { bubbles: true }));
        filled++;
      }
    }

    // ── Step 2: Let the page settle after radio changes ───────────────
    await new Promise(resolve => setTimeout(resolve, 350));

    // ── Step 3: Text inputs + selects ────────────────────────────────
    for (const [field, sels] of Object.entries(FIELDS)) {
      if (fields[field] === undefined) continue;
      const el = findEl(sels);
      if (el) {
        setNativeValue(el, fields[field]);
        fireEvents(el);
        filled++;
      }
    }

    return filled;
  }

  function findSubmitButton() {
    for (const sel of SUBMIT_SELECTORS) {
      try {
        const el = document.querySelector(sel);
        if (el) return el;
      } catch (_) {}
    }
    return null;
  }

  // ----------------------------------------------------------------
  // Toast
  // ----------------------------------------------------------------

  function showToast(text, color) {
    const existing = document.getElementById('__or_toast__');
    if (existing) existing.remove();

    const div = document.createElement('div');
    div.id = '__or_toast__';
    div.textContent = text;
    Object.assign(div.style, {
      position:      'fixed',
      top:           '16px',
      right:         '16px',
      zIndex:        '2147483647',
      background:    color,
      color:         '#fff',
      padding:       '10px 16px',
      borderRadius:  '6px',
      fontSize:      '13px',
      fontFamily:    'sans-serif',
      boxShadow:     '0 2px 8px rgba(0,0,0,0.3)',
      maxWidth:      '320px',
      lineHeight:    '1.4',
      pointerEvents: 'none',
    });
    document.body.appendChild(div);
    setTimeout(() => div.remove(), 3000);
  }

  // ----------------------------------------------------------------
  // Server communication
  // ----------------------------------------------------------------

  // All three functions route through background.js instead of fetching
  // localhost directly. Chrome blocks https → loopback fetches from content
  // scripts; background service workers are exempt from this restriction.

  async function pingServer() {
    if (!profileId) return;
    try {
      await chrome.runtime.sendMessage({
        type: 'PING_SERVER',
        data: { profileId, title: document.title, url: location.href },
      });
    } catch (_) {}
  }

  async function postOrder(fields, submit) {
    if (!profileId || targetProfileIds.length === 0) return;
    try {
      await chrome.runtime.sendMessage({
        type: 'POST_ORDER',
        data: {
          id:              Date.now(),
          fields,
          targets:         targetProfileIds,
          sourceProfileId: profileId,
          submit,
        },
      });
    } catch (_) {}
  }

  async function checkForOrders() {
    if (!profileId) return;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'GET_ORDER' });
      if (!resp || !resp.ok) return;
      const order = resp.data;

      if (!order.id)                          return; // no order yet
      if (order.id === lastProcessedOrderId)  return; // already handled
      if (order.sourceProfileId === profileId) return; // our own order
      if (!order.targets?.includes(profileId)) return; // not our target

      lastProcessedOrderId = order.id;
      isReplicating = true;

      const filled = await fillFields(order.fields);
      lastSnapshot = snapshotFields();

      if (order.submit) {
        setTimeout(() => {
          const btn = findSubmitButton();
          if (btn) {
            btn.click();
            showToast('Replicator: Order submitted', '#16a34a');
          } else {
            showToast('Replicator: Submit button not found', '#dc2626');
          }
          setTimeout(() => { isReplicating = false; }, 800);
        }, 600); // 600ms gives ICICI Direct's JS time to process all field values
      } else {
        showToast(`Replicator: Form filled (${filled} field${filled !== 1 ? 's' : ''})`, '#2563eb');
        setTimeout(() => { isReplicating = false; }, 800);
      }
    } catch (_) {}
  }

  // ----------------------------------------------------------------
  // Submit button instrumentation
  // ----------------------------------------------------------------

  function instrumentSubmitButtons() {
    if (submitObserverAttached) return;
    submitObserverAttached = true;
    document.addEventListener('click', (e) => {
      if (isReplicating) return;
      const target = e.target.closest(SUBMIT_SELECTORS.join(','));
      if (target) target.setAttribute('data-clicked', '1');
    }, true);
  }

  // ----------------------------------------------------------------
  // Main tick  (600 ms)
  //   • Every 8 ticks (~5 s): refresh profile settings from background
  //   • Source: detect form changes and submit clicks → POST to server
  //   • Target: poll server for incoming orders → fill / submit
  // ----------------------------------------------------------------

  async function tick() {
    // Refresh settings periodically (background storage read is fast)
    if (tickCount % 8 === 0) {
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'GET_PROFILE' });
        if (resp) {
          profileId        = resp.profileId;
          targetProfileIds = resp.targets  || [];
          isEnabled        = resp.enabled  !== false;
        }
      } catch (_) {}
    }
    tickCount++;

    if (!isReplicating) {
      // -- Source: detect form field changes --
      if (isEnabled) {
        const snap = snapshotFields();
        if (Object.keys(snap).length > 0 && !snapshotsEqual(snap, lastSnapshot)) {
          lastSnapshot = snap;
          await postOrder(snap, false);
        }
      }

      // -- Source: detect submit button click --
      if (isEnabled) {
        for (const sel of SUBMIT_SELECTORS) {
          try {
            const btn = document.querySelector(sel);
            if (btn && btn.getAttribute('data-clicked') === '1') {
              btn.removeAttribute('data-clicked');
              const fields = snapshotFields();
              lastSnapshot = fields;
              await postOrder(fields, true);
              break;
            }
          } catch (_) {}
        }
      }

      // -- Target: check server for orders --
      await checkForOrders();
    }
  }

  // ----------------------------------------------------------------
  // SPA navigation — re-init when the URL path changes
  // ----------------------------------------------------------------

  const navObserver = new MutationObserver(() => {
    if (location.pathname !== currentPath) {
      currentPath = location.pathname;
      lastSnapshot = {};
      submitObserverAttached = false;
      instrumentSubmitButtons();
      pingServer(); // update server with new page title / URL
    }
  });

  navObserver.observe(document.body, { childList: true, subtree: true });

  // ----------------------------------------------------------------
  // Boot
  // ----------------------------------------------------------------

  async function boot() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'GET_PROFILE' });
      if (resp) {
        profileId        = resp.profileId;
        targetProfileIds = resp.targets  || [];
        isEnabled        = resp.enabled  !== false;
      }
    } catch (_) {}

    instrumentSubmitButtons();

    // Register with server immediately, then keep alive every 10 s
    await pingServer();
    setInterval(pingServer, 10_000);

    // Start main poll loop
    if (pollInterval) clearInterval(pollInterval);
    pollInterval = setInterval(tick, 600);
  }

  boot();

})();
