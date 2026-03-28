/**
 * Cookie Guardian - Background Service Worker
 * Handles auto-cleanup, alarms, context menus, badge updates, and keyboard shortcuts.
 */

// ─── Debug Logging ───────────────────────────────────────────────────────────
const DEBUG = true;
function log(...args) {
    if (DEBUG) console.log('[Cookie Guardian BG]', ...args);
}

// ─── Constants ───────────────────────────────────────────────────────────────
const DEFAULT_SETTINGS = {
    whitelist: [],
    blacklist: [],
    autoDeleteOnClose: false,
    autoDeleteThirdParty: false,
    autoDeleteOldCookies: false,
    oldCookieThresholdDays: 30,
    darkMode: 'system',
    stats: {
        totalDeleted: 0,
        totalBlocked: 0,
        storageSaved: 0,
        trackersFound: 0
    }
};

const KNOWN_TRACKERS = [
    'doubleclick.net', 'google-analytics.com', 'googleadservices.com',
    'facebook.com', 'facebook.net', 'fbcdn.net',
    'analytics.twitter.com', 'ads.twitter.com',
    'amazon-adsystem.com', 'advertising.com',
    'scorecardresearch.com', 'quantserve.com',
    'adnxs.com', 'adsrvr.org', 'demdex.net',
    'krxd.net', 'bluekai.com', 'exelator.com',
    'criteo.com', 'outbrain.com', 'taboola.com',
    'hotjar.com', 'mixpanel.com', 'segment.com'
];

// ─── Helper Functions (duplicated from utils.js since service workers can't import) ─
function getBaseDomain(hostname) {
    const parts = hostname.split('.');
    if (parts.length <= 2) return hostname;
    const twoPartTLDs = ['co.uk', 'com.au', 'co.nz', 'co.jp', 'com.br', 'co.in', 'org.uk', 'net.au'];
    const lastTwo = parts.slice(-2).join('.');
    if (twoPartTLDs.includes(lastTwo)) return parts.slice(-3).join('.');
    return parts.slice(-2).join('.');
}

function isThirdPartyCookie(cookieDomain, pageDomain) {
    const cleanCookie = cookieDomain.replace(/^\./, '');
    const cleanPage = pageDomain.replace(/^\./, '');
    return getBaseDomain(cleanCookie) !== getBaseDomain(cleanPage);
}

function isKnownTracker(domain) {
    const clean = domain.replace(/^\./, '');
    return KNOWN_TRACKERS.some(t => clean === t || clean.endsWith('.' + t));
}

function extractDomain(url) {
    try { return new URL(url).hostname; } catch { return ''; }
}

function calculateCookieSize(cookie) {
    return (cookie.name || '').length + (cookie.value || '').length +
        (cookie.domain || '').length + (cookie.path || '').length;
}

// ─── Storage Helpers ─────────────────────────────────────────────────────────
async function getSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get(null, (data) => {
            resolve({ ...DEFAULT_SETTINGS, ...data });
        });
    });
}

async function saveSettings(data) {
    return new Promise((resolve) => {
        chrome.storage.local.set(data, resolve);
    });
}

async function updateStats(updates) {
    const settings = await getSettings();
    const stats = { ...settings.stats, ...updates };
    await saveSettings({ stats });
}

// ─── Installation ────────────────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(async (details) => {
    log('Extension installed/updated:', details.reason);

    // Initialize default settings on first install
    if (details.reason === 'install') {
        await saveSettings(DEFAULT_SETTINGS);
        log('Default settings initialized');
    }

    // Create context menu
    setupContextMenu();

    // Set up periodic cleanup alarm
    chrome.alarms.create('periodicCleanup', { periodInMinutes: 60 });
    log('Periodic cleanup alarm set (every 60 min)');
});

// ─── Startup ─────────────────────────────────────────────────────────────────
chrome.runtime.onStartup.addListener(async () => {
    log('Browser started');
    const settings = await getSettings();

    if (settings.autoDeleteOnClose) {
        await performCleanup('startup', settings);
    }

    setupContextMenu();
    chrome.alarms.create('periodicCleanup', { periodInMinutes: 60 });
});

// ─── Context Menu ────────────────────────────────────────────────────────────
function setupContextMenu() {
    chrome.contextMenus.removeAll(() => {
        chrome.contextMenus.create({
            id: 'delete-site-cookies',
            title: "Delete this site's cookies",
            contexts: ['page']
        });

        chrome.contextMenus.create({
            id: 'delete-third-party',
            title: "Delete third-party cookies",
            contexts: ['page']
        });

        chrome.contextMenus.create({
            id: 'separator',
            type: 'separator',
            contexts: ['page']
        });

        chrome.contextMenus.create({
            id: 'whitelist-site',
            title: 'Toggle whitelist for this site',
            contexts: ['page']
        });
    });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (!tab || !tab.url) return;
    const domain = extractDomain(tab.url);
    if (!domain) return;

    switch (info.menuItemId) {
        case 'delete-site-cookies': {
            const count = await deleteCookiesForDomain(tab.url, domain, 'all');
            showBadgeNotification(tab.id, count);
            break;
        }
        case 'delete-third-party': {
            const count = await deleteCookiesForDomain(tab.url, domain, 'third-party');
            showBadgeNotification(tab.id, count);
            break;
        }
        case 'whitelist-site': {
            const settings = await getSettings();
            const baseDomain = getBaseDomain(domain);
            const idx = settings.whitelist.indexOf(baseDomain);
            if (idx !== -1) {
                settings.whitelist.splice(idx, 1);
                await saveSettings({ whitelist: settings.whitelist });
                showBadgeText(tab.id, '-WL', '#e74c3c');
            } else {
                settings.whitelist.push(baseDomain);
                await saveSettings({ whitelist: settings.whitelist });
                showBadgeText(tab.id, '+WL', '#27ae60');
            }
            break;
        }
    }
});

// ─── Keyboard Shortcuts ──────────────────────────────────────────────────────
chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'delete-all-cookies') {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tabs[0] && tabs[0].url) {
            const domain = extractDomain(tabs[0].url);
            const count = await deleteCookiesForDomain(tabs[0].url, domain, 'all');
            showBadgeNotification(tabs[0].id, count);
        }
    }
});

// ─── Tab Events ──────────────────────────────────────────────────────────────

// Update badge when tab is activated
chrome.tabs.onActivated.addListener(async (activeInfo) => {
    try {
        const tab = await chrome.tabs.get(activeInfo.tabId);
        if (tab.url) {
            await updateBadgeForTab(tab);
        }
    } catch (err) {
        log('Tab activation error:', err);
    }
});

// Update badge when page loads
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url) {
        await updateBadgeForTab(tab);

        // Auto-delete third-party cookies if enabled
        const settings = await getSettings();
        if (settings.autoDeleteThirdParty) {
            const domain = extractDomain(tab.url);
            if (domain) {
                const isWL = settings.whitelist.some(d => getBaseDomain(d) === getBaseDomain(domain));
                if (!isWL) {
                    setTimeout(async () => {
                        const count = await deleteCookiesForDomain(tab.url, domain, 'third-party');
                        if (count > 0) {
                            log(`Auto-deleted ${count} third-party cookies for ${domain}`);
                            await updateBadgeForTab(tab);
                        }
                    }, 2000); // Small delay to let page fully load
                }
            }
        }
    }
});

// Auto-cleanup on tab close (for blacklisted domains)
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
    // We can't get the URL of a closed tab directly, but we can track it
    // via the tabUrls map below
    const url = tabUrls.get(tabId);
    if (!url) return;
    tabUrls.delete(tabId);

    const domain = extractDomain(url);
    if (!domain) return;

    const settings = await getSettings();
    const baseDomain = getBaseDomain(domain);
    const isBlacklisted = settings.blacklist.some(d => getBaseDomain(d) === baseDomain);

    if (isBlacklisted) {
        const count = await deleteCookiesForDomain(url, domain, 'all');
        log(`Tab closed — auto-deleted ${count} cookies for blacklisted domain: ${domain}`);
        await updateStats({
            totalDeleted: (settings.stats.totalDeleted || 0) + count
        });
    }
});

// Track tab URLs for cleanup on close
const tabUrls = new Map();

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (tab.url) {
        tabUrls.set(tabId, tab.url);
    }
});

// ─── Alarms ──────────────────────────────────────────────────────────────────
chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === 'periodicCleanup') {
        const settings = await getSettings();
        if (settings.autoDeleteOldCookies) {
            await cleanupOldCookies(settings);
        }
    }
});

// ─── Message Handler ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'refreshBadge') {
        chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
            if (tabs[0]) await updateBadgeForTab(tabs[0]);
        });
    }
    return false;
});

// ─── Cookie Change Listener ──────────────────────────────────────────────────
chrome.cookies.onChanged.addListener(async (changeInfo) => {
    // Track new tracker cookies
    if (!changeInfo.removed && isKnownTracker(changeInfo.cookie.domain)) {
        const settings = await getSettings();
        await updateStats({
            trackersFound: (settings.stats.trackersFound || 0) + 1
        });
    }
});

// ─── Core Functions ──────────────────────────────────────────────────────────

/**
 * Delete cookies for a given domain.
 * @param {string} url - Full page URL
 * @param {string} domain - Hostname
 * @param {'all'|'third-party'} mode - What to delete
 * @returns {number} Count of deleted cookies
 */
async function deleteCookiesForDomain(url, domain, mode) {
    try {
        const cookies = await new Promise(resolve => {
            chrome.cookies.getAll({ url }, (c) => resolve(c || []));
        });

        const domainCookies = await new Promise(resolve => {
            chrome.cookies.getAll({ domain }, (c) => resolve(c || []));
        });

        // Merge and deduplicate
        const map = new Map();
        [...cookies, ...domainCookies].forEach(c => {
            map.set(`${c.domain}|${c.name}|${c.path}`, c);
        });

        let toDelete = Array.from(map.values());

        if (mode === 'third-party') {
            toDelete = toDelete.filter(c => isThirdPartyCookie(c.domain, domain));
        }

        let count = 0;
        for (const cookie of toDelete) {
            try {
                const protocol = cookie.secure ? 'https:' : 'http:';
                const cookieUrl = `${protocol}//${cookie.domain.replace(/^\./, '')}${cookie.path}`;
                await chrome.cookies.remove({ url: cookieUrl, name: cookie.name, storeId: cookie.storeId });
                count++;
            } catch (err) {
                log('Failed to delete cookie:', cookie.name, err);
            }
        }

        // Update stats
        const settings = await getSettings();
        await updateStats({
            totalDeleted: (settings.stats.totalDeleted || 0) + count,
            storageSaved: (settings.stats.storageSaved || 0) + toDelete.reduce((s, c) => s + calculateCookieSize(c), 0)
        });

        return count;
    } catch (err) {
        log('deleteCookiesForDomain error:', err);
        return 0;
    }
}

/**
 * Clean up old cookies across all domains (periodic alarm task).
 */
async function cleanupOldCookies(settings) {
    log('Running old cookie cleanup...');
    const thresholdMs = settings.oldCookieThresholdDays * 24 * 60 * 60;
    const now = Date.now() / 1000;

    try {
        const allCookies = await new Promise(resolve => {
            chrome.cookies.getAll({}, (c) => resolve(c || []));
        });

        let count = 0;
        for (const cookie of allCookies) {
            // Skip whitelisted domains
            const cookieBase = getBaseDomain(cookie.domain.replace(/^\./, ''));
            const isWhitelisted = settings.whitelist.some(d => getBaseDomain(d) === cookieBase);
            if (isWhitelisted) continue;

            // Skip session cookies (no expiration)
            if (!cookie.expirationDate) continue;

            // Check if cookie is older than threshold
            // We approximate "age" by how long until expiration minus the threshold
            if (cookie.expirationDate < now + thresholdMs && cookie.expirationDate > now) {
                continue; // Cookie expires within threshold, keep it
            }

            if (cookie.expirationDate < now) {
                // Already expired, delete
                try {
                    const protocol = cookie.secure ? 'https:' : 'http:';
                    const cookieUrl = `${protocol}//${cookie.domain.replace(/^\./, '')}${cookie.path}`;
                    await chrome.cookies.remove({ url: cookieUrl, name: cookie.name, storeId: cookie.storeId });
                    count++;
                } catch (e) { /* ignore */ }
            }
        }

        if (count > 0) {
            log(`Cleaned up ${count} old/expired cookies`);
            await updateStats({
                totalDeleted: (settings.stats.totalDeleted || 0) + count
            });
        }
    } catch (err) {
        log('cleanupOldCookies error:', err);
    }
}

/**
 * Full cleanup on startup (if enabled).
 */
async function performCleanup(trigger, settings) {
    log(`Performing ${trigger} cleanup...`);
    try {
        const allCookies = await new Promise(resolve => {
            chrome.cookies.getAll({}, (c) => resolve(c || []));
        });

        let count = 0;
        for (const cookie of allCookies) {
            const cookieBase = getBaseDomain(cookie.domain.replace(/^\./, ''));
            const isWhitelisted = settings.whitelist.some(d => getBaseDomain(d) === cookieBase);
            if (isWhitelisted) continue;

            try {
                const protocol = cookie.secure ? 'https:' : 'http:';
                const cookieUrl = `${protocol}//${cookie.domain.replace(/^\./, '')}${cookie.path}`;
                await chrome.cookies.remove({ url: cookieUrl, name: cookie.name, storeId: cookie.storeId });
                count++;
            } catch (e) { /* ignore */ }
        }

        log(`${trigger} cleanup: deleted ${count} cookies (whitelisted domains preserved)`);
        await updateStats({
            totalDeleted: (settings.stats.totalDeleted || 0) + count
        });

        // Notify user about large cleanups
        if (count > 50) {
            try {
                chrome.notifications.create({
                    type: 'basic',
                    iconUrl: 'icons/icon128.png',
                    title: 'Cookie Guardian',
                    message: `Cleaned up ${count} cookies on ${trigger}. Whitelisted domains were preserved.`
                });
            } catch (e) { /* Notification permission may not be granted */ }
        }
    } catch (err) {
        log('performCleanup error:', err);
    }
}

// ─── Badge Management ────────────────────────────────────────────────────────

async function updateBadgeForTab(tab) {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('about:')) {
        chrome.action.setBadgeText({ text: '', tabId: tab.id });
        return;
    }

    try {
        const domain = extractDomain(tab.url);
        const cookies = await new Promise(resolve => {
            chrome.cookies.getAll({ url: tab.url }, (c) => resolve(c || []));
        });

        const count = cookies.length;
        const text = count > 99 ? '99+' : count.toString();

        chrome.action.setBadgeText({ text, tabId: tab.id });

        // Color based on count
        let color;
        if (count === 0) color = '#27ae60';
        else if (count <= 5) color = '#2ecc71';
        else if (count <= 15) color = '#f39c12';
        else if (count <= 30) color = '#e67e22';
        else color = '#e74c3c';

        chrome.action.setBadgeBackgroundColor({ color, tabId: tab.id });
    } catch (err) {
        log('Badge update error:', err);
    }
}

function showBadgeNotification(tabId, count) {
    showBadgeText(tabId, `-${count}`, '#e74c3c');
    setTimeout(async () => {
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (tab) await updateBadgeForTab(tab);
    }, 1500);
}

function showBadgeText(tabId, text, color) {
    chrome.action.setBadgeText({ text, tabId });
    chrome.action.setBadgeBackgroundColor({ color, tabId });
}

log('Background service worker loaded');
