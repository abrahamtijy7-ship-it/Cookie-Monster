/**
 * Cookie Guardian - Options Page Script
 * Manages settings persistence, domain lists, import/export, and statistics display.
 */

// ─── Initialization ──────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await loadSettings();
        setupEventListeners();
    } catch (err) {
        log('Options init error:', err);
        showStatus('Failed to load settings', 'error');
    }
});

// ─── Load Settings ───────────────────────────────────────────────────────────
async function loadSettings() {
    const settings = await StorageManager.getSettings();

    // Auto-cleanup toggles
    document.getElementById('autoDeleteOnClose').checked = settings.autoDeleteOnClose;
    document.getElementById('autoDeleteThirdParty').checked = settings.autoDeleteThirdParty;
    document.getElementById('autoDeleteOldCookies').checked = settings.autoDeleteOldCookies;
    document.getElementById('oldCookieThreshold').value = settings.oldCookieThresholdDays;

    // Theme
    document.getElementById('themeSelect').value = settings.darkMode || 'system';
    applyTheme(settings.darkMode);

    // Domain lists
    renderDomainList('whitelistDomains', settings.whitelist, 'whitelist');
    renderDomainList('blacklistDomains', settings.blacklist, 'blacklist');

    // Statistics
    const stats = settings.stats || {};
    document.getElementById('statDeleted').textContent = (stats.totalDeleted || 0).toLocaleString();
    document.getElementById('statTrackers').textContent = (stats.trackersFound || 0).toLocaleString();
    document.getElementById('statSaved').textContent = formatBytes(stats.storageSaved || 0);
}

// ─── Theme ───────────────────────────────────────────────────────────────────
function applyTheme(mode) {
    if (mode === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
    } else if (mode === 'light') {
        document.documentElement.setAttribute('data-theme', 'light');
    } else {
        document.documentElement.removeAttribute('data-theme');
    }
}

// ─── Render Domain Lists ─────────────────────────────────────────────────────
function renderDomainList(containerId, domains, listName) {
    const container = document.getElementById(containerId);
    if (!domains || domains.length === 0) {
        container.innerHTML = '<li class="domain-item" style="color:var(--text-tertiary); justify-content:center;">No domains added</li>';
        return;
    }

    container.innerHTML = domains.map(domain => `
    <li class="domain-item">
      <span>${domain}</span>
      <button class="domain-remove" data-domain="${domain}" data-list="${listName}" title="Remove">×</button>
    </li>
  `).join('');
}

// ─── Event Listeners ─────────────────────────────────────────────────────────
function setupEventListeners() {

    // ─── Toggle and select change handlers (autosave) ───────
    const autoSaveIds = ['autoDeleteOnClose', 'autoDeleteThirdParty', 'autoDeleteOldCookies'];
    autoSaveIds.forEach(id => {
        document.getElementById(id).addEventListener('change', async (e) => {
            await StorageManager.set({ [id]: e.target.checked });
            showStatus('Settings saved', 'success');
        });
    });

    document.getElementById('oldCookieThreshold').addEventListener('change', async (e) => {
        await StorageManager.set({ oldCookieThresholdDays: parseInt(e.target.value) });
        showStatus('Settings saved', 'success');
    });

    document.getElementById('themeSelect').addEventListener('change', async (e) => {
        const mode = e.target.value;
        await StorageManager.set({ darkMode: mode });
        applyTheme(mode);
        showStatus('Theme updated', 'success');
    });

    // ─── Whitelist add ──────────────────────────────────────
    document.getElementById('addWhitelistBtn').addEventListener('click', async () => {
        const input = document.getElementById('whitelistInput');
        const domain = input.value.trim().toLowerCase();
        if (!domain) return;
        if (!isValidDomain(domain)) {
            showStatus('Invalid domain format', 'error');
            return;
        }
        const list = await StorageManager.addToList('whitelist', domain);
        renderDomainList('whitelistDomains', list, 'whitelist');
        input.value = '';
        showStatus(`${domain} added to whitelist`, 'success');
    });

    document.getElementById('whitelistInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('addWhitelistBtn').click();
    });

    // ─── Blacklist add ─────────────────────────────────────
    document.getElementById('addBlacklistBtn').addEventListener('click', async () => {
        const input = document.getElementById('blacklistInput');
        const domain = input.value.trim().toLowerCase();
        if (!domain) return;
        if (!isValidDomain(domain)) {
            showStatus('Invalid domain format', 'error');
            return;
        }
        const list = await StorageManager.addToList('blacklist', domain);
        renderDomainList('blacklistDomains', list, 'blacklist');
        input.value = '';
        showStatus(`${domain} added to blacklist`, 'success');
    });

    document.getElementById('blacklistInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('addBlacklistBtn').click();
    });

    // ─── Domain remove (event delegation) ──────────────────
    document.addEventListener('click', async (e) => {
        const btn = e.target.closest('.domain-remove');
        if (!btn) return;
        const domain = btn.dataset.domain;
        const listName = btn.dataset.list;
        const list = await StorageManager.removeFromList(listName, domain);
        const containerId = listName === 'whitelist' ? 'whitelistDomains' : 'blacklistDomains';
        renderDomainList(containerId, list, listName);
        showStatus(`${domain} removed from ${listName}`, 'success');
    });

    // ─── Export Settings ───────────────────────────────────
    document.getElementById('exportSettingsBtn').addEventListener('click', async () => {
        const settings = await StorageManager.getSettings();
        const exportData = {
            version: '1.0.0',
            exportDate: new Date().toISOString(),
            whitelist: settings.whitelist,
            blacklist: settings.blacklist,
            autoDeleteOnClose: settings.autoDeleteOnClose,
            autoDeleteThirdParty: settings.autoDeleteThirdParty,
            autoDeleteOldCookies: settings.autoDeleteOldCookies,
            oldCookieThresholdDays: settings.oldCookieThresholdDays,
            darkMode: settings.darkMode
        };
        const json = JSON.stringify(exportData, null, 2);
        downloadFile(json, `cookie-guardian-settings-${Date.now()}.json`, 'application/json');
        showStatus('Settings exported successfully', 'success');
    });

    // ─── Import Settings ───────────────────────────────────
    document.getElementById('importSettingsBtn').addEventListener('click', () => {
        document.getElementById('importFileInput').click();
    });

    document.getElementById('importFileInput').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            const text = await file.text();
            const data = JSON.parse(text);

            // Validate imported data
            if (!data.version) {
                showStatus('Invalid settings file — missing version', 'error');
                return;
            }

            // Apply valid settings
            const validKeys = ['whitelist', 'blacklist', 'autoDeleteOnClose', 'autoDeleteThirdParty',
                'autoDeleteOldCookies', 'oldCookieThresholdDays', 'darkMode'];
            const toSave = {};
            validKeys.forEach(key => {
                if (data[key] !== undefined) toSave[key] = data[key];
            });

            await StorageManager.set(toSave);
            await loadSettings();
            showStatus('Settings imported successfully', 'success');
        } catch (err) {
            log('Import error:', err);
            showStatus('Failed to import — invalid JSON file', 'error');
        }

        // Reset file input
        e.target.value = '';
    });

    // ─── Reset All Data ────────────────────────────────────
    document.getElementById('resetAllBtn').addEventListener('click', async () => {
        if (!confirm('Are you sure you want to reset all Cookie Guardian settings and statistics? This cannot be undone.')) {
            return;
        }
        await StorageManager.set(StorageManager.defaults);
        await loadSettings();
        showStatus('All data has been reset', 'success');
    });
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function isValidDomain(domain) {
    // Basic domain validation
    return /^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}$/.test(domain);
}

function showStatus(message, type) {
    const el = document.getElementById('statusMessage');
    el.textContent = message;
    el.className = `status-message ${type}`;
    setTimeout(() => {
        el.className = 'status-message';
    }, 3000);
}
