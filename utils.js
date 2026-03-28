
/**
 * Cookie Guardian - Utility Functions
 * Shared helpers for domain parsing, cookie analysis, privacy scoring, and storage.
 */

// ─── Debug Logging ───────────────────────────────────────────────────────────
const DEBUG = true;
function log(...args) {
  if (DEBUG) console.log('[Cookie Guardian]', ...args);
}

// ─── Domain Helpers ──────────────────────────────────────────────────────────

/**
 * Extracts the registrable domain from a URL string.
 * e.g. "https://mail.google.com/inbox" → "google.com"
 */
function extractDomain(url) {
  try {
    const hostname = new URL(url).hostname;
    return hostname;
  } catch {
    return url;
  }
}

/**
 * Returns just the base domain (eTLD+1 approximation).
 * e.g. "sub.example.co.uk" → "example.co.uk"
 * Simple heuristic — doesn't use the public suffix list.
 */
function getBaseDomain(hostname) {
  const parts = hostname.split('.');
  if (parts.length <= 2) return hostname;

  // Handle common two-part TLDs like .co.uk, .com.au
  const twoPartTLDs = ['co.uk', 'com.au', 'co.nz', 'co.jp', 'com.br', 'co.in', 'org.uk', 'net.au'];
  const lastTwo = parts.slice(-2).join('.');
  if (twoPartTLDs.includes(lastTwo)) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

/**
 * Determines if a cookie is third-party relative to a page domain.
 */
function isThirdPartyCookie(cookieDomain, pageDomain) {
  // Normalize: remove leading dot from cookie domain
  const cleanCookie = cookieDomain.replace(/^\./, '');
  const cleanPage = pageDomain.replace(/^\./, '');

  const cookieBase = getBaseDomain(cleanCookie);
  const pageBase = getBaseDomain(cleanPage);

  return cookieBase !== pageBase;
}

// ─── Cookie Helpers ──────────────────────────────────────────────────────────

/**
 * Estimate the size of a cookie in bytes.
 */
function calculateCookieSize(cookie) {
  let size = 0;
  size += (cookie.name || '').length;
  size += (cookie.value || '').length;
  size += (cookie.domain || '').length;
  size += (cookie.path || '').length;
  return size;
}

/**
 * Format bytes to a human-readable string.
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

/**
 * Format an expiration date for display.
 */
function formatExpiration(expirationDate) {
  if (!expirationDate) return 'Session';
  const date = new Date(expirationDate * 1000);
  const now = new Date();
  const diffMs = date - now;

  if (diffMs < 0) return 'Expired';

  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays < 30) return `${diffDays} days`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} months`;
  return `${Math.floor(diffDays / 365)} years`;
}

/**
 * Check if a cookie is a session cookie (no expiration date).
 */
function isSessionCookie(cookie) {
  return !cookie.expirationDate || cookie.session === true;
}

// ─── Privacy Score Algorithm ─────────────────────────────────────────────────

/**
 * Calculate a privacy score (0–100) for a set of cookies relative to a page domain.
 *
 * Factors:
 *   1. Third-party ratio         (40% weight) — fewer = better
 *   2. Secure flag usage         (20% weight) — more secure = better
 *   3. HttpOnly flag usage       (15% weight) — more httpOnly = better
 *   4. Cookie expiration length  (15% weight) — shorter = better
 *   5. SameSite attribute usage  (10% weight) — Strict/Lax = better
 *
 * Returns { score, grade, factors }
 */
function calculatePrivacyScore(cookies, pageDomain) {
  if (!cookies || cookies.length === 0) {
    return { score: 100, grade: 'A', color: '#27ae60', factors: {} };
  }

  const total = cookies.length;
  let thirdPartyCount = 0;
  let secureCount = 0;
  let httpOnlyCount = 0;
  let shortExpirationCount = 0;
  let sameSiteStrictCount = 0;

  const THIRTY_DAYS = 30 * 24 * 60 * 60; // seconds

  cookies.forEach(cookie => {
    if (isThirdPartyCookie(cookie.domain, pageDomain)) thirdPartyCount++;
    if (cookie.secure) secureCount++;
    if (cookie.httpOnly) httpOnlyCount++;
    if (isSessionCookie(cookie) || (cookie.expirationDate && (cookie.expirationDate - Date.now() / 1000) < THIRTY_DAYS)) {
      shortExpirationCount++;
    }
    if (cookie.sameSite && cookie.sameSite !== 'no_restriction') sameSiteStrictCount++;
  });

  // Calculate factor scores (0–1, higher is better)
  const thirdPartyScore = 1 - (thirdPartyCount / total);
  const secureScore = secureCount / total;
  const httpOnlyScore = httpOnlyCount / total;
  const expirationScore = shortExpirationCount / total;
  const sameSiteScore = sameSiteStrictCount / total;

  // Weighted total
  const score = Math.round(
    (thirdPartyScore * 40) +
    (secureScore * 20) +
    (httpOnlyScore * 15) +
    (expirationScore * 15) +
    (sameSiteScore * 10)
  );

  const clampedScore = Math.max(0, Math.min(100, score));

  return {
    score: clampedScore,
    grade: scoreToGrade(clampedScore),
    color: scoreToColor(clampedScore),
    factors: {
      thirdParty: { count: thirdPartyCount, total, score: Math.round(thirdPartyScore * 100) },
      secure: { count: secureCount, total, score: Math.round(secureScore * 100) },
      httpOnly: { count: httpOnlyCount, total, score: Math.round(httpOnlyScore * 100) },
      expiration: { count: shortExpirationCount, total, score: Math.round(expirationScore * 100) },
      sameSite: { count: sameSiteStrictCount, total, score: Math.round(sameSiteScore * 100) }
    }
  };
}

function scoreToGrade(score) {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function scoreToColor(score) {
  if (score >= 90) return '#27ae60';
  if (score >= 75) return '#2ecc71';
  if (score >= 60) return '#f39c12';
  if (score >= 40) return '#e67e22';
  return '#e74c3c';
}

// ─── Storage Manager ─────────────────────────────────────────────────────────

const StorageManager = {
  defaults: {
    whitelist: [],
    blacklist: [],
    autoDeleteOnClose: false,
    autoDeleteThirdParty: false,
    autoDeleteOldCookies: false,
    oldCookieThresholdDays: 30,
    darkMode: 'system', // 'system', 'light', 'dark'
    stats: {
      totalDeleted: 0,
      totalBlocked: 0,
      storageSaved: 0,
      trackersFound: 0
    }
  },

  async get(keys) {
    return new Promise((resolve) => {
      chrome.storage.local.get(keys, (result) => {
        resolve(result);
      });
    });
  },

  async set(data) {
    return new Promise((resolve) => {
      chrome.storage.local.set(data, resolve);
    });
  },

  async getSettings() {
    const data = await this.get(null);
    return { ...this.defaults, ...data };
  },

  async updateStats(updates) {
    const settings = await this.getSettings();
    const stats = { ...settings.stats, ...updates };
    await this.set({ stats });
    return stats;
  },

  async addToList(listName, domain) {
    const settings = await this.getSettings();
    const list = settings[listName] || [];
    if (!list.includes(domain)) {
      list.push(domain);
      await this.set({ [listName]: list });
    }
    return list;
  },

  async removeFromList(listName, domain) {
    const settings = await this.getSettings();
    let list = settings[listName] || [];
    list = list.filter(d => d !== domain);
    await this.set({ [listName]: list });
    return list;
  },

  async isWhitelisted(domain) {
    const settings = await this.getSettings();
    const baseDomain = getBaseDomain(domain);
    return settings.whitelist.some(d => getBaseDomain(d) === baseDomain);
  },

  async isBlacklisted(domain) {
    const settings = await this.getSettings();
    const baseDomain = getBaseDomain(domain);
    return settings.blacklist.some(d => getBaseDomain(d) === baseDomain);
  }
};

// ─── Export Helpers ──────────────────────────────────────────────────────────

/**
 * Convert cookies array to CSV string.
 */
function cookiesToCSV(cookies) {
  const headers = ['Name', 'Domain', 'Path', 'Value', 'Size (bytes)', 'Expiration', 'HttpOnly', 'Secure', 'SameSite', 'Type'];
  const rows = cookies.map(c => [
    c.name,
    c.domain,
    c.path,
    `"${(c.value || '').replace(/"/g, '""')}"`,
    calculateCookieSize(c),
    c.expirationDate ? new Date(c.expirationDate * 1000).toISOString() : 'Session',
    c.httpOnly,
    c.secure,
    c.sameSite || 'unspecified',
    c._type || 'unknown'
  ]);
  return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}

/**
 * Convert cookies array to formatted JSON string.
 */
function cookiesToJSON(cookies) {
  return JSON.stringify(cookies.map(c => ({
    name: c.name,
    domain: c.domain,
    path: c.path,
    size: calculateCookieSize(c),
    expiration: c.expirationDate ? new Date(c.expirationDate * 1000).toISOString() : 'Session',
    httpOnly: c.httpOnly,
    secure: c.secure,
    sameSite: c.sameSite || 'unspecified',
    type: c._type || 'unknown'
  })), null, 2);
}

/**
 * Trigger file download in the browser.
 */
function downloadFile(content, filename, type = 'text/plain') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
}

// ─── Known Tracker Domains ───────────────────────────────────────────────────

const KNOWN_TRACKERS = [
  'doubleclick.net', 'google-analytics.com', 'googleadservices.com',
  'facebook.com', 'facebook.net', 'fbcdn.net',
  'analytics.twitter.com', 'ads.twitter.com',
  'amazon-adsystem.com', 'advertising.com',
  'scorecardresearch.com', 'quantserve.com',
  'adnxs.com', 'adsrvr.org', 'demdex.net',
  'krxd.net', 'bluekai.com', 'exelator.com',
  'tapad.com', 'rubiconproject.com', 'pubmatic.com',
  'casalemedia.com', 'openx.net', 'contextweb.com',
  'criteo.com', 'outbrain.com', 'taboola.com',
  'hotjar.com', 'mixpanel.com', 'segment.com',
  'optimizely.com', 'newrelic.com',
  'chartbeat.com', 'parsely.com'
];

function isKnownTracker(domain) {
  const clean = domain.replace(/^\./, '');
  return KNOWN_TRACKERS.some(t => clean === t || clean.endsWith('.' + t));
}
