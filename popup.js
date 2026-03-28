/**
 * Cookie Guardian - Popup Script
 * Handles cookie scanning, display, filtering, deletion, and UI interactions.
 */

// ─── State ───────────────────────────────────────────────────────────────────
let allCookies = [];
let currentDomain = '';
let currentUrl = '';
let activeFilter = 'all';

// ─── Initialization ──────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await initTheme();
        await loadCurrentTab();
        await scanCookies();
        setupEventListeners();
    } catch (err) {
        log('Popup init error:', err);
        showError('Failed to load extension');
    }
});

// ─── Theme Management ────────────────────────────────────────────────────────
async function initTheme() {
    const settings = await StorageManager.getSettings();
    applyTheme(settings.darkMode);
}

function applyTheme(mode) {
    if (mode === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
    } else if (mode === 'light') {
        document.documentElement.setAttribute('data-theme', 'light');
    } else {
        document.documentElement.removeAttribute('data-theme');
    }
}

// ─── Load Current Tab ────────────────────────────────────────────────────────
async function loadCurrentTab() {
    return new Promise((resolve, reject) => {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (chrome.runtime.lastError) {
                reject(chrome.runtime.lastError);
                return;
            }
            if (tabs[0] && tabs[0].url) {
                currentUrl = tabs[0].url;
                currentDomain = extractDomain(currentUrl);
                document.getElementById('siteUrl').textContent = currentDomain;
            } else {
                document.getElementById('siteUrl').textContent = 'No site loaded';
            }
            resolve();
        });
    });
}

// ─── Cookie Scanning ─────────────────────────────────────────────────────────
async function scanCookies() {
    if (!currentDomain || currentDomain === 'No site loaded') {
        renderEmptyState('No website detected');
        updateStats(0, 0, 0);
        return;
    }

    try {
        // Get all cookies — we'll filter by relevance
        const allSiteCookies = await new Promise((resolve) => {
            chrome.cookies.getAll({ url: currentUrl }, (cookies) => {
                resolve(cookies || []);
            });
        });

        // Also get all cookies for the domain (catches more third-party)
        const domainCookies = await new Promise((resolve) => {
            chrome.cookies.getAll({ domain: currentDomain }, (cookies) => {
                resolve(cookies || []);
            });
        });

        // Merge and deduplicate
        const cookieMap = new Map();
        [...allSiteCookies, ...domainCookies].forEach(c => {
            const key = `${c.domain}|${c.name}|${c.path}`;
            if (!cookieMap.has(key)) {
                cookieMap.set(key, c);
            }
        });

        allCookies = Array.from(cookieMap.values()).map(cookie => {
            const thirdParty = isThirdPartyCookie(cookie.domain, currentDomain);
            const tracker = isKnownTracker(cookie.domain);
            return {
                ...cookie,
                _type: thirdParty ? 'third-party' : 'first-party',
                _isTracker: tracker,
                _isSession: isSessionCookie(cookie),
                _size: calculateCookieSize(cookie)
            };
        });

        // Sort: trackers first, then third-party, then first-party
        allCookies.sort((a, b) => {
            if (a._isTracker !== b._isTracker) return b._isTracker - a._isTracker;
            if (a._type !== b._type) return a._type === 'third-party' ? -1 : 1;
            return a.name.localeCompare(b.name);
        });

        const firstParty = allCookies.filter(c => c._type === 'first-party').length;
        const thirdParty = allCookies.length - firstParty;

        updateStats(allCookies.length, firstParty, thirdParty);
        updatePrivacyScore();
        await updateWhitelistButton();
        renderCookieList();

        // Update footer
        const totalSize = allCookies.reduce((sum, c) => sum + c._size, 0);
        document.getElementById('footerStats').textContent =
            `${formatBytes(totalSize)} total • ${allCookies.filter(c => c._isTracker).length} trackers`;

    } catch (err) {
        log('Scan error:', err);
        renderEmptyState('Error scanning cookies');
    }
}

// ─── UI Rendering ────────────────────────────────────────────────────────────
function updateStats(total, firstParty, thirdParty) {
    document.getElementById('totalCount').textContent = total;
    document.getElementById('firstPartyCount').textContent = firstParty;
    document.getElementById('thirdPartyCount').textContent = thirdParty;
}

function updatePrivacyScore() {
    const result = calculatePrivacyScore(allCookies, currentDomain);
    const badge = document.getElementById('privacyBadge');
    badge.textContent = result.grade;
    badge.style.background = result.color;
    badge.title = `Privacy Score: ${result.score}/100`;
}

async function updateWhitelistButton() {
    const isWL = await StorageManager.isWhitelisted(currentDomain);
    const label = document.getElementById('whitelistLabel');
    const btn = document.getElementById('whitelistBtn');
    if (isWL) {
        label.textContent = 'Whitelisted ✓';
        btn.classList.add('active');
    } else {
        label.textContent = 'Whitelist';
        btn.classList.remove('active');
    }
}

function renderCookieList() {
    const container = document.getElementById('cookieList');
    const searchTerm = document.getElementById('searchInput').value.toLowerCase();

    // Filter cookies
    let filtered = allCookies.filter(cookie => {
        // Search filter
        if (searchTerm) {
            const matchesSearch = cookie.name.toLowerCase().includes(searchTerm) ||
                cookie.domain.toLowerCase().includes(searchTerm) ||
                (cookie.value || '').toLowerCase().includes(searchTerm);
            if (!matchesSearch) return false;
        }

        // Category filter
        switch (activeFilter) {
            case 'first-party': return cookie._type === 'first-party';
            case 'third-party': return cookie._type === 'third-party';
            case 'session': return cookie._isSession;
            case 'persistent': return !cookie._isSession;
            case 'tracker': return cookie._isTracker;
            default: return true;
        }
    });

    if (filtered.length === 0) {
        container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          <polyline points="9 12 12 15 16 10"/>
        </svg>
        <h3>${searchTerm ? 'No matches found' : 'No cookies detected'}</h3>
        <p>${searchTerm ? 'Try a different search term' : 'This site has no cookies — great!'}</p>
      </div>
    `;
        return;
    }

    container.innerHTML = filtered.map((cookie, index) => {
        const iconClass = cookie._isTracker ? 'tracker' : cookie._type;
        const iconEmoji = cookie._isTracker ? '⚠️' : (cookie._type === 'first-party' ? '🍪' : '👁️');

        const tags = [];
        tags.push(cookie._isSession
            ? '<span class="cookie-tag session">Session</span>'
            : '<span class="cookie-tag persistent">Persistent</span>');
        if (cookie.secure) tags.push('<span class="cookie-tag secure">Secure</span>');
        if (!cookie.secure) tags.push('<span class="cookie-tag insecure">Insecure</span>');
        if (cookie.httpOnly) tags.push('<span class="cookie-tag httponly">HttpOnly</span>');
        if (cookie._isTracker) tags.push('<span class="cookie-tag tracker">Tracker</span>');
        if (cookie.sameSite && cookie.sameSite !== 'no_restriction') {
            tags.push(`<span class="cookie-tag samesite">${cookie.sameSite}</span>`);
        }

        return `
      <div class="cookie-item" style="animation-delay: ${index * 30}ms" data-index="${index}">
        <div class="cookie-icon ${iconClass}">${iconEmoji}</div>
        <div class="cookie-details">
          <div class="cookie-name">${escapeHtml(cookie.name)}</div>
          <div class="cookie-domain">${escapeHtml(cookie.domain)}</div>
          <div class="cookie-tags">${tags.join('')}</div>
          <div class="cookie-meta">
            <span>${formatBytes(cookie._size)}</span>
            <span>·</span>
            <span>${formatExpiration(cookie.expirationDate)}</span>
          </div>
        </div>
        <button class="cookie-delete-btn" data-index="${index}" title="Delete this cookie">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
    `;
    }).join('');
}

function renderEmptyState(message) {
    document.getElementById('cookieList').innerHTML = `
    <div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
      </svg>
      <h3>${message}</h3>
      <p>Navigate to a website to scan cookies</p>
    </div>
  `;
    document.getElementById('privacyBadge').textContent = '-';
    document.getElementById('footerStats').textContent = 'No data';
}

// ─── Event Listeners ─────────────────────────────────────────────────────────
function setupEventListeners() {
    // Theme toggle
    document.getElementById('themeToggle').addEventListener('click', async () => {
        const settings = await StorageManager.getSettings();
        let newMode;
        if (settings.darkMode === 'dark') newMode = 'light';
        else if (settings.darkMode === 'light') newMode = 'system';
        else newMode = 'dark';
        await StorageManager.set({ darkMode: newMode });
        applyTheme(newMode);
        showToast(`Theme: ${newMode}`);
    });

    // Open options
    document.getElementById('openOptions').addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
    });

    // Delete All
    document.getElementById('deleteAllBtn').addEventListener('click', () => {
        if (allCookies.length === 0) {
            showToast('No cookies to delete');
            return;
        }
        showModal(
            'Delete All Cookies?',
            `This will remove all ${allCookies.length} cookies for ${currentDomain}. This action cannot be undone.`,
            async () => {
                const count = await deleteAllCookies();
                showToast(`Deleted ${count} cookies`);
                await refreshData();
            }
        );
    });

    // Delete Third-Party
    document.getElementById('deleteThirdPartyBtn').addEventListener('click', () => {
        const thirdParty = allCookies.filter(c => c._type === 'third-party');
        if (thirdParty.length === 0) {
            showToast('No third-party cookies found');
            return;
        }
        showModal(
            'Delete Third-Party Cookies?',
            `Remove ${thirdParty.length} third-party cookies? First-party cookies will be preserved.`,
            async () => {
                const count = await deleteThirdPartyCookies();
                showToast(`Deleted ${count} third-party cookies`);
                await refreshData();
            }
        );
    });

    // Whitelist Toggle
    document.getElementById('whitelistBtn').addEventListener('click', async () => {
        if (!currentDomain) return;
        const isWL = await StorageManager.isWhitelisted(currentDomain);
        if (isWL) {
            await StorageManager.removeFromList('whitelist', currentDomain);
            showToast(`${currentDomain} removed from whitelist`);
        } else {
            await StorageManager.addToList('whitelist', currentDomain);
            showToast(`${currentDomain} added to whitelist`);
        }
        await updateWhitelistButton();
    });

    // Clear Storage
    document.getElementById('clearStorageBtn').addEventListener('click', () => {
        showModal(
            'Clear Site Storage?',
            `Clear localStorage, sessionStorage, and cache for ${currentDomain}?`,
            async () => {
                try {
                    // Use browsingData API to clear storage for the origin
                    const origin = new URL(currentUrl).origin;
                    await chrome.browsingData.remove({
                        origins: [origin]
                    }, {
                        localStorage: true,
                        cacheStorage: true,
                        indexedDB: true,
                        serviceWorkers: true
                    });
                    showToast('Site storage cleared');
                } catch (err) {
                    log('Clear storage error:', err);
                    showToast('Failed to clear storage');
                }
            }
        );
    });

    // Search
    document.getElementById('searchInput').addEventListener('input', () => {
        renderCookieList();
    });

    // Filter chips
    document.querySelectorAll('.filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeFilter = chip.dataset.filter;
            renderCookieList();
        });
    });

    // Individual cookie delete (event delegation)
    document.getElementById('cookieList').addEventListener('click', async (e) => {
        const btn = e.target.closest('.cookie-delete-btn');
        if (!btn) return;
        const index = parseInt(btn.dataset.index);
        const cookie = allCookies[index];
        if (!cookie) return;

        try {
            await deleteSingleCookie(cookie);
            allCookies.splice(index, 1);
            const firstParty = allCookies.filter(c => c._type === 'first-party').length;
            updateStats(allCookies.length, firstParty, allCookies.length - firstParty);
            updatePrivacyScore();
            renderCookieList();
            showToast(`Deleted: ${cookie.name}`);

            // Update stats
            const settings = await StorageManager.getSettings();
            await StorageManager.updateStats({
                totalDeleted: (settings.stats.totalDeleted || 0) + 1,
                storageSaved: (settings.stats.storageSaved || 0) + cookie._size
            });

            // Notify background to update badge
            chrome.runtime.sendMessage({ action: 'refreshBadge' });
        } catch (err) {
            log('Delete cookie error:', err);
            showToast('Failed to delete cookie');
        }
    });

    // Export CSV
    document.getElementById('exportCSVBtn').addEventListener('click', () => {
        if (allCookies.length === 0) {
            showToast('No cookies to export');
            return;
        }
        const csv = cookiesToCSV(allCookies);
        downloadFile(csv, `cookies-${currentDomain}-${Date.now()}.csv`, 'text/csv');
        showToast('CSV exported');
    });

    // Export JSON
    document.getElementById('exportJSONBtn').addEventListener('click', () => {
        if (allCookies.length === 0) {
            showToast('No cookies to export');
            return;
        }
        const json = cookiesToJSON(allCookies);
        downloadFile(json, `cookies-${currentDomain}-${Date.now()}.json`, 'application/json');
        showToast('JSON exported');
    });
}

// ─── Cookie Deletion ─────────────────────────────────────────────────────────

async function deleteSingleCookie(cookie) {
    const protocol = cookie.secure ? 'https:' : 'http:';
    const cookieUrl = `${protocol}//${cookie.domain.replace(/^\./, '')}${cookie.path}`;
    return new Promise((resolve, reject) => {
        chrome.cookies.remove({
            url: cookieUrl,
            name: cookie.name,
            storeId: cookie.storeId
        }, (result) => {
            if (chrome.runtime.lastError) {
                reject(chrome.runtime.lastError);
            } else {
                resolve(result);
            }
        });
    });
}

async function deleteAllCookies() {
    let count = 0;
    for (const cookie of allCookies) {
        try {
            await deleteSingleCookie(cookie);
            count++;
        } catch (err) {
            log('Failed to delete:', cookie.name, err);
        }
    }
    // Update global stats
    const settings = await StorageManager.getSettings();
    await StorageManager.updateStats({
        totalDeleted: (settings.stats.totalDeleted || 0) + count,
        storageSaved: (settings.stats.storageSaved || 0) + allCookies.reduce((s, c) => s + c._size, 0)
    });
    chrome.runtime.sendMessage({ action: 'refreshBadge' });
    return count;
}

async function deleteThirdPartyCookies() {
    const thirdParty = allCookies.filter(c => c._type === 'third-party');
    let count = 0;
    for (const cookie of thirdParty) {
        try {
            await deleteSingleCookie(cookie);
            count++;
        } catch (err) {
            log('Failed to delete:', cookie.name, err);
        }
    }
    const settings = await StorageManager.getSettings();
    await StorageManager.updateStats({
        totalDeleted: (settings.stats.totalDeleted || 0) + count,
        storageSaved: (settings.stats.storageSaved || 0) + thirdParty.reduce((s, c) => s + c._size, 0)
    });
    chrome.runtime.sendMessage({ action: 'refreshBadge' });
    return count;
}

// ─── Refresh ─────────────────────────────────────────────────────────────────
async function refreshData() {
    allCookies = [];
    await scanCookies();
}

// ─── Modal ───────────────────────────────────────────────────────────────────
let modalResolve = null;

function showModal(title, message, onConfirm) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalMessage').textContent = message;
    document.getElementById('modalOverlay').classList.add('active');

    const confirmBtn = document.getElementById('modalConfirm');
    const cancelBtn = document.getElementById('modalCancel');

    const cleanup = () => {
        document.getElementById('modalOverlay').classList.remove('active');
        confirmBtn.removeEventListener('click', handleConfirm);
        cancelBtn.removeEventListener('click', handleCancel);
    };

    const handleConfirm = () => {
        cleanup();
        onConfirm();
    };

    const handleCancel = () => {
        cleanup();
    };

    confirmBtn.addEventListener('click', handleConfirm);
    cancelBtn.addEventListener('click', handleCancel);
}

// ─── Toast ───────────────────────────────────────────────────────────────────
function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function showError(msg) {
    document.getElementById('cookieList').innerHTML = `
    <div class="empty-state">
      <h3>Error</h3>
      <p>${msg}</p>
    </div>
  `;
}
