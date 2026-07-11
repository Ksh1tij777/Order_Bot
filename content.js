// content.js — Injected into every tab.
// Source behaviour : detect form fills / submits → POST to localhost:5000
// Target behaviour : poll localhost:5000 every 600 ms → fill / submit when an
//                    order arrives that targets this profile.

(function () {
  if (window.__orderReplicatorLoaded) return;
  window.__orderReplicatorLoaded = true;

  // ----------------------------------------------------------------
  // Generic form capture
  //
  // Instead of a hard-coded list of fields, we snapshot EVERY visible,
  // editable control on the page (input / select / textarea) keyed by a
  // stable selector (#id, else [name=...]). Both profiles load the same
  // ICICI page, so the same ids/names exist on the target — whatever form
  // is currently showing (Delivery, GTT, Cover Order, …) is captured
  // automatically, including fields like trigger price that no hard-coded
  // map would know about. This also survives ICICI renaming/adding fields.
  // ----------------------------------------------------------------

  // Words that identify an order-submit button (vs. a tab switch / nav).
  // Used both to classify the click on the source and to find the button
  // on the target when an exact selector match fails.
  const ACTION_RE = /(buy|sell|submit|place|create|confirm|proceed|continue|\border\b|gtt)/i;

  // High-confidence submit buttons (ICICI Direct first). Used as a fast path
  // when classifying a click and as the final fallback when replaying one.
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
  let clickListenerAttached = false; // document click listener added once
  let tickCount            = 0;

  // ----------------------------------------------------------------
  // DOM helpers
  // ----------------------------------------------------------------

  // Is the control something we should copy? Visible, enabled, editable.
  // Skips hidden inputs (CSRF / __VIEWSTATE / session tokens), disabled and
  // read-only fields (computed values like margin / LTP), and off-screen
  // controls belonging to a non-active tab.
  function isCapturable(el) {
    const type = (el.type || el.tagName).toLowerCase();
    if (['hidden', 'password', 'submit', 'button', 'reset', 'file', 'image'].includes(type)) return false;
    if (el.disabled || el.readOnly) return false;
    return isVisible(el);
  }

  function isVisible(el) {
    if (!el) return false;
    const rects = el.getClientRects();
    if (!rects || rects.length === 0) return false;
    // offsetParent is null for display:none ancestors (e.g. an inactive tab)
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
    return true;
  }

  // Escape a value for use inside an [attr="..."] selector.
  function cssAttr(v) {
    return String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  // Build a stable selector that resolves to the same element on the target.
  // Prefer #id; fall back to [name]. Radios/checkboxes add [value] so each
  // member of a group is addressable. Returns null if neither id nor name.
  function buildSelector(el) {
    if (el.id) return '#' + CSS.escape(el.id);
    const name = el.getAttribute('name');
    if (!name) return null;
    const tag = el.tagName.toLowerCase();
    const type = (el.type || '').toLowerCase();
    if (type === 'radio' || type === 'checkbox') {
      const val = el.getAttribute('value');
      if (val != null) return `${tag}[name="${cssAttr(name)}"][value="${cssAttr(val)}"]`;
    }
    return `${tag}[name="${cssAttr(name)}"]`;
  }

  // Snapshot every capturable control as an ordered list of {sel, type, ...}.
  // type 'value'  → text/number/select/textarea, stores `value`
  // type 'radio'  → stores `checked`
  // type 'checkbox' → stores `checked`
  function snapshotControls() {
    const controls = [];
    const seen = new Set();
    for (const el of document.querySelectorAll('input, select, textarea')) {
      if (!isCapturable(el)) continue;
      const sel = buildSelector(el);
      if (!sel || seen.has(sel)) continue;
      seen.add(sel);
      const type = (el.type || el.tagName).toLowerCase();
      if (type === 'radio' || type === 'checkbox') {
        controls.push({ sel, type, checked: el.checked });
      } else {
        controls.push({ sel, type: 'value', value: el.value });
      }
    }
    return controls;
  }

  function snapshotFields() {
    return { controls: snapshotControls() };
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

  // fillControls is async because radio/checkbox clicks can trigger ICICI
  // Direct's own JS handlers that reset text fields (e.g. exchange click
  // wipes quantity). We toggle radios/checkboxes first, wait 350 ms for any
  // resets to settle, then write the value fields so they're the last thing
  // written to the form.
  async function fillControls(controls) {
    if (!Array.isArray(controls)) return 0;
    let filled = 0;

    // ── Step 1: Radios + checkboxes first ────────────────────────────
    for (const c of controls) {
      if (c.type !== 'radio' && c.type !== 'checkbox') continue;
      const el = document.querySelector(c.sel);
      if (!el) continue;
      if (c.type === 'radio') {
        if (!c.checked) continue;              // only the selected radio matters
        el.checked = true;
        el.dispatchEvent(new MouseEvent('click',  { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        filled++;
      } else {                                  // checkbox: match exact state
        if (el.checked !== c.checked) {
          el.checked = c.checked;
          el.dispatchEvent(new MouseEvent('click',  { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
        filled++;
      }
    }

    // ── Step 2: Let the page settle after toggle changes ─────────────
    await new Promise(resolve => setTimeout(resolve, 350));

    // ── Step 3: Value fields (text / number / select / textarea) ─────
    for (const c of controls) {
      if (c.type !== 'value') continue;
      const el = document.querySelector(c.sel);
      if (!el) continue;
      setNativeValue(el, c.value);
      fireEvents(el);
      filled++;
    }

    return filled;
  }

  // Find the button to replay on the target. Prefer the exact button the
  // source user clicked (by selector, then by visible text); fall back to the
  // known submit selectors. This is what makes "Create GTT" work instead of
  // only ever looking for a "Buy" button.
  function findSubmitButton(fields) {
    // 1. Exact selector captured from the source click
    if (fields && fields.submitSel) {
      try {
        const el = document.querySelector(fields.submitSel);
        if (el && isVisible(el)) return el;
      } catch (_) {}
    }
    // 2. Match by the source button's visible text
    if (fields && fields.submitText) {
      const want = fields.submitText.trim().toLowerCase();
      if (want) {
        const btns = document.querySelectorAll(
          'button, input[type=submit], input[type=button], a.btn, input.btn-theme'
        );
        for (const b of btns) {
          if (!isVisible(b)) continue;
          const t = (b.innerText || b.value || '').trim().toLowerCase();
          if (t && (t === want || t.includes(want) || want.includes(t))) return b;
        }
      }
    }
    // 3. Fallback: known submit selectors
    for (const sel of SUBMIT_SELECTORS) {
      try {
        const el = document.querySelector(sel);
        if (el && isVisible(el)) return el;
      } catch (_) {}
    }
    return null;
  }

  // Does THIS frame contain the order form? We treat a frame as an "order
  // frame" if it holds one of the known submit buttons. With all_frames on,
  // this stops empty/menu frames (and the top page full of hidden fields)
  // from posting their junk snapshots over the real order.
  function frameHasSubmitButton() {
    for (const sel of SUBMIT_SELECTORS) {
      try { if (document.querySelector(sel)) return true; } catch (_) {}
    }
    return false;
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
      // Safety: ignore stale orders. order.id is the ms timestamp of when it
      // was placed. If a target tab reloads, lastProcessedOrderId resets to
      // null and it could otherwise REPLAY an old order still sitting on the
      // server — a duplicate trade. A >15s-old order is never acted on.
      if (Date.now() - order.id > 15_000)     return; // stale — do not re-fire

      // This script runs in EVERY frame (all_frames). Only the frame that
      // actually holds this order's form should act on it — otherwise the
      // empty frames would mark the order handled and pop noise toasts.
      const controls = order.fields?.controls || [];
      const canFill   = controls.some(c => { try { return !!document.querySelector(c.sel); } catch (_) { return false; } });
      const canSubmit = !!order.submit && !!findSubmitButton(order.fields);
      if (!canFill && !canSubmit) return; // wrong frame — leave it for the right one

      lastProcessedOrderId = order.id;
      isReplicating = true;

      const filled = await fillControls(controls);
      lastSnapshot = snapshotFields();

      if (order.submit) {
        setTimeout(() => {
          const btn = findSubmitButton(order.fields);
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

  // A single document-level click listener (attached once, survives SPA nav).
  // When the user clicks a button that looks like an order submit — either a
  // known submit selector or any button whose text matches ACTION_RE — we
  // record its selector + text so the next tick POSTs the order with submit.
  // Tab switches (role=tab / .tab / nav tabs) are explicitly ignored.
  function instrumentSubmitButtons() {
    if (clickListenerAttached) return;
    clickListenerAttached = true;
    document.addEventListener('click', (e) => {
      if (isReplicating) return;
      const btn = e.target.closest(
        'button, input[type=submit], input[type=button], [role=button], a.btn, input.btn-theme'
      );
      if (!btn) return;
      if (btn.closest('[role=tab], [role=tablist], .tab, .tabs, .nav-tabs, ul.nav')) return;

      const text = (btn.innerText || btn.value || btn.id || '').trim();
      const known = SUBMIT_SELECTORS.some(s => { try { return btn.matches(s); } catch (_) { return false; } });
      if (!known && !ACTION_RE.test(text)) return;

      // Send the order the INSTANT Buy is clicked — not on the next 600ms tick.
      // Clicking Buy usually makes the broker page submit/navigate, which
      // destroys this content script before the tick would fire, so the order
      // was being lost. Firing sendMessage here (inside the click event) hands
      // the order to background.js — a separate context that survives the
      // navigation — so the submit reliably reaches the server.
      const fields = snapshotFields();
      fields.submitSel  = buildSelector(btn);
      fields.submitText = text;
      lastSnapshot = fields;
      postOrder(fields, true);
      // Source-side confirmation so you can SEE the Buy click was detected and
      // sent, and how many fields went with it. If you don't see this toast
      // when you click Buy, the button wasn't recognised as a submit.
      const nTargets = targetProfileIds.length;
      // TEMP DIAGNOSTIC: break down WHY the field count is what it is.
      //   in  = total input/select/textarea elements found in this document
      //   cap = how many pass the "capturable" filter (visible, enabled, editable)
      //   sel = how many of those have a usable #id or [name] selector
      //   ifr = number of iframes on the page (fields inside these are invisible to us)
      const allEls = document.querySelectorAll('input, select, textarea');
      let capCount = 0, selCount = 0;
      for (const el of allEls) {
        if (isCapturable(el)) { capCount++; if (buildSelector(el)) selCount++; }
      }
      const ifr = document.querySelectorAll('iframe').length;
      showToast(
        `Buy sent → ${nTargets} tgt (${fields.controls.length}f) | in:${allEls.length} cap:${capCount} sel:${selCount} ifr:${ifr}`,
        nTargets ? '#7c3aed' : '#dc2626'
      );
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
      // Only the frame that actually holds the order form posts updates, so
      // empty frames don't overwrite the real order with 1-field junk.
      if (isEnabled && frameHasSubmitButton()) {
        const snap = snapshotFields();
        if (snap.controls.length > 0 && !snapshotsEqual(snap, lastSnapshot)) {
          lastSnapshot = snap;
          await postOrder(snap, false);
        }
      }

      // (Submit clicks are now sent immediately from the click handler above,
      //  so there's nothing to do here for submits.)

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
      // click listener is document-level and persists across SPA nav — no re-attach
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

    // BOOT MARKER (temporary, for diagnosis): proves THIS version of the script
    // is the one running. Only in the top page — otherwise it fires once per
    // iframe (5+ times) on ICICI.
    if (window.top === window) {
      showToast('Replicator v1.2 active', '#0891b2');
    }

    // Register with server immediately, then keep alive every 10 s
    await pingServer();
    setInterval(pingServer, 10_000);

    // Start main poll loop
    if (pollInterval) clearInterval(pollInterval);
    pollInterval = setInterval(tick, 600);
  }

  boot();

})();
