// popup.js — Lists connected profiles from Flask server, manages target selections.

const SERVER = 'http://localhost:5000';

(async function () {
  const listEl       = document.getElementById('tabList');
  const toggleEl     = document.getElementById('toggleEnabled');
  const statusBar    = document.getElementById('statusBar');
  const btnRefresh   = document.getElementById('btnRefresh');
  const btnSelectAll = document.getElementById('btnSelectAll');
  const btnClearAll  = document.getElementById('btnClearAll');

  let allProfiles  = [];        // [{ profileId, title, url }]  from server
  let selectedIds  = new Set(); // profileId strings chosen as targets
  let myProfileId  = null;
  let serverOnline = false;

  // ------------------------------------------------------------------
  // Boot
  // ------------------------------------------------------------------

  async function init() {
    const [idResp, targetsResp, enabledResp] = await Promise.all([
      sendBg({ type: 'GET_PROFILE_ID' }),
      sendBg({ type: 'GET_TARGETS' }),
      sendBg({ type: 'GET_ENABLED' }),
    ]);

    myProfileId      = idResp.profileId || null;
    selectedIds      = new Set(targetsResp.tabIds || []);
    toggleEl.checked = enabledResp.enabled !== false;

    await refreshProfiles();
  }

  // ------------------------------------------------------------------
  // Fetch profile list from server  (GET /profiles — read-only)
  // ------------------------------------------------------------------

  async function refreshProfiles() {
    listEl.innerHTML = '<div class="loading">Contacting server&hellip;</div>';
    try {
      const resp = await fetch(`${SERVER}/profiles`);
      if (!resp.ok) throw new Error('bad status');
      allProfiles  = await resp.json();
      serverOnline = true;
    } catch (_) {
      allProfiles  = [];
      serverOnline = false;
    }

    // Drop stale selected IDs that no longer appear in the server list
    const liveIds = new Set(allProfiles.map(p => p.profileId));
    for (const id of [...selectedIds]) {
      if (!liveIds.has(id)) selectedIds.delete(id);
    }
    saveTargets();
    updateStatusBar();
    renderList();
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  function renderList() {
    if (!serverOnline) {
      listEl.innerHTML = `
        <div class="server-error">
          <div class="server-error-icon">&#9888;</div>
          <div>Server offline</div>
          <div class="server-error-hint">Run: <code>python server.py</code></div>
        </div>`;
      return;
    }

    if (allProfiles.length === 0) {
      listEl.innerHTML = `
        <div class="empty">No profiles connected yet.<br>
        Make sure the extension is active in each profile and the dealer site is open.</div>`;
      return;
    }

    listEl.innerHTML = '';

    allProfiles.forEach(profile => {
      const isThis    = profile.profileId === myProfileId;
      const isChecked = selectedIds.has(profile.profileId);

      const row = document.createElement('label');
      row.className = 'tab-row'
        + (isThis    ? ' tab-source'  : '')
        + (isChecked ? ' tab-checked' : '');
      row.title = profile.url || '';

      const checkbox    = document.createElement('input');
      checkbox.type     = 'checkbox';
      checkbox.checked  = isChecked;
      checkbox.disabled = isThis;
      checkbox.addEventListener('change', () =>
        onToggle(profile.profileId, checkbox.checked, row)
      );

      const info    = document.createElement('div');
      info.className = 'tab-info';

      const titleEl    = document.createElement('div');
      titleEl.className = 'tab-title';
      titleEl.textContent = profile.title || profile.profileId;

      if (isThis) {
        const badge    = document.createElement('span');
        badge.className = 'badge-source';
        badge.textContent = 'THIS';
        titleEl.appendChild(badge);
      }

      const urlEl    = document.createElement('div');
      urlEl.className = 'tab-url';
      urlEl.textContent = shortenUrl(profile.url || '');

      info.appendChild(titleEl);
      info.appendChild(urlEl);
      row.appendChild(checkbox);
      row.appendChild(info);
      listEl.appendChild(row);
    });

    updateStatusBar();
  }

  function onToggle(profileId, checked, rowEl) {
    if (checked) {
      selectedIds.add(profileId);
      rowEl.classList.add('tab-checked');
    } else {
      selectedIds.delete(profileId);
      rowEl.classList.remove('tab-checked');
    }
    saveTargets();
    updateStatusBar();
  }

  function updateStatusBar() {
    if (!serverOnline) {
      statusBar.textContent = 'Server offline — run python server.py';
      statusBar.className   = 'status-bar status-error';
      return;
    }
    const count = selectedIds.size;
    if (!toggleEl.checked) {
      statusBar.textContent = 'Replication disabled';
      statusBar.className   = 'status-bar status-off';
    } else if (count === 0) {
      statusBar.textContent = 'No target profiles selected';
      statusBar.className   = 'status-bar status-warn';
    } else {
      statusBar.textContent = `Active — replicating to ${count} profile${count !== 1 ? 's' : ''}`;
      statusBar.className   = 'status-bar status-on';
    }
  }

  // ------------------------------------------------------------------
  // Persistence
  // ------------------------------------------------------------------

  function saveTargets() {
    sendBg({ type: 'SET_TARGETS', tabIds: [...selectedIds] });
  }

  // ------------------------------------------------------------------
  // Controls
  // ------------------------------------------------------------------

  toggleEl.addEventListener('change', () => {
    sendBg({ type: 'SET_ENABLED', enabled: toggleEl.checked });
    updateStatusBar();
  });

  btnRefresh.addEventListener('click', refreshProfiles);

  btnSelectAll.addEventListener('click', () => {
    allProfiles.forEach(p => {
      if (p.profileId !== myProfileId) selectedIds.add(p.profileId);
    });
    saveTargets();
    renderList();
  });

  btnClearAll.addEventListener('click', () => {
    selectedIds.clear();
    saveTargets();
    renderList();
  });

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------

  function sendBg(message) {
    return new Promise(resolve =>
      chrome.runtime.sendMessage(message, resp => resolve(resp || {}))
    );
  }

  function shortenUrl(url) {
    try {
      const u = new URL(url);
      return u.hostname + (u.pathname !== '/' ? u.pathname : '');
    } catch (_) {
      return url;
    }
  }

  // ------------------------------------------------------------------
  // Go
  // ------------------------------------------------------------------

  init();

})();
