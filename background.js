// background.js — Service worker: manages profile identity and settings.
// Cross-profile order routing now happens via localhost:5000 (server.py).

const KEY_PROFILE_ID = 'replicator_profile_id';
const KEY_TARGETS    = 'replicator_target_profiles'; // array of profileId strings
const KEY_ENABLED    = 'replicator_enabled';

// ------------------------------------------------------------------
// Profile ID — generated once, stable for the lifetime of this Chrome profile
// ------------------------------------------------------------------

async function getOrCreateProfileId() {
  const { [KEY_PROFILE_ID]: stored } = await chrome.storage.local.get(KEY_PROFILE_ID);
  if (stored) return stored;
  const id = 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  await chrome.storage.local.set({ [KEY_PROFILE_ID]: id });
  return id;
}

async function getTargetProfiles() {
  const { [KEY_TARGETS]: targets } = await chrome.storage.local.get(KEY_TARGETS);
  return targets || [];
}

async function isEnabled() {
  const { [KEY_ENABLED]: enabled } = await chrome.storage.local.get(KEY_ENABLED);
  return enabled !== false; // default: on
}

// ------------------------------------------------------------------
// Message router — used by content.js and popup.js
// ------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  switch (message.type) {

    // Returns profileId + targets + enabled in one round-trip (used by content.js boot)
    case 'GET_PROFILE':
      Promise.all([getOrCreateProfileId(), getTargetProfiles(), isEnabled()])
        .then(([profileId, targets, enabled]) => sendResponse({ profileId, targets, enabled }));
      return true;

    // Lightweight ID-only fetch (used by popup.js)
    case 'GET_PROFILE_ID':
      getOrCreateProfileId().then(profileId => sendResponse({ profileId }));
      return true;

    case 'GET_TARGETS':
      getTargetProfiles().then(targets => sendResponse({ tabIds: targets }));
      return true;

    case 'SET_TARGETS':
      chrome.storage.local.set({ [KEY_TARGETS]: message.tabIds || [] });
      sendResponse({ ok: true });
      break;

    case 'GET_ENABLED':
      isEnabled().then(enabled => sendResponse({ enabled }));
      return true;

    case 'SET_ENABLED':
      chrome.storage.local.set({ [KEY_ENABLED]: message.enabled });
      sendResponse({ ok: true });
      break;

    // ------------------------------------------------------------------
    // Server proxy — content.js cannot fetch localhost from an HTTPS page
    // (Chrome blocks loopback access from public origins).
    // background.js runs in the extension context where this is allowed.
    // ------------------------------------------------------------------

    case 'PING_SERVER':
      fetch('http://localhost:5000/ping', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(message.data || {}),
      })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;

    case 'POST_ORDER':
      fetch('http://localhost:5000/order', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(message.data || {}),
      })
        .then(r => r.json())
        .then(d => sendResponse({ ok: true, data: d }))
        .catch(() => sendResponse({ ok: false }));
      return true;

    case 'GET_ORDER':
      fetch('http://localhost:5000/order')
        .then(r => r.json())
        .then(data => sendResponse({ ok: true, data }))
        .catch(() => sendResponse({ ok: false, data: {} }));
      return true;

    default:
      break;
  }
});
