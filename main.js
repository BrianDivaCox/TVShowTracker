import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: ["AIzaSyBUESvJyHY", "UrVX13AyzHjiryFr5-GI95cU"].join(""),
  authDomain: "brianstheater.firebaseapp.com",
  projectId: "brianstheater",
  storageBucket: "brianstheater.firebasestorage.app",
  messagingSenderId: "165832035971",
  appId: "1:165832035971:web:f1363499a1aed843e455b6"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

// Explicit admin allowlist matching Brian's Theater Firebase RTDB rules
const ADMIN_EMAIL_ALLOWLIST = new Set([
  'briandivacox@gmail.com',
  'brian@brianstheater.com',
  'brian.diva.cox@gmail.com'
]);

let currentUser = null;
let isAdminUser = false;

const FIREBASE_WATCHLIST_URL = 'https://brianstheater-default-rtdb.firebaseio.com/tvWatchlist.json';
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbxWTdLR5Y5guXF5pCW-hhZW42XD_EoBu7hQI3bhAwUiqwHmXvWoCWN-zYKUsgfOz2Y/exec?sheet=data';
const TMDB_KEY = 'ab209bae2d49ee12d5a1f8601c11ef6a';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';
const TVMAZE_BASE = 'https://api.tvmaze.com';

export const CURRENT_APP_VERSION = '1.9.1';
const CACHE_VERSION = '1.9';
const ACTIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ENDED_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const AUTO_RELOAD_GUARD_KEY = 'tvshows_last_auto_reload_ts';
const AUTO_RELOAD_COOLDOWN_MS = 60 * 1000;

// Inline SVG Data-URI Placeholders (zero external placeholder dependencies)
const PLACEHOLDER_POSTER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 300'%3E%3Crect width='200' height='300' fill='%231e293b'/%3E%3Crect x='54' y='105' width='92' height='62' rx='10' fill='%23334155' stroke='%23475569' stroke-width='3'/%3E%3Cpath d='M82 90l18 15 18-15' stroke='%230ea5e9' stroke-width='4' stroke-linecap='round' stroke-linejoin='round' fill='none'/%3E%3Ctext x='100' y='198' text-anchor='middle' fill='%2394a3b8' font-family='sans-serif' font-size='14' font-weight='600'%3ENo Poster%3C/text%3E%3C/svg%3E";
const PLACEHOLDER_BACKDROP = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 180'%3E%3Crect width='320' height='180' fill='%231e293b'/%3E%3Crect x='120' y='52' width='80' height='54' rx='9' fill='%23334155' stroke='%23475569' stroke-width='3'/%3E%3Cpath d='M144 38l16 14 16-14' stroke='%230ea5e9' stroke-width='4' stroke-linecap='round' stroke-linejoin='round' fill='none'/%3E%3Ctext x='160' y='136' text-anchor='middle' fill='%2394a3b8' font-family='sans-serif' font-size='13' font-weight='600'%3ENo Image%3C/text%3E%3C/svg%3E";
const PLACEHOLDER_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='32' fill='%23334155'/%3E%3Ccircle cx='32' cy='25' r='11' fill='%2394a3b8'/%3E%3Cpath d='M14 54c4-11 32-11 36 0' fill='%2394a3b8'/%3E%3C/svg%3E";

// Strict HTML Escaping (incl. single quotes)
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Local Date Helpers (eliminates UTC vs. local timezone off-by-one bugs)
function getLocalDateStr(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalMidnight(dateObj = new Date()) {
  return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
}

function parseAirDateLocal(airDateStr) {
  if (!airDateStr || typeof airDateStr !== 'string') return null;
  const parts = airDateStr.slice(0, 10).split('-').map(n => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

// Safe localStorage wrapper with automatic LRU/oldest-cache eviction on QuotaExceededError
function evictOldestShowCaches(minToEvict = 12) {
  try {
    const legacyKeys = [];
    const cacheEntries = [];

    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('tvmaze_')) {
        legacyKeys.push(k);
      } else if (k.startsWith('tmdb_cache_')) {
        let ts = 0;
        let version = '';
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || '{}');
          ts = Number(parsed.cachedAt || parsed.timestamp || 0);
          version = parsed.cacheVersion || '';
        } catch (e) {
          ts = 0;
        }
        if (version !== CACHE_VERSION) {
          legacyKeys.push(k);
        } else {
          cacheEntries.push({ key: k, ts });
        }
      }
    }

    if (legacyKeys.length > 0) {
      legacyKeys.forEach(k => {
        try { localStorage.removeItem(k); } catch (e) {}
      });
      return legacyKeys.length;
    }

    if (cacheEntries.length === 0) return 0;
    cacheEntries.sort((a, b) => a.ts - b.ts);
    const count = Math.max(minToEvict, Math.ceil(cacheEntries.length * 0.2));
    const toRemove = cacheEntries.slice(0, count);
    toRemove.forEach(item => {
      try { localStorage.removeItem(item.key); } catch (e) {}
    });
    return toRemove.length;
  } catch (e) {
    return 0;
  }
}

function safeLocalStorageSet(key, valueStr) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      localStorage.setItem(key, valueStr);
      return true;
    } catch (err) {
      const evicted = evictOldestShowCaches(15);
      if (evicted === 0) return false;
    }
  }
  return false;
}

function purgeLegacyBloatedCaches() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('tvmaze_')) {
        keysToRemove.push(k);
      } else if (k.startsWith('tmdb_cache_')) {
        try {
          const raw = localStorage.getItem(k);
          const parsed = JSON.parse(raw || '{}');
          if (parsed.cacheVersion !== CACHE_VERSION) {
            keysToRemove.push(k);
          }
        } catch (e) {
          keysToRemove.push(k);
        }
      }
    }
    keysToRemove.forEach(k => {
      try { localStorage.removeItem(k); } catch (e) {}
    });
  } catch (e) {}
}

// Strict Admin Authorization Gate
function isAuthorizedAdmin(user) {
  if (!user || user.emailVerified !== true || !user.email) return false;
  return ADMIN_EMAIL_ALLOWLIST.has(user.email.trim().toLowerCase());
}

async function getAdminIdToken() {
  if (!currentUser || !isAuthorizedAdmin(currentUser)) return null;
  try {
    return await currentUser.getIdToken();
  } catch (e) {
    return null;
  }
}

// Version Comparison Helper
function isNewerVersion(current, remote) {
  if (!current || !remote) return false;
  const cParts = current.replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  const rParts = remote.replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(cParts.length, rParts.length); i++) {
    const c = cParts[i] || 0;
    const r = rParts[i] || 0;
    if (r > c) return true;
    if (r < c) return false;
  }
  return false;
}

async function performCacheBustedReload(targetVersion) {
  safeLocalStorageSet(AUTO_RELOAD_GUARD_KEY, String(Date.now()));
  if (targetVersion) {
    safeLocalStorageSet('tvshows_app_version', targetVersion);
  }
  if ('caches' in window) {
    try {
      const keys = await caches.keys();
      for (const k of keys) await caches.delete(k);
    } catch (e) {}
  }
  window.location.href = window.location.pathname + '?v=' + Date.now() + window.location.hash;
}

// Render Animated Floating Update Banner (all fields strictly escaped)
function showUpdateBanner(updateData) {
  if (document.getElementById('app-update-banner')) return;

  const dismissed = sessionStorage.getItem('dismissed_update_version');
  if (dismissed === updateData.version) return;

  const safeVersion = escapeHtml(updateData.version || '');
  const notesList = Array.isArray(updateData.notes) && updateData.notes.length > 0
    ? updateData.notes.map(note => `<li>${escapeHtml(note)}</li>`).join('')
    : '<li>Performance improvements &amp; bug fixes</li>';

  const banner = document.createElement('div');
  banner.id = 'app-update-banner';
  banner.className = 'app-update-banner';
  banner.innerHTML = `
    <div class="app-update-header">
      <div class="app-update-title-wrap">
        <span class="app-update-icon">🚀</span>
        <div>
          <div class="app-update-heading">App Update Available!</div>
          <div class="app-update-subheading">New Version v${safeVersion} is ready</div>
        </div>
      </div>
      <span class="app-update-version-pill">v${safeVersion}</span>
    </div>
    <div class="app-update-notes">
      <ul>${notesList}</ul>
    </div>
    <div class="app-update-actions">
      <button id="btn-force-update-app" class="btn-force-update-app">
        ⚡ Update App Now
      </button>
      <button id="btn-dismiss-update-app" class="btn-dismiss-update-app">
        Later
      </button>
    </div>
  `;

  document.body.appendChild(banner);
  requestAnimationFrame(() => {
    banner.classList.add('visible');
  });

  document.getElementById('btn-force-update-app').addEventListener('click', () => {
    performCacheBustedReload(updateData.version);
  });

  document.getElementById('btn-dismiss-update-app').addEventListener('click', () => {
    sessionStorage.setItem('dismissed_update_version', updateData.version);
    banner.classList.remove('visible');
    setTimeout(() => banner.remove(), 400);
  });
}

// Background Version Checker + Stale-Tab Auto-Reload Watcher (60s anti-loop guard)
let lastVersionCheckTs = 0;
async function checkAppVersion(forceCheck = false) {
  const now = Date.now();
  if (!forceCheck && now - lastVersionCheckTs < 20000) return;
  lastVersionCheckTs = now;

  try {
    const res = await fetch(`./version.json?t=${now}`, { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) return;
    const data = await res.json();
    if (data && data.version) {
      if (isNewerVersion(CURRENT_APP_VERSION, data.version)) {
        const lastReloadTs = Number(localStorage.getItem(AUTO_RELOAD_GUARD_KEY) || 0);
        const canAutoReload = (now - lastReloadTs) >= AUTO_RELOAD_COOLDOWN_MS;
        if (canAutoReload && (data.forceReload === true || document.visibilityState === 'hidden')) {
          await performCacheBustedReload(data.version);
          return;
        }
        showUpdateBanner(data);
      } else {
        safeLocalStorageSet('tvshows_app_version', data.version);
      }
    }
  } catch (err) {}
}

window.checkAppVersion = checkAppVersion;
window.showUpdateBanner = showUpdateBanner;
window.CURRENT_APP_VERSION = CURRENT_APP_VERSION;

// Shared TVmaze Rate-Limited Queue (max concurrency 2, ~600ms spacing, HTTP 429 backoff)
class TVmazeQueue {
  constructor(maxConcurrency = 2, minSpacingMs = 600) {
    this.maxConcurrency = maxConcurrency;
    this.minSpacingMs = minSpacingMs;
    this.activeCount = 0;
    this.queue = [];
    this.nextAllowedTime = 0;
    this.cooldownUntil = 0;
  }

  schedule(fn) {
    return new Promise((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
      this._drain();
    });
  }

  _drain() {
    while (this.activeCount < this.maxConcurrency && this.queue.length > 0) {
      const task = this.queue.shift();
      this.activeCount++;
      this._runTask(task);
    }
  }

  async _runTask(task) {
    try {
      const now = Date.now();
      const waitUntil = Math.max(this.nextAllowedTime, this.cooldownUntil);
      const delay = Math.max(0, waitUntil - now);
      this.nextAllowedTime = Math.max(now, waitUntil) + this.minSpacingMs;
      if (delay > 0) {
        await new Promise(r => setTimeout(r, delay));
      }
      const result = await task.fn();
      task.resolve(result);
    } catch (err) {
      task.reject(err);
    } finally {
      this.activeCount--;
      this._drain();
    }
  }

  backoff(ms) {
    const target = Date.now() + ms;
    if (target > this.cooldownUntil) {
      this.cooldownUntil = target;
    }
  }
}

const tvmazeQueue = new TVmazeQueue(2, 600);

async function fetchTVmazeJson(url, maxRetries = 2) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await tvmazeQueue.schedule(() =>
      fetch(url).catch(() => null)
    );
    if (!res) {
      // Network/CORS error (often triggered by 429 without CORS headers) -> brief backoff
      if (attempt < maxRetries) {
        const waitMs = 1500 * (attempt + 1);
        tvmazeQueue.backoff(waitMs);
        await new Promise(r => setTimeout(r, waitMs));
        continue;
      }
      return null;
    }
    if (res.status === 429) {
      const retryAfterSec = parseInt(res.headers.get('Retry-After') || '0', 10);
      const waitMs = retryAfterSec > 0 ? retryAfterSec * 1000 : 1500 * (attempt + 1);
      tvmazeQueue.backoff(waitMs);
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, waitMs));
        continue;
      }
      return null;
    }
    if (!res.ok) return null;
    try {
      return await res.json();
    } catch (e) {
      return null;
    }
  }
  return null;
}

// Slim TMDB + TVmaze object by ~90% for compact localStorage (< 400 KB across 149 shows)
function truncateText(text, maxLen) {
  if (!text || typeof text !== 'string') return '';
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1).trimEnd() + '…';
}

function slimEpisode(ep, overviewMax = 160) {
  if (!ep || !ep.air_date) return null;
  return {
    id: ep.id || `ep-${ep.season_number}-${ep.episode_number}`,
    season_number: Number(ep.season_number) || 0,
    episode_number: Number(ep.episode_number) || 0,
    name: ep.name || 'TBA',
    air_date: ep.air_date,
    episode_type: ep.episode_type || (Number(ep.episode_number) === 1 ? 'premiere' : 'standard'),
    runtime: ep.runtime || null,
    overview: truncateText(ep.overview || '', overviewMax)
  };
}

function slimShowData(rawShow, isEndedOrArchived = false) {
  const cutoffDate = getLocalMidnight();
  cutoffDate.setDate(cutoffDate.getDate() - 45);
  const cutoffStr = getLocalDateStr(cutoffDate);

  const rawEps = Array.isArray(rawShow.current_season_episodes) ? rawShow.current_season_episodes : [];
  let slimmedEps = [];
  if (!isEndedOrArchived && rawEps.length > 0) {
    // Keep episodes from the last 45 days onward, or up to the latest 20 of the current season
    const recentOrFuture = rawEps.filter(ep => ep && ep.air_date && ep.air_date >= cutoffStr);
    const sourceEps = recentOrFuture.length > 0 ? recentOrFuture : rawEps.slice(-16);
    slimmedEps = sourceEps.slice(0, 32).map(ep => slimEpisode(ep, 140)).filter(Boolean);
  }

  let slimSeasons = [];
  if (Array.isArray(rawShow.seasons)) {
    const regSeasons = rawShow.seasons.filter(s => s && s.season_number > 0);
    const todayStr = getLocalDateStr();
    const keepSet = new Map();
    regSeasons.slice(-2).forEach(s => keepSet.set(s.season_number, s));
    regSeasons.forEach(s => {
      if (s.air_date && s.air_date >= todayStr) keepSet.set(s.season_number, s);
    });
    slimSeasons = Array.from(keepSet.values()).map(s => ({
      season_number: s.season_number,
      name: s.name || `Season ${s.season_number}`,
      air_date: s.air_date || null,
      episode_count: s.episode_count || 0
    }));
  }

  const networkName =
    rawShow.network ||
    (Array.isArray(rawShow.networks) && rawShow.networks[0] && rawShow.networks[0].name) ||
    (rawShow.tvmaze && rawShow.tvmaze.network) ||
    '';

  const primaryRuntime =
    (typeof rawShow.episode_run_time === 'number' ? rawShow.episode_run_time : null) ||
    (Array.isArray(rawShow.episode_run_time) && rawShow.episode_run_time[0]) ||
    (rawShow.next_episode_to_air && rawShow.next_episode_to_air.runtime) ||
    (rawShow.last_episode_to_air && rawShow.last_episode_to_air.runtime) ||
    null;

  const genres = Array.isArray(rawShow.genres)
    ? rawShow.genres.slice(0, 3).map(g => (typeof g === 'string' ? g : (g && g.name) || '')).filter(Boolean)
    : [];

  return {
    id: rawShow.id,
    name: rawShow.name || '',
    poster_path: rawShow.poster_path || null,
    backdrop_path: rawShow.backdrop_path || null,
    status: rawShow.status || '',
    popularity: Number(rawShow.popularity) || 0,
    vote_average: rawShow.vote_average ? Number(Number(rawShow.vote_average).toFixed(1)) : null,
    first_air_date: rawShow.first_air_date || null,
    last_air_date: rawShow.last_air_date || null,
    number_of_seasons: rawShow.number_of_seasons || 0,
    episode_run_time: primaryRuntime,
    network: networkName,
    genres,
    overview: truncateText(rawShow.overview || '', 260),
    next_episode_to_air: slimEpisode(rawShow.next_episode_to_air, 180),
    last_episode_to_air: slimEpisode(rawShow.last_episode_to_air, 180),
    seasons: slimSeasons,
    current_season_episodes: slimmedEps,
    tvmaze: rawShow.tvmaze ? {
      id: rawShow.tvmaze.id || null,
      status: rawShow.tvmaze.status || '',
      ended: rawShow.tvmaze.ended || null,
      network: rawShow.tvmaze.network || ''
    } : null,
    cachedAt: Date.now()
  };
}

let globalWatchList = [];
let sheetCategoryMap = {};
let globalShowsData = [];
let currentTab = 'schedule';
let searchQuery = '';
let currentSort = 'alpha';
let currentScope = '1week'; // '1week', '2week', 'month'
let currentOffset = 0; // navigation offset relative to today
let showQuietDays = false;
let activeDrawerContext = null; // { showId, season, episode }

let watchedHistory = {};
try {
  watchedHistory = JSON.parse(localStorage.getItem('tvshows-watched') || '{}') || {};
} catch (e) {
  watchedHistory = {};
}

function toggleWatchedEpisode(showId, season, ep) {
  const key = `${showId}-S${season}E${ep}`;
  if (watchedHistory[key]) {
    delete watchedHistory[key];
  } else {
    watchedHistory[key] = true;
  }
  safeLocalStorageSet('tvshows-watched', JSON.stringify(watchedHistory));
  renderView();
  if (activeDrawerContext && String(activeDrawerContext.showId) === String(showId)) {
    openDetailDrawer(showId, activeDrawerContext.season, activeDrawerContext.episode);
  }
}

window.toggleWatched = toggleWatchedEpisode;

function switchTab(targetTab) {
  currentTab = targetTab;
  document.querySelectorAll('.tab-btn, .mobile-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === targetTab);
  });
  renderView();
}

async function init() {
  purgeLegacyBloatedCaches();
  renderLoading("Syncing with your Watchlist...");

  try {
    // 1. Fetch Watchlist from Brian's Theater Firebase RTDB
    let watchList = [];
    sheetCategoryMap = {};

    try {
      const fbResponse = await fetch(FIREBASE_WATCHLIST_URL, { cache: 'no-cache' }).catch(() => null);
      if (fbResponse && fbResponse.ok) {
        const fbData = await fbResponse.json();
        if (fbData && (Array.isArray(fbData.current) || Array.isArray(fbData.hiatus) || Array.isArray(fbData.cancelled))) {
          const categories = ['current', 'hiatus', 'cancelled'];
          categories.forEach(cat => {
            const list = Array.isArray(fbData[cat]) ? fbData[cat] : [];
            list.forEach(item => {
              if (typeof item === 'string' && item.trim() !== '') {
                const cleanTitle = item.trim();
                sheetCategoryMap[cleanTitle.toLowerCase()] = cat;
                if (!watchList.includes(cleanTitle)) {
                  watchList.push(cleanTitle);
                }
              }
            });
          });

          if (watchList.length > 0) {
            safeLocalStorageSet('tvshows_watchlist_cache', JSON.stringify({
              timestamp: Date.now(),
              source: 'firebase',
              data: fbData
            }));
          }
        }
      }
    } catch (fbErr) {
      console.warn("Brian's Theater Firebase RTDB fetch error:", fbErr);
    }

    // Fallback 1: Local cache if offline or temporary network interruption
    if (watchList.length === 0) {
      const cachedWatchlist = localStorage.getItem('tvshows_watchlist_cache');
      if (cachedWatchlist) {
        try {
          const parsed = JSON.parse(cachedWatchlist);
          if (parsed && parsed.data) {
            if (parsed.source === 'firebase') {
              const fbData = parsed.data;
              ['current', 'hiatus', 'cancelled'].forEach(cat => {
                const list = Array.isArray(fbData[cat]) ? fbData[cat] : [];
                list.forEach(item => {
                  if (typeof item === 'string' && item.trim() !== '') {
                    const cleanTitle = item.trim();
                    sheetCategoryMap[cleanTitle.toLowerCase()] = cat;
                    if (!watchList.includes(cleanTitle)) watchList.push(cleanTitle);
                  }
                });
              });
            } else if (parsed.data.data) {
              const rows = parsed.data.data;
              const colCats = ['current', 'hiatus', 'cancelled'];
              for (let i = 1; i < rows.length; i++) {
                for (let col = 0; col < 3; col++) {
                  const cell = rows[i][col];
                  if (typeof cell === 'string' && cell.trim() !== '') {
                    const cleanTitle = cell.trim();
                    sheetCategoryMap[cleanTitle.toLowerCase()] = colCats[col] || 'current';
                    if (!watchList.includes(cleanTitle)) watchList.push(cleanTitle);
                  }
                }
              }
            }
          }
        } catch (e) {
          console.warn("Watchlist cache parse error:", e);
        }
      }
    }

    // Fallback 2: Direct Google Sheets endpoint if Firebase is empty/unconfigured
    if (watchList.length === 0) {
      const sheetResponse = await fetch(SHEET_URL).catch(e => {
        throw new Error("Failed to connect to Brian's Theater Cloud and Google Sheets: " + e.message);
      });
      const sheetResult = await sheetResponse.json();
      if (sheetResult.error) throw new Error(sheetResult.error);

      const colCategories = ['current', 'hiatus', 'cancelled'];
      if (sheetResult.data && sheetResult.data.length > 0 && sheetResult.data[0][0] === "Current") {
        for (let i = 1; i < sheetResult.data.length; i++) {
          for (let col = 0; col < 3; col++) {
            const cell = sheetResult.data[i][col];
            if (typeof cell === 'string' && cell.trim() !== '') {
              const cleanTitle = cell.trim();
              sheetCategoryMap[cleanTitle.toLowerCase()] = colCategories[col] || 'current';
              if (!watchList.includes(cleanTitle)) watchList.push(cleanTitle);
            }
          }
        }
      } else if (sheetResult.data) {
        for (let i = 1; i < sheetResult.data.length; i++) {
          const cell = sheetResult.data[i][0];
          if (typeof cell === 'string' && cell.trim() !== '') {
            const items = cell.split('\n');
            items.forEach(item => {
              const cleanTitle = item.trim();
              if (cleanTitle !== '') {
                sheetCategoryMap[cleanTitle.toLowerCase()] = 'current';
                if (!watchList.includes(cleanTitle)) watchList.push(cleanTitle);
              }
            });
          }
        }
      }
    }

    if (watchList.length === 0) {
      throw new Error("Your watchlist is empty! Please add show titles in Brian's Theater Cloud or your spreadsheet.");
    }

    globalWatchList = watchList;

    // 2. Fetch TMDB (+ throttled TVmaze for non-ended shows) in polite batches
    const shows = [];
    const batchSize = 6;

    for (let i = 0; i < watchList.length; i += batchSize) {
      let needsApiDelay = false;
      renderLoading(`Syncing shows ${i + 1} to ${Math.min(i + batchSize, watchList.length)} of ${watchList.length}...`);
      const batch = watchList.slice(i, i + batchSize);

      const batchPromises = batch.map(async (query) => {
        const sheetCat = sheetCategoryMap[query.toLowerCase()] || 'current';
        const cacheKey = `tmdb_cache_${query}`;
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            const cachedAt = Number(parsed.cachedAt || parsed.timestamp || 0);
            const ttl = sheetCat === 'cancelled' ? ENDED_CACHE_TTL_MS : ACTIVE_CACHE_TTL_MS;
            if (parsed.cacheVersion === CACHE_VERSION && Date.now() - cachedAt < ttl && parsed.data) {
              return parsed.data;
            }
          } catch (e) {
            // Re-fetch on corrupt cache entry
          }
        }

        needsApiDelay = true;
        return fetchShowData(query, cacheKey, null, sheetCat).catch(() => null);
      });

      const batchResults = await Promise.all(batchPromises);
      shows.push(...batchResults);

      if (needsApiDelay && i + batchSize < watchList.length) {
        await new Promise(r => setTimeout(r, 250));
      }
    }

    // Filter out failed searches and attach sheet column category
    globalShowsData = shows.filter(s => s !== null).map(s => {
      const titleLower = (s.name || '').toLowerCase();
      s.sheetCategory = sheetCategoryMap[titleLower] || s.sheetCategory || 'current';
      return s;
    });

    // 3. Setup Desktop Tabs & Fixed Mobile Bottom Tab Bar
    document.querySelectorAll('.tab-btn, .mobile-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        if (targetTab) switchTab(targetTab);
      });
    });

    // Delegated click listener for Calendar / Grid cards, Watch toggles & Quiet-day toggles
    const calendarContainer = document.getElementById('calendar-container');
    if (calendarContainer) {
      calendarContainer.addEventListener('click', (e) => {
        const watchBtn = e.target.closest('[data-action="toggle-watched"]');
        if (watchBtn) {
          e.stopPropagation();
          const sId = watchBtn.getAttribute('data-show-id');
          const season = Number(watchBtn.getAttribute('data-season'));
          const ep = Number(watchBtn.getAttribute('data-episode'));
          if (sId && !isNaN(season) && !isNaN(ep)) {
            toggleWatchedEpisode(sId, season, ep);
          }
          return;
        }

        const quietToggle = e.target.closest('[data-action="toggle-quiet-days"]');
        if (quietToggle) {
          showQuietDays = !showQuietDays;
          renderView();
          return;
        }

        const cardEl = e.target.closest('[data-action="open-drawer"]');
        if (cardEl) {
          const sId = cardEl.getAttribute('data-show-id');
          const seasonAttr = cardEl.getAttribute('data-season');
          const epAttr = cardEl.getAttribute('data-episode');
          const season = seasonAttr !== null && seasonAttr !== '' ? Number(seasonAttr) : null;
          const ep = epAttr !== null && epAttr !== '' ? Number(epAttr) : null;
          if (sId) openDetailDrawer(sId, season, ep);
        }
      });
    }

    // Setup Episode / Show Detail Drawer events
    const drawerBackdrop = document.getElementById('detail-drawer-backdrop');
    const drawerContent = document.getElementById('detail-drawer-content');
    if (drawerBackdrop) {
      drawerBackdrop.addEventListener('click', (e) => {
        if (e.target === drawerBackdrop) closeDetailDrawer();
      });
    }
    if (drawerContent) {
      drawerContent.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="close-drawer"]')) {
          closeDetailDrawer();
          return;
        }
        const watchBtn = e.target.closest('[data-action="toggle-watched"]');
        if (watchBtn) {
          e.stopPropagation();
          const sId = watchBtn.getAttribute('data-show-id');
          const season = Number(watchBtn.getAttribute('data-season'));
          const ep = Number(watchBtn.getAttribute('data-episode'));
          if (sId && !isNaN(season) && !isNaN(ep)) {
            toggleWatchedEpisode(sId, season, ep);
          }
          return;
        }
        const bulkBtn = e.target.closest('[data-action="mark-season-watched"]');
        if (bulkBtn) {
          const sId = bulkBtn.getAttribute('data-show-id');
          const season = Number(bulkBtn.getAttribute('data-season'));
          handleToggleSeasonWatched(sId, season);
          return;
        }
        const removeBtn = e.target.closest('[data-action="remove-show"]');
        if (removeBtn) {
          const sId = removeBtn.getAttribute('data-show-id');
          handleRemoveShow(sId);
        }
      });
    }

    // Setup Search & Sort
    const searchInputEl = document.getElementById('search-input');
    const searchClearBtn = document.getElementById('search-clear-btn');
    if (searchInputEl) {
      searchInputEl.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase();
        if (searchClearBtn) {
          searchClearBtn.classList.toggle('hidden', searchInputEl.value.length === 0);
        }
        renderView();
      });
    }
    if (searchClearBtn && searchInputEl) {
      searchClearBtn.addEventListener('click', () => {
        searchInputEl.value = '';
        searchQuery = '';
        searchClearBtn.classList.add('hidden');
        renderView();
        searchInputEl.focus();
      });
    }

    const sortSelect = document.getElementById('sort-select');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        currentSort = e.target.value;
        renderView();
      });
    }

    // Setup Schedule Scope Switcher (1 Week / 2 Weeks / Month)
    const scopeBtns = document.querySelectorAll('.scope-btn');
    scopeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        scopeBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentScope = btn.getAttribute('data-scope');
        currentOffset = 0;
        renderView();
      });
    });

    // Setup Date Navigation (Prev, Next, Today)
    const prevBtn = document.getElementById('schedule-prev-btn');
    const nextBtn = document.getElementById('schedule-next-btn');
    const todayBtn = document.getElementById('schedule-today-btn');

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        currentOffset--;
        renderView();
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        currentOffset++;
        renderView();
      });
    }
    if (todayBtn) {
      todayBtn.addEventListener('click', () => {
        currentOffset = 0;
        renderView();
      });
    }

    // 4. Render Initial View & Live Count Badges
    renderView();

    // 5. Version Check & Stale-Tab Auto-Reload Watcher
    checkAppVersion(true);
    setInterval(() => checkAppVersion(false), 5 * 60 * 1000);
    window.addEventListener('focus', () => checkAppVersion(false));
    document.addEventListener('visibilitychange', () => {
      checkAppVersion(false);
    });

    // 6. Setup Admin Modal & Firebase Google Auth
    const adminModal = document.getElementById('admin-modal');
    const adminToggleBtn = document.getElementById('admin-toggle-btn');
    const adminCloseBtn = document.getElementById('admin-close-btn');
    if (adminToggleBtn && adminModal) {
      adminToggleBtn.addEventListener('click', () => {
        adminModal.classList.remove('hidden');
      });
    }
    if (adminCloseBtn && adminModal) {
      adminCloseBtn.addEventListener('click', () => {
        adminModal.classList.add('hidden');
      });
    }
    if (adminModal) {
      adminModal.addEventListener('click', (e) => {
        if (e.target === adminModal) {
          adminModal.classList.add('hidden');
        }
      });
    }

    const googleSignInBtn = document.getElementById('google-signin-btn');
    const authStatusMsg = document.getElementById('auth-status-msg');
    if (googleSignInBtn) {
      googleSignInBtn.addEventListener('click', async () => {
        try {
          googleSignInBtn.disabled = true;
          if (authStatusMsg) {
            authStatusMsg.textContent = 'Opening Google Sign-In...';
            authStatusMsg.className = 'auth-status-msg info';
          }
          await signInWithPopup(auth, provider);
        } catch (err) {
          console.error("Google Auth error:", err);
          if (authStatusMsg) {
            if (err.code === 'auth/unauthorized-domain') {
              authStatusMsg.innerHTML = `Domain not authorized. Add <strong>${escapeHtml(window.location.hostname)}</strong> in Firebase Console &rarr; Auth &rarr; Settings &rarr; Authorized domains.`;
            } else if (err.code === 'auth/popup-closed-by-user') {
              authStatusMsg.textContent = 'Sign-in cancelled.';
            } else {
              authStatusMsg.textContent = err.message || 'Failed to sign in with Google.';
            }
            authStatusMsg.className = 'auth-status-msg error';
            authStatusMsg.classList.remove('hidden');
          }
        } finally {
          googleSignInBtn.disabled = false;
        }
      });
    }

    const signoutBtn = document.getElementById('admin-signout-btn');
    if (signoutBtn) {
      signoutBtn.addEventListener('click', async () => {
        try {
          await signOut(auth);
        } catch (err) {
          console.error("Signout error:", err);
        }
      });
    }

    onAuthStateChanged(auth, (user) => {
      currentUser = user;
      isAdminUser = isAuthorizedAdmin(user);
      updateAdminAuthUI(user);
      if (activeDrawerContext) {
        openDetailDrawer(activeDrawerContext.showId, activeDrawerContext.season, activeDrawerContext.episode);
      }
    });

    // Setup Sync Buttons inside Admin Modal
    const syncBtn = document.getElementById('sync-btn');
    if (syncBtn) syncBtn.addEventListener('click', handleSync);
    const pullSheetBtn = document.getElementById('pull-sheet-btn');
    if (pullSheetBtn) pullSheetBtn.addEventListener('click', handlePullFromSheet);
    const clearCacheBtn = document.getElementById('clear-cache-btn');
    if (clearCacheBtn) {
      clearCacheBtn.addEventListener('click', () => {
        Object.keys(localStorage).forEach(k => {
          if (k.startsWith('tmdb_cache_') || k.startsWith('tvmaze_') || k === 'tvshows_watchlist_cache') {
            localStorage.removeItem(k);
          }
        });
        showToast('🔄 API cache cleared! Reloading fresh show schedules...');
        setTimeout(() => window.location.reload(), 600);
      });
    }

    // 7. Setup Add Show Modal & Live TMDB Search
    const addShowModal = document.getElementById('add-show-modal');
    const addShowNavBtn = document.getElementById('add-show-nav-btn');
    const addShowCloseBtn = document.getElementById('add-show-close-btn');
    const addShowInput = document.getElementById('add-show-input');
    const addShowClearBtn = document.getElementById('add-show-clear-btn');
    const addShowStatus = document.getElementById('add-show-status');
    const addShowResults = document.getElementById('add-show-results');

    if (addShowNavBtn && addShowModal) {
      addShowNavBtn.addEventListener('click', () => {
        addShowModal.classList.remove('hidden');
        if (addShowInput) addShowInput.focus();
      });
    }
    if (addShowCloseBtn && addShowModal) {
      addShowCloseBtn.addEventListener('click', () => {
        addShowModal.classList.add('hidden');
      });
    }
    if (addShowModal) {
      addShowModal.addEventListener('click', (e) => {
        if (e.target === addShowModal) addShowModal.classList.add('hidden');
      });
    }

    // Global Escape key handler for modals and slide-over drawer
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (addShowModal) addShowModal.classList.add('hidden');
        if (adminModal) adminModal.classList.add('hidden');
        closeDetailDrawer();
      }
    });

    let searchDebounceTimer = null;
    if (addShowInput) {
      addShowInput.addEventListener('input', (e) => {
        const query = e.target.value.trim();
        if (addShowClearBtn) {
          addShowClearBtn.classList.toggle('hidden', query.length === 0);
        }

        clearTimeout(searchDebounceTimer);
        if (query.length < 2) {
          if (addShowResults) {
            addShowResults.innerHTML = `
              <div class="add-show-placeholder">
                <span class="placeholder-icon">📺</span>
                <p>Type a show title above to search TMDB</p>
              </div>
            `;
          }
          if (addShowStatus) addShowStatus.classList.add('hidden');
          return;
        }

        if (addShowStatus) addShowStatus.classList.remove('hidden');
        searchDebounceTimer = setTimeout(async () => {
          await executeTmdbSearch(query);
        }, 300);
      });
    }

    if (addShowClearBtn && addShowInput) {
      addShowClearBtn.addEventListener('click', () => {
        addShowInput.value = '';
        addShowClearBtn.classList.add('hidden');
        if (addShowResults) {
          addShowResults.innerHTML = `
            <div class="add-show-placeholder">
              <span class="placeholder-icon">📺</span>
              <p>Type a show title above to search TMDB</p>
            </div>
          `;
        }
        if (addShowStatus) addShowStatus.classList.add('hidden');
        addShowInput.focus();
      });
    }
  } catch (err) {
    const container = document.getElementById('calendar-container');
    if (container) {
      container.innerHTML = `<div class="error-state"><h3>Oops!</h3><p>${escapeHtml(err && err.message ? err.message : 'Unexpected error loading schedule.')}</p></div>`;
    }
  }
}

function updateAdminAuthUI(user) {
  const loggedOutView = document.getElementById('admin-logged-out');
  const loggedInView = document.getElementById('admin-logged-in');
  const userPhoto = document.getElementById('admin-user-photo');
  const userName = document.getElementById('admin-user-name');
  const userEmail = document.getElementById('admin-user-email');
  const verifiedBadge = document.getElementById('admin-verified-badge');
  const unauthNotice = document.getElementById('admin-unauth-notice');
  const adminActionsSection = document.getElementById('admin-actions-section');
  const authStatusMsg = document.getElementById('auth-status-msg');

  if (user) {
    const allowed = isAuthorizedAdmin(user);
    if (loggedOutView) loggedOutView.classList.add('hidden');
    if (loggedInView) loggedInView.classList.remove('hidden');
    if (userPhoto) userPhoto.src = user.photoURL || PLACEHOLDER_AVATAR;
    if (userName) userName.textContent = user.displayName || (allowed ? 'Administrator' : 'Signed-In User');
    if (userEmail) userEmail.textContent = user.email || '';

    if (verifiedBadge) {
      if (allowed) {
        verifiedBadge.textContent = '✓ Verified Admin';
        verifiedBadge.classList.remove('unverified-badge');
      } else {
        verifiedBadge.textContent = '⛔ Read-Only';
        verifiedBadge.classList.add('unverified-badge');
      }
    }
    if (unauthNotice) {
      unauthNotice.classList.toggle('hidden', allowed);
    }
    if (adminActionsSection) {
      adminActionsSection.classList.toggle('hidden', !allowed);
    }
    if (authStatusMsg) {
      authStatusMsg.textContent = '';
      authStatusMsg.className = 'auth-status-msg hidden';
    }
  } else {
    if (loggedOutView) loggedOutView.classList.remove('hidden');
    if (loggedInView) loggedInView.classList.add('hidden');
  }
}

async function executeTmdbSearch(query) {
  const addShowStatus = document.getElementById('add-show-status');
  const addShowResults = document.getElementById('add-show-results');

  try {
    const res = await fetch(`${TMDB_BASE}/search/tv?api_key=${TMDB_KEY}&query=${encodeURIComponent(query)}`);
    const data = await res.json();
    if (addShowStatus) addShowStatus.classList.add('hidden');

    if (!data.results || data.results.length === 0) {
      if (addShowResults) {
        addShowResults.innerHTML = `
          <div class="add-show-placeholder">
            <span class="placeholder-icon">🔍</span>
            <p>No TV shows found matching "<strong>${escapeHtml(query)}</strong>"</p>
          </div>
        `;
      }
      return;
    }

    let html = '';
    data.results.slice(0, 10).forEach(show => {
      const isAlreadyAdded = globalShowsData.some(s => (s.id && s.id === show.id) || s.name.toLowerCase() === (show.name || '').toLowerCase());
      const posterUrl = show.poster_path ? `${IMAGE_BASE}${show.poster_path}` : PLACEHOLDER_POSTER;
      const year = show.first_air_date ? show.first_air_date.split('-')[0] : '';
      const country = show.origin_country && show.origin_country.length > 0 ? show.origin_country.join(', ') : '';
      const rating = show.vote_average ? show.vote_average.toFixed(1) : null;
      const overview = show.overview ? show.overview : 'No description available.';

      html += `
        <div class="search-result-card" data-show-id="${escapeHtml(show.id)}">
          <img src="${posterUrl}" alt="${escapeHtml(show.name)}" class="search-result-poster" loading="lazy">
          <div class="search-result-info">
            <div class="search-result-header">
              <h3 class="search-result-title">${escapeHtml(show.name)} ${year ? `<span class="search-result-year">(${escapeHtml(year)})</span>` : ''}</h3>
              <div class="search-result-meta">
                ${rating ? `<span class="meta-rating">★ ${escapeHtml(rating)}</span>` : ''}
                ${country ? `<span class="meta-country">${escapeHtml(country)}</span>` : ''}
              </div>
            </div>
            <p class="search-result-overview">${escapeHtml(overview)}</p>
          </div>
          <div class="search-result-action">
            <button class="add-show-action-btn ${isAlreadyAdded ? 'added' : ''}" ${isAlreadyAdded ? 'disabled' : ''}>
              ${isAlreadyAdded ? '✓ In Watchlist' : '+ Add'}
            </button>
          </div>
        </div>
      `;
    });

    if (addShowResults) {
      addShowResults.innerHTML = html;
      const cards = addShowResults.querySelectorAll('.search-result-card');
      cards.forEach((card, idx) => {
        const showItem = data.results[idx];
        const btn = card.querySelector('.add-show-action-btn');
        if (btn && !btn.disabled) {
          btn.addEventListener('click', () => {
            handleAddShow(showItem, btn);
          });
        }
      });
    }
  } catch (err) {
    if (addShowStatus) addShowStatus.classList.add('hidden');
    if (addShowResults) {
      addShowResults.innerHTML = `<div class="add-show-placeholder"><p>Error searching shows. Please try again.</p></div>`;
    }
  }
}

async function handleAddShow(showItem, btnEl) {
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Adding...';
  }

  try {
    const cacheKey = `tmdb_cache_${showItem.name}`;
    const fullShowData = await fetchShowData(showItem.name, cacheKey, showItem.id, 'current');
    if (!fullShowData) throw new Error('Could not retrieve show details from TMDB.');

    if (!globalWatchList.includes(showItem.name)) {
      globalWatchList.push(showItem.name);
    }
    fullShowData.sheetCategory = 'current';
    sheetCategoryMap[showItem.name.toLowerCase()] = 'current';
    const existingIndex = globalShowsData.findIndex(s => (s.id && s.id === showItem.id) || s.name.toLowerCase() === showItem.name.toLowerCase());
    if (existingIndex >= 0) {
      globalShowsData[existingIndex] = fullShowData;
    } else {
      globalShowsData.push(fullShowData);
    }

    localStorage.removeItem('tvshows_watchlist_cache');

    let cloudSynced = false;
    if (isAdminUser) {
      try {
        await syncWatchlistToFirebase();
        cloudSynced = true;
      } catch (e) {
        showToast(e.message || 'Cloud sync rejected by server.', 'error');
      }
      syncWatchlistToSheet(false).catch(e => {
        console.warn('Background sheet sync notice:', e);
      });
    }

    renderView();

    if (cloudSynced) {
      showToast(`✨ Added "${showItem.name}" and synced to cloud!`);
    } else if (!isAdminUser) {
      showToast(`Added "${showItem.name}" locally. Sign in as admin to sync to cloud.`, 'info');
    }

    if (btnEl) {
      btnEl.textContent = '✓ Added';
      btnEl.classList.add('added');
    }
  } catch (err) {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = '+ Add';
    }
    showToast(`Failed to add show: ${err.message}`, 'error');
  }
}

async function handleRemoveShow(showId) {
  if (!isAdminUser) {
    showToast('Authorized admin sign-in required to remove shows.', 'error');
    return;
  }
  const idx = globalShowsData.findIndex(s => String(s.id) === String(showId));
  if (idx < 0) return;

  const target = globalShowsData[idx];
  if (!window.confirm(`Remove "${target.name}" from your watchlist?`)) return;

  globalShowsData.splice(idx, 1);
  globalWatchList = globalWatchList.filter(t => t.toLowerCase() !== target.name.toLowerCase());
  delete sheetCategoryMap[target.name.toLowerCase()];
  try { localStorage.removeItem(`tmdb_cache_${target.name}`); } catch (e) {}
  localStorage.removeItem('tvshows_watchlist_cache');

  closeDetailDrawer();
  renderView();

  try {
    await syncWatchlistToFirebase();
    syncWatchlistToSheet(false).catch(() => {});
    showToast(`Removed "${target.name}" from watchlist.`);
  } catch (err) {
    showToast(`Removed locally, but cloud sync failed: ${err.message}`, 'error');
  }
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const safeType = type === 'error' ? 'error' : (type === 'info' ? 'info' : 'success');
  const icon = safeType === 'error' ? '⚠️' : (safeType === 'info' ? 'ℹ️' : '✨');
  const toast = document.createElement('div');
  toast.className = `toast-item toast-${safeType}`;
  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <span class="toast-msg">${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 400);
  }, 3500);
}

async function syncWatchlistToFirebase() {
  if (!isAuthorizedAdmin(currentUser)) {
    throw new Error('Authorized admin sign-in required for cloud writes.');
  }

  const idToken = await getAdminIdToken();
  if (!idToken) {
    throw new Error('Could not verify Firebase admin session. Please sign in again.');
  }

  const current = [];
  const hiatus = [];
  const cancelled = [];

  globalShowsData.forEach(show => {
    const cat = sheetCategoryMap[show.name.toLowerCase()] || show.sheetCategory;
    const smart = getSmartStatus(show);

    if (smart.type === 'airing' || smart.type === 'returns-soon' || smart.type === 'active-season') {
      current.push(show.name);
    } else if (cat === 'cancelled' || smart.type === 'ended') {
      cancelled.push(show.name);
    } else if (cat === 'current') {
      current.push(show.name);
    } else {
      hiatus.push(show.name);
    }
  });

  const payload = {
    current,
    hiatus,
    cancelled,
    updatedAt: Date.now()
  };

  const authedUrl = `${FIREBASE_WATCHLIST_URL}?auth=${encodeURIComponent(idToken)}`;
  const response = await fetch(authedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload)
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('Cloud write rejected (HTTP ' + response.status + ': unauthorized or read-only RTDB rules).');
  }
  if (!response.ok) {
    throw new Error(`Firebase RTDB sync failed (HTTP ${response.status}).`);
  }

  safeLocalStorageSet('tvshows_watchlist_cache', JSON.stringify({
    timestamp: Date.now(),
    source: 'firebase',
    data: payload
  }));

  return payload;
}

async function handlePullFromSheet() {
  if (!isAuthorizedAdmin(currentUser)) {
    showToast('Authorized admin sign-in required to pull & overwrite cloud watchlist.', 'error');
    return;
  }

  const idToken = await getAdminIdToken();
  if (!idToken) {
    showToast('Unable to obtain Firebase ID token. Please sign in again.', 'error');
    return;
  }

  const btn = document.getElementById('pull-sheet-btn');
  if (btn) {
    btn.classList.add('loading');
    btn.innerHTML = `<span class="sync-icon">⟳</span> Pulling from Sheet...`;
  }

  try {
    const res = await fetch(SHEET_URL);
    const json = await res.json();
    if (json.error) throw new Error(json.error);

    const current = [];
    const hiatus = [];
    const cancelled = [];
    if (json.data && json.data.length > 0 && json.data[0][0] === "Current") {
      for (let i = 1; i < json.data.length; i++) {
        const row = json.data[i];
        if (row[0] && row[0].trim()) current.push(row[0].trim());
        if (row[1] && row[1].trim()) hiatus.push(row[1].trim());
        if (row[2] && row[2].trim()) cancelled.push(row[2].trim());
      }
    }

    const payload = { current, hiatus, cancelled, updatedAt: Date.now() };
    const authedUrl = `${FIREBASE_WATCHLIST_URL}?auth=${encodeURIComponent(idToken)}`;
    const putRes = await fetch(authedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload)
    });
    if (putRes.status === 401 || putRes.status === 403) {
      throw new Error(`Firebase write rejected (HTTP ${putRes.status}).`);
    }
    if (!putRes.ok) throw new Error(`Firebase update failed (HTTP ${putRes.status}).`);

    localStorage.removeItem('tvshows_watchlist_cache');
    showToast("✨ Successfully updated watchlist from Google Sheet!");

    if (btn) {
      btn.innerHTML = `<span>✓</span> Updated from Sheet!`;
      setTimeout(() => {
        btn.classList.remove('loading');
        btn.innerHTML = `<span class="sync-icon">⬇</span> Pull Latest from Google Sheet`;
      }, 3000);
    }

    setTimeout(() => {
      window.location.reload();
    }, 1200);
  } catch (err) {
    if (btn) {
      btn.classList.remove('loading');
      btn.innerHTML = `<span class="sync-icon">⬇</span> Pull Latest from Google Sheet`;
    }
    showToast(`Failed to pull from sheet: ${err.message}`, 'error');
  }
}

async function handleSync() {
  if (!isAuthorizedAdmin(currentUser)) {
    showToast("Authorized admin Google sign-in required.", 'error');
    return;
  }
  await syncWatchlistToSheet(true);
}

async function syncWatchlistToSheet(showButtonFeedback = true) {
  if (!isAuthorizedAdmin(currentUser)) {
    if (showButtonFeedback) showToast("Authorized admin sign-in required.", 'error');
    return false;
  }

  const idToken = await getAdminIdToken();
  if (!idToken) {
    if (showButtonFeedback) showToast("Unable to verify admin ID token. Sign in again.", 'error');
    return false;
  }

  const btn = document.getElementById('sync-btn');
  if (showButtonFeedback && btn) {
    btn.classList.add('loading');
    btn.innerHTML = `<span class="sync-icon">⟳</span> Organizing...`;
  }

  try {
    // 1. Sync to Firebase RTDB with ID token
    await syncWatchlistToFirebase();

    const current = [];
    const hiatus = [];
    const cancelled = [];

    globalShowsData.forEach(show => {
      const cat = sheetCategoryMap[show.name.toLowerCase()] || show.sheetCategory;
      const smart = getSmartStatus(show);

      if (smart.type === 'airing' || smart.type === 'returns-soon' || smart.type === 'active-season') {
        current.push(show.name);
      } else if (cat === 'cancelled' || smart.type === 'ended') {
        cancelled.push(show.name);
      } else if (cat === 'current') {
        current.push(show.name);
      } else {
        hiatus.push(show.name);
      }
    });

    const maxLen = Math.max(current.length, hiatus.length, cancelled.length);
    const rows = [["Current", "Hiatus", "Cancelled / Ended"]];

    for (let i = 0; i < maxLen; i++) {
      rows.push([
        current[i] || "",
        hiatus[i] || "",
        cancelled[i] || ""
      ]);
    }

    // Send ID token cleanly inside POST body (GAS no-cors strips custom Authorization headers)
    await fetch(SHEET_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        idToken,
        adminEmail: currentUser.email,
        data: rows
      })
    });

    localStorage.removeItem('tvshows_watchlist_cache');

    if (showButtonFeedback && btn) {
      btn.innerHTML = `<span>✓</span> Cloud &amp; Sheet Synced!`;
      showToast('✨ Cloud watchlist and Google Sheet synced!');
      setTimeout(() => {
        btn.classList.remove('loading');
        btn.innerHTML = `<span class="sync-icon">⟳</span> Sync &amp; Organize Spreadsheet`;
      }, 3000);
    }
    return true;
  } catch (err) {
    if (showButtonFeedback) {
      showToast(`Sync failed: ${err.message}`, 'error');
      if (btn) {
        btn.classList.remove('loading');
        btn.innerHTML = `<span class="sync-icon">⟳</span> Sync &amp; Organize Spreadsheet`;
      }
    }
    throw err;
  }
}

async function fetchShowData(query, cacheKey, explicitId = null, sheetCategory = 'current') {
  try {
    let showId = explicitId;

    if (!showId) {
      const searchRes = await fetch(`${TMDB_BASE}/search/tv?api_key=${TMDB_KEY}&query=${encodeURIComponent(query)}`);
      if (!searchRes.ok) return null;
      const searchData = await searchRes.json();

      if (!searchData.results || searchData.results.length === 0) return null;

      let bestMatch = searchData.results[0];
      const usMatch = searchData.results.find(r => r.origin_country && r.origin_country.includes('US'));
      if (usMatch) {
        if (usMatch.name.toLowerCase() === query.toLowerCase() || usMatch.name.toLowerCase() === bestMatch.name.toLowerCase()) {
          bestMatch = usMatch;
        }
      }
      showId = bestMatch.id;
    }

    const detailRes = await fetch(`${TMDB_BASE}/tv/${showId}?api_key=${TMDB_KEY}&append_to_response=external_ids`);
    if (!detailRes.ok) return null;
    const showData = await detailRes.json();

    const rawStatus = (showData.status || '').toLowerCase();
    const isEndedOrArchived = sheetCategory === 'cancelled' || rawStatus === 'ended' || rawStatus === 'canceled';

    showData.current_season_episodes = [];

    // Skip expensive season & TVmaze calls completely for ended/archived shows!
    if (!isEndedOrArchived) {
      const seasonsToFetch = new Set();
      if (showData.next_episode_to_air && showData.next_episode_to_air.season_number) {
        seasonsToFetch.add(showData.next_episode_to_air.season_number);
      }
      if (showData.last_episode_to_air && showData.last_episode_to_air.season_number) {
        seasonsToFetch.add(showData.last_episode_to_air.season_number);
      }
      if (Array.isArray(showData.seasons) && showData.seasons.length > 0) {
        const regSeasons = showData.seasons.filter(s => s.season_number > 0);
        if (regSeasons.length > 0) {
          seasonsToFetch.add(regSeasons[regSeasons.length - 1].season_number);
        }
        const todayMidnight = getLocalMidnight();
        showData.seasons.forEach(s => {
          if (s.season_number > 0 && s.air_date) {
            const sDate = parseAirDateLocal(s.air_date);
            if (sDate) {
              const diffDays = Math.round((sDate - todayMidnight) / (1000 * 60 * 60 * 24));
              if (diffDays >= -14 && diffDays <= 90) {
                seasonsToFetch.add(s.season_number);
              }
            }
          }
        });
      }

      for (const seasonNum of seasonsToFetch) {
        try {
          const seasonRes = await fetch(`${TMDB_BASE}/tv/${showId}/season/${seasonNum}?api_key=${TMDB_KEY}`);
          if (seasonRes.ok) {
            const seasonData = await seasonRes.json();
            if (Array.isArray(seasonData.episodes)) {
              seasonData.episodes.forEach(ep => {
                if (!showData.current_season_episodes.some(e => e.id === ep.id)) {
                  showData.current_season_episodes.push(ep);
                }
              });
            }
          }
        } catch (seasonErr) {
          // Graceful fallback
        }
      }

      // Throttled TVmaze enrichment ONLY for active / non-ended shows
      try {
        const tvmData = await fetchTVmazeShowData(query, showData.external_ids);
        if (tvmData) {
          mergeTVmazeData(showData, tvmData);
        }
      } catch (tvmErr) {
        // Non-blocking TVmaze enhancement
      }
    }

    const slimmed = slimShowData(showData, isEndedOrArchived);

    // Save slimmed show (~90% smaller) with automatic LRU eviction on QuotaExceededError
    safeLocalStorageSet(cacheKey, JSON.stringify({
      cacheVersion: CACHE_VERSION,
      cachedAt: slimmed.cachedAt,
      data: slimmed
    }));

    return slimmed;
  } catch (e) {
    return null;
  }
}

/**
 * Fetches TVmaze show metadata & recent/upcoming episodes via shared rate-limited queue.
 */
async function fetchTVmazeShowData(query, externalIds) {
  let tvmJson = null;

  if (externalIds && externalIds.tvdb_id) {
    const matched = await fetchTVmazeJson(`${TVMAZE_BASE}/lookup/shows?thetvdb=${encodeURIComponent(externalIds.tvdb_id)}`);
    if (matched && matched.id) {
      tvmJson = await fetchTVmazeJson(`${TVMAZE_BASE}/shows/${matched.id}?embed[]=nextepisode&embed[]=episodes`);
    }
  }

  if (!tvmJson && externalIds && externalIds.imdb_id) {
    const matched = await fetchTVmazeJson(`${TVMAZE_BASE}/lookup/shows?imdb=${encodeURIComponent(externalIds.imdb_id)}`);
    if (matched && matched.id) {
      tvmJson = await fetchTVmazeJson(`${TVMAZE_BASE}/shows/${matched.id}?embed[]=nextepisode&embed[]=episodes`);
    }
  }

  if (!tvmJson) {
    tvmJson = await fetchTVmazeJson(`${TVMAZE_BASE}/singlesearch/shows?q=${encodeURIComponent(query)}&embed[]=nextepisode&embed[]=episodes`);
  }

  if (!tvmJson) return null;

  const cutoffDate = getLocalMidnight();
  cutoffDate.setDate(cutoffDate.getDate() - 45);
  const cutoffStr = getLocalDateStr(cutoffDate);
  const todayStr = getLocalDateStr();

  const allEps = (tvmJson._embedded && Array.isArray(tvmJson._embedded.episodes)) ? tvmJson._embedded.episodes : [];
  const recentOrFutureEps = allEps
    .filter(ep => ep.airdate && ep.airdate >= cutoffStr)
    .map(ep => ({
      id: ep.id,
      season: ep.season,
      number: ep.number,
      name: ep.name,
      airdate: ep.airdate,
      runtime: ep.runtime || null
    }));

  const nextEpRaw = tvmJson._embedded && tvmJson._embedded.nextepisode ? tvmJson._embedded.nextepisode : null;
  const pastEps = allEps.filter(ep => ep.airdate && ep.airdate <= todayStr);
  const lastEpRaw = pastEps.length > 0 ? pastEps[pastEps.length - 1] : null;
  const networkName = (tvmJson.network && tvmJson.network.name) || (tvmJson.webChannel && tvmJson.webChannel.name) || '';

  return {
    id: tvmJson.id,
    name: tvmJson.name,
    status: tvmJson.status,
    ended: tvmJson.ended,
    network: networkName,
    nextEpisode: nextEpRaw && nextEpRaw.airdate ? {
      id: nextEpRaw.id,
      season: nextEpRaw.season,
      number: nextEpRaw.number,
      name: nextEpRaw.name,
      airdate: nextEpRaw.airdate,
      runtime: nextEpRaw.runtime || null
    } : null,
    lastEpisode: lastEpRaw && lastEpRaw.airdate ? {
      id: lastEpRaw.id,
      season: lastEpRaw.season,
      number: lastEpRaw.number,
      name: lastEpRaw.name,
      airdate: lastEpRaw.airdate,
      runtime: lastEpRaw.runtime || null
    } : null,
    episodes: recentOrFutureEps
  };
}

function mergeTVmazeData(showData, tvmData) {
  showData.tvmaze = tvmData;
  if (!Array.isArray(showData.current_season_episodes)) {
    showData.current_season_episodes = [];
  }

  if (tvmData.nextEpisode && tvmData.nextEpisode.airdate) {
    const tmdbNextAir = showData.next_episode_to_air && showData.next_episode_to_air.air_date;
    if (!tmdbNextAir) {
      showData.next_episode_to_air = {
        season_number: tvmData.nextEpisode.season,
        episode_number: tvmData.nextEpisode.number,
        name: tvmData.nextEpisode.name || 'TBA',
        air_date: tvmData.nextEpisode.airdate,
        runtime: tvmData.nextEpisode.runtime || null
      };
    }
  }

  if (tvmData.lastEpisode && tvmData.lastEpisode.airdate) {
    const tmdbLastAir = showData.last_episode_to_air && showData.last_episode_to_air.air_date;
    if (!tmdbLastAir || tvmData.lastEpisode.airdate > tmdbLastAir) {
      showData.last_episode_to_air = {
        season_number: tvmData.lastEpisode.season,
        episode_number: tvmData.lastEpisode.number,
        name: tvmData.lastEpisode.name || 'TBA',
        air_date: tvmData.lastEpisode.airdate,
        runtime: tvmData.lastEpisode.runtime || null
      };
    }
  }

  if (Array.isArray(tvmData.episodes)) {
    tvmData.episodes.forEach(ep => {
      const exists = showData.current_season_episodes.some(
        e => (e.season_number === ep.season && e.episode_number === ep.number) || e.air_date === ep.airdate
      );
      if (!exists) {
        showData.current_season_episodes.push({
          id: `tvm-${ep.id}`,
          season_number: ep.season,
          episode_number: ep.number,
          name: ep.name || 'TBA',
          air_date: ep.airdate,
          runtime: ep.runtime || null,
          episode_type: ep.number === 1 ? 'premiere' : 'standard'
        });
      }
    });
  }
}

function renderLoading(message) {
  const container = document.getElementById('calendar-container');
  if (!container) return;
  container.innerHTML = `
    <div id="loading" class="loading-state">
      <div class="spinner"></div>
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

// Single Source of Truth for Disjoint Category Partition (Current + Hiatus + Archive === Total Shows)
function getShowsForTab(tabName, applySearch = false) {
  let list = [];
  if (tabName === 'current') {
    list = globalShowsData.filter(s => {
      const smart = getSmartStatus(s);
      if (s.sheetCategory === 'current') return smart.type !== 'ended';
      return smart.type === 'airing' || smart.type === 'returns-soon' || smart.type === 'active-season';
    });
  } else if (tabName === 'hiatus') {
    list = globalShowsData.filter(s => {
      const smart = getSmartStatus(s);
      if (s.sheetCategory === 'cancelled') return false;
      if (s.sheetCategory === 'current') return false;
      if (smart.type === 'ended') return false;
      if (smart.type === 'airing' || smart.type === 'returns-soon' || smart.type === 'active-season') return false;
      return true;
    });
  } else if (tabName === 'cancelled') {
    list = globalShowsData.filter(s => {
      const smart = getSmartStatus(s);
      if (smart.type === 'airing' || smart.type === 'returns-soon' || smart.type === 'active-season') return false;
      return s.sheetCategory === 'cancelled' || smart.type === 'ended';
    });
  }

  if (applySearch && searchQuery) {
    list = list.filter(s => (s.name || '').toLowerCase().includes(searchQuery));
  }
  return list;
}

function countThisWeekEpisodes() {
  const today = new Date();
  const currentDay = today.getDay();
  const diffToMonday = today.getDate() - currentDay + (currentDay === 0 ? -6 : 1);
  const startOfWeek = new Date(today.getFullYear(), today.getMonth(), diffToMonday, 0, 0, 0, 0);
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  endOfWeek.setHours(23, 59, 59, 999);

  let count = 0;
  globalShowsData.forEach(show => {
    const smart = getSmartStatus(show);
    if (smart.type === 'ended') return;
    count += getShowEpisodesInRange(show, startOfWeek, endOfWeek).length;
  });
  return count;
}

function updateTabCountBadges(explicitScheduleCount = null) {
  const counts = {
    schedule: explicitScheduleCount !== null ? explicitScheduleCount : countThisWeekEpisodes(),
    current: getShowsForTab('current', false).length,
    hiatus: getShowsForTab('hiatus', false).length,
    cancelled: getShowsForTab('cancelled', false).length
  };

  Object.entries(counts).forEach(([tab, num]) => {
    document.querySelectorAll(`[data-count-tab="${tab}"]`).forEach(badge => {
      badge.textContent = String(num);
    });
  });
}

function renderView() {
  const container = document.getElementById('calendar-container');
  if (!container) return;
  container.innerHTML = '';

  const sortContainer = document.getElementById('sort-container');
  const scheduleControls = document.getElementById('schedule-controls');
  const categoryInfo = document.getElementById('category-info');

  if (currentTab === 'schedule') {
    if (sortContainer) sortContainer.classList.add('hidden');
    if (categoryInfo) categoryInfo.classList.add('hidden');
    if (scheduleControls) scheduleControls.classList.remove('hidden');
    const epCount = renderCalendarView(container);
    updateTabCountBadges(epCount);
  } else {
    if (sortContainer) sortContainer.classList.remove('hidden');
    if (categoryInfo) categoryInfo.classList.remove('hidden');
    if (scheduleControls) scheduleControls.classList.add('hidden');
    renderGridView(container);
    updateTabCountBadges(null);
  }
}

// Smart Status Engine using Local Timezone Dates
function getSmartStatus(show) {
  const rawStatus = (show.status || '').toLowerCase();
  const tvmStatus = show.tvmaze && show.tvmaze.status ? show.tvmaze.status.toLowerCase() : '';
  const todayMidnight = getLocalMidnight();
  const todayStr = getLocalDateStr(todayMidnight);

  let lastDate = null;
  if (show.last_episode_to_air && show.last_episode_to_air.air_date) {
    lastDate = parseAirDateLocal(show.last_episode_to_air.air_date);
  }

  // 1. Dual-Source Protection
  const hasUpcomingEp = (show.next_episode_to_air && show.next_episode_to_air.air_date && show.next_episode_to_air.air_date >= todayStr) ||
    (Array.isArray(show.current_season_episodes) && show.current_season_episodes.some(e => e.air_date && e.air_date >= todayStr));
  const isProtectedRunning = (tvmStatus === 'running' || hasUpcomingEp) && (rawStatus === 'ended' || rawStatus === 'canceled');

  // 2. Officially Canceled or Ended
  if (!isProtectedRunning && (rawStatus === 'canceled' || rawStatus === 'ended' || tvmStatus === 'ended')) {
    const endYear = show.last_air_date ? show.last_air_date.slice(0, 4) : (show.tvmaze && show.tvmaze.ended ? show.tvmaze.ended.slice(0, 4) : '');
    return {
      type: 'ended',
      label: rawStatus === 'canceled' ? 'Cancelled' : 'Ended',
      badgeClass: 'badge-status-ended',
      detail: endYear ? `Ended in ${endYear}` : 'Series concluded'
    };
  }

  // Find next episode date
  let nextDate = null;
  let nextEp = show.next_episode_to_air;
  if (nextEp && nextEp.air_date) {
    nextDate = parseAirDateLocal(nextEp.air_date);
  } else if (Array.isArray(show.current_season_episodes)) {
    const upcoming = show.current_season_episodes
      .filter(e => e.air_date && e.air_date >= todayStr)
      .sort((a, b) => a.air_date.localeCompare(b.air_date));
    if (upcoming.length > 0) {
      nextDate = parseAirDateLocal(upcoming[0].air_date);
      nextEp = upcoming[0];
    }
  }

  if (!nextDate && Array.isArray(show.seasons)) {
    const upcomingSeasons = show.seasons
      .filter(s => s.season_number > 0 && s.air_date && s.air_date >= todayStr)
      .sort((a, b) => a.air_date.localeCompare(b.air_date));
    if (upcomingSeasons.length > 0) {
      nextDate = parseAirDateLocal(upcomingSeasons[0].air_date);
      nextEp = {
        season_number: upcomingSeasons[0].season_number,
        episode_number: 1,
        name: `${upcomingSeasons[0].name || ('Season ' + upcomingSeasons[0].season_number)} Premiere`,
        air_date: upcomingSeasons[0].air_date
      };
    }
  }

  // 3. Airing Now / Returns Soon
  if (nextDate) {
    const diffDays = Math.round((nextDate - todayMidnight) / (1000 * 60 * 60 * 24));
    if (diffDays >= -1 && diffDays <= 7) {
      let detailMsg = 'Current season in progress';
      if (diffDays === 0) detailMsg = 'New Episode Today';
      else if (diffDays === -1) detailMsg = 'Aired Yesterday';
      else if (diffDays === 1) detailMsg = 'New Episode Tomorrow';
      else if (diffDays > 1) detailMsg = `Next in ${diffDays} days`;
      return {
        type: 'airing',
        label: 'Airing Now',
        badgeClass: 'badge-status-airing',
        detail: detailMsg
      };
    } else if (diffDays > 7 && diffDays <= 90) {
      const monthDay = nextDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const label = nextEp && nextEp.episode_number === 1
        ? `S${nextEp.season_number} Premiere ${monthDay}`
        : `Returns ${monthDay}`;
      return {
        type: 'returns-soon',
        label,
        badgeClass: 'badge-status-returns-soon',
        detail: `Air date: ${monthDay}`
      };
    }
  }

  // 4. Aired within last 7 days
  if (lastDate) {
    const daysSince = Math.round((todayMidnight - lastDate) / (1000 * 60 * 60 * 24));
    if (daysSince >= 0 && daysSince <= 7) {
      return {
        type: 'airing',
        label: 'Airing Now',
        badgeClass: 'badge-status-airing',
        detail: daysSince === 0 ? 'New Episode Today' : (daysSince === 1 ? 'Aired Yesterday' : `Aired ${daysSince} days ago`)
      };
    }
  }

  // 5. In-Season Premiere (within last 45 days, Ep 1-4)
  if (lastDate && (rawStatus === 'returning series' || isProtectedRunning)) {
    const daysSince = Math.round((todayMidnight - lastDate) / (1000 * 60 * 60 * 24));
    const lastEpNum = (show.last_episode_to_air && show.last_episode_to_air.episode_number) || 1;
    const lastSeasonNum = (show.last_episode_to_air && show.last_episode_to_air.season_number) || 1;

    if (daysSince <= 45 && lastEpNum <= 4) {
      return {
        type: 'active-season',
        label: 'Active Season',
        badgeClass: 'badge-status-airing',
        detail: `Season ${lastSeasonNum} in progress`
      };
    }
  }

  // 6. In Production / Planned
  if (rawStatus === 'in production' || rawStatus === 'planned') {
    return {
      type: 'in-production',
      label: 'In Production',
      badgeClass: 'badge-status-production',
      detail: 'Next season announced'
    };
  }

  // 7. User's Current Shows
  if (show.sheetCategory === 'current') {
    if (lastDate) {
      const daysSince = Math.round((todayMidnight - lastDate) / (1000 * 60 * 60 * 24));
      if (daysSince <= 60) {
        return {
          type: 'active-season',
          label: 'Active Season',
          badgeClass: 'badge-status-airing',
          detail: 'Season in progress'
        };
      }
    }
    return {
      type: 'current',
      label: 'Current Show',
      badgeClass: 'badge-status-production',
      detail: 'Tracked in Current'
    };
  }

  // 8. 2-Year Inactivity Expiration
  if (!isProtectedRunning && lastDate && !nextDate) {
    const daysSince = Math.round((todayMidnight - lastDate) / (1000 * 60 * 60 * 24));
    if (daysSince > 730) {
      const endYear = show.last_air_date ? show.last_air_date.slice(0, 4) : lastDate.getFullYear();
      return {
        type: 'ended',
        label: 'Presumed Ended',
        badgeClass: 'badge-status-ended',
        detail: `Dormant >2 years (Ended ${endYear})`
      };
    }
  }

  // 9. TVmaze "To Be Determined"
  if (tvmStatus === 'to be determined') {
    const lastSeason = show.last_episode_to_air && show.last_episode_to_air.season_number
      ? `Season ${show.last_episode_to_air.season_number}`
      : (show.number_of_seasons ? `Season ${show.number_of_seasons}` : 'Season');
    return {
      type: 'awaiting-renewal',
      label: 'Awaiting Renewal',
      badgeClass: 'badge-status-awaiting',
      detail: `${lastSeason} ended · Decision pending`
    };
  }

  // 10. Default: On Hiatus
  const lastSeason = show.last_episode_to_air && show.last_episode_to_air.season_number
    ? `Season ${show.last_episode_to_air.season_number}`
    : (show.number_of_seasons ? `Season ${show.number_of_seasons}` : 'Season');
  return {
    type: 'hiatus',
    label: 'On Hiatus',
    badgeClass: 'badge-status-hiatus',
    detail: `${lastSeason} ended`
  };
}

function renderGridView(container) {
  const filteredShows = getShowsForTab(currentTab, true);

  const categoryTitles = {
    'current': 'Current Shows',
    'hiatus': 'On Hiatus',
    'cancelled': 'Archived Shows'
  };

  const catTitleEl = document.getElementById('category-title');
  const catCountEl = document.getElementById('category-count');
  if (catTitleEl) catTitleEl.textContent = categoryTitles[currentTab] || 'Shows';
  if (catCountEl) catCountEl.textContent = `${filteredShows.length} show${filteredShows.length === 1 ? '' : 's'}`;

  if (currentSort === 'alpha') {
    filteredShows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  } else if (currentSort === 'date') {
    filteredShows.sort((a, b) => {
      const dateA = a.next_episode_to_air && a.next_episode_to_air.air_date ? parseAirDateLocal(a.next_episode_to_air.air_date) : new Date(2099, 0, 1);
      const dateB = b.next_episode_to_air && b.next_episode_to_air.air_date ? parseAirDateLocal(b.next_episode_to_air.air_date) : new Date(2099, 0, 1);
      return dateA - dateB;
    });
  } else if (currentSort === 'popularity') {
    filteredShows.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  }

  if (filteredShows.length === 0) {
    container.innerHTML = `<div class="no-shows" style="text-align:center; padding: 50px;">No shows in this category.</div>`;
    return;
  }

  let html = `<div class="shows-grid">`;
  filteredShows.forEach(show => {
    const posterUrl = show.poster_path ? `${IMAGE_BASE}${show.poster_path}` : PLACEHOLDER_POSTER;
    const smart = getSmartStatus(show);
    const safeName = escapeHtml(show.name);
    const safeLabel = escapeHtml(smart.label);
    const safeDetail = escapeHtml(smart.detail);
    html += `
      <div class="shows-grid-card" data-action="open-drawer" data-show-id="${escapeHtml(show.id)}" tabindex="0" role="button">
        <img src="${posterUrl}" alt="${safeName}" class="shows-grid-img" loading="lazy">
        <div class="shows-grid-info">
          <h3 class="shows-grid-title" title="${safeName}">${safeName}</h3>
          <div class="smart-badge-wrap">
            <span class="smart-status-badge ${escapeHtml(smart.badgeClass)}">${safeLabel}</span>
          </div>
          <div class="shows-grid-detail" title="${safeDetail}">${safeDetail}</div>
        </div>
      </div>
    `;
  });
  html += `</div>`;
  container.innerHTML = html;
}

function getShowEpisodesInRange(show, startDate, endDate) {
  const episodes = [];
  const addedKeys = new Set();

  const addEpIfInRange = (ep) => {
    if (!ep || !ep.air_date) return;
    const key = `S${ep.season_number}E${ep.episode_number}-${ep.air_date}`;
    if (addedKeys.has(key)) return;

    const epDate = parseAirDateLocal(ep.air_date);
    if (epDate && epDate >= startDate && epDate <= endDate) {
      addedKeys.add(key);
      episodes.push({
        show,
        episode: ep,
        dateObj: epDate
      });
    }
  };

  if (Array.isArray(show.current_season_episodes) && show.current_season_episodes.length > 0) {
    show.current_season_episodes.forEach(addEpIfInRange);
  }
  if (show.next_episode_to_air) addEpIfInRange(show.next_episode_to_air);
  if (show.last_episode_to_air) addEpIfInRange(show.last_episode_to_air);

  if (Array.isArray(show.seasons)) {
    show.seasons.forEach(s => {
      if (s.season_number > 0 && s.air_date) {
        const hasEp = Array.isArray(show.current_season_episodes) && show.current_season_episodes.some(e => e.season_number === s.season_number);
        if (!hasEp) {
          addEpIfInRange({
            season_number: s.season_number,
            episode_number: 1,
            name: `${s.name || ('Season ' + s.season_number)} Premiere`,
            air_date: s.air_date,
            episode_type: 'premiere'
          });
        }
      }
    });
  }

  return episodes;
}

function getUpcomingEpisodesPreview(afterDate, limit = 3) {
  const upcoming = [];
  const seen = new Set();
  const afterMidnight = getLocalMidnight(afterDate);

  globalShowsData.forEach(show => {
    if (searchQuery && !(show.name || '').toLowerCase().includes(searchQuery)) return;
    const smart = getSmartStatus(show);
    if (smart.type === 'ended') return;

    const candidates = [];
    if (show.next_episode_to_air) candidates.push(show.next_episode_to_air);
    if (Array.isArray(show.current_season_episodes)) candidates.push(...show.current_season_episodes);

    candidates.forEach(ep => {
      if (!ep || !ep.air_date) return;
      const d = parseAirDateLocal(ep.air_date);
      if (!d || d <= afterMidnight) return;
      const key = `${show.id}-S${ep.season_number}E${ep.episode_number}`;
      if (seen.has(key)) return;
      seen.add(key);
      upcoming.push({ show, episode: ep, dateObj: d });
    });
  });

  upcoming.sort((a, b) => a.dateObj - b.dateObj);
  return upcoming.slice(0, limit);
}

function renderWeekDaysBlock(days, endOfWeekDate) {
  const activeDays = days.filter(d => d.shows.length > 0);
  const quietDays = days.filter(d => d.shows.length === 0);

  // Quiet week: zero episodes scheduled across all 7 days
  if (activeDays.length === 0 && !showQuietDays) {
    const nextUp = getUpcomingEpisodesPreview(endOfWeekDate, 3);
    let nextUpHtml = '';
    if (nextUp.length > 0) {
      nextUpHtml = `
        <div class="next-up-strip">
          <div class="next-up-heading">Next Up After This Week</div>
          <div class="next-up-grid">
            ${nextUp.map(item => {
              const posterUrl = item.show.poster_path ? `${IMAGE_BASE}${item.show.poster_path}` : PLACEHOLDER_POSTER;
              const epCode = `S${String(item.episode.season_number).padStart(2, '0')}E${String(item.episode.episode_number).padStart(2, '0')}`;
              const dateLabel = item.dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
              return `
                <div class="next-up-card" data-action="open-drawer" data-show-id="${escapeHtml(item.show.id)}" data-season="${Number(item.episode.season_number)}" data-episode="${Number(item.episode.episode_number)}">
                  <img src="${posterUrl}" alt="${escapeHtml(item.show.name)}" class="next-up-poster" loading="lazy">
                  <div class="next-up-meta">
                    <div class="next-up-show">${escapeHtml(item.show.name)}</div>
                    <div class="next-up-ep">${escapeHtml(epCode)} · ${escapeHtml(item.episode.name || 'TBA')}</div>
                    <div class="next-up-date">${escapeHtml(dateLabel)}</div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    return `
      <div class="quiet-week-banner">
        <div class="quiet-week-title">🌙 Quiet Week — Nothing Scheduled</div>
        <div class="quiet-week-sub">All 7 days in this range are free of new episodes.</div>
        ${nextUpHtml}
        <button class="quiet-toggle-btn" data-action="toggle-quiet-days">Show empty 7-day grid</button>
      </div>
    `;
  }

  const daysToRender = showQuietDays ? days : activeDays;
  const gridClass = (!showQuietDays && activeDays.length < 7) ? 'calendar-grid compact-active-grid' : 'calendar-grid';

  let html = `<div class="${gridClass}">`;
  daysToRender.forEach(day => {
    day.shows.sort((a, b) => a.dateObj - b.dateObj);
    const showsHtml = renderDayCardsHtml(day.shows);
    html += `
      <div class="day-col ${day.isToday ? 'current-day-col' : ''}">
        <div class="day-header ${day.isToday ? 'today-highlight' : ''}">
          <h2>${escapeHtml(day.name)}${day.isToday ? '<span class="today-pill-tag">Today</span>' : ''}</h2>
          <span class="day-date">${escapeHtml(day.dateString)}</span>
        </div>
        <div class="day-content">
          ${showsHtml}
        </div>
      </div>
    `;
  });
  html += `</div>`;

  // Compact Quiet Days Summary Strip
  if (quietDays.length > 0) {
    const chipsHtml = quietDays.map(d => {
      const shortDay = d.name.slice(0, 3);
      return `<span class="quiet-day-chip ${d.isToday ? 'quiet-day-today' : ''}">${escapeHtml(shortDay)} ${escapeHtml(d.dateString)}${d.isToday ? ' (Today)' : ''}</span>`;
    }).join('');
    html += `
      <div class="quiet-days-strip">
        <div class="quiet-days-chips">
          <span class="quiet-days-label">🌙 Quiet days (${quietDays.length}):</span>
          ${chipsHtml}
        </div>
        <button class="quiet-toggle-btn" data-action="toggle-quiet-days">
          ${showQuietDays ? 'Collapse quiet days' : 'Show all 7 days'}
        </button>
      </div>
    `;
  }

  return html;
}

function renderCalendarView(container) {
  const today = new Date();
  if (currentScope === 'month') {
    return renderMonthView(container, today);
  } else if (currentScope === '2week') {
    return render2WeekView(container, today);
  } else {
    return render1WeekView(container, today);
  }
}

// 1-Week Schedule Renderer
function render1WeekView(container, today) {
  const currentDay = today.getDay();
  const diffToMonday = today.getDate() - currentDay + (currentDay === 0 ? -6 : 1) + (currentOffset * 7);

  const startOfWeek = new Date(today.getFullYear(), today.getMonth(), diffToMonday, 0, 0, 0, 0);
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  endOfWeek.setHours(23, 59, 59, 999);

  const rangeLabel = document.getElementById('schedule-range-label');
  if (rangeLabel) {
    const startStr = startOfWeek.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const endStr = endOfWeek.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: startOfWeek.getFullYear() !== endOfWeek.getFullYear() ? 'numeric' : undefined });
    rangeLabel.textContent = currentOffset === 0
      ? `This Week (${startStr} – ${endStr})`
      : `${startStr} – ${endStr}`;
  }

  const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const dayIds = [1, 2, 3, 4, 5, 6, 0];
  const days = dayNames.map((name, idx) => {
    const columnDate = new Date(startOfWeek);
    columnDate.setDate(startOfWeek.getDate() + idx);
    return {
      name,
      id: dayIds[idx],
      dateObj: columnDate,
      dateString: columnDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      isToday: columnDate.toDateString() === today.toDateString(),
      shows: []
    };
  });

  let totalMatched = 0;
  globalShowsData.forEach(show => {
    if (searchQuery && !(show.name || '').toLowerCase().includes(searchQuery)) return;
    const smart = getSmartStatus(show);
    if (smart.type === 'ended') return;

    const matchedEps = getShowEpisodesInRange(show, startOfWeek, endOfWeek);
    matchedEps.forEach(item => {
      const dayOfWeek = item.dateObj.getDay();
      const targetDay = days.find(d => d.id === dayOfWeek);
      if (targetDay) {
        targetDay.shows.push(item);
        totalMatched++;
      }
    });
  });

  container.innerHTML = renderWeekDaysBlock(days, endOfWeek);
  return totalMatched;
}

// 2-Week Schedule Renderer
function render2WeekView(container, today) {
  const currentDay = today.getDay();
  const diffToMonday = today.getDate() - currentDay + (currentDay === 0 ? -6 : 1) + (currentOffset * 14);

  const startOf2Weeks = new Date(today.getFullYear(), today.getMonth(), diffToMonday, 0, 0, 0, 0);
  const endOf2Weeks = new Date(startOf2Weeks);
  endOf2Weeks.setDate(startOf2Weeks.getDate() + 13);
  endOf2Weeks.setHours(23, 59, 59, 999);

  const rangeLabel = document.getElementById('schedule-range-label');
  if (rangeLabel) {
    const startStr = startOf2Weeks.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const endStr = endOf2Weeks.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    rangeLabel.textContent = currentOffset === 0
      ? `2 Weeks (${startStr} – ${endStr})`
      : `${startStr} – ${endStr}`;
  }

  const weeks = [
    { name: 'Week 1', startOffset: 0, days: [] },
    { name: 'Week 2', startOffset: 7, days: [] }
  ];

  const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  weeks.forEach(w => {
    const weekStart = new Date(startOf2Weeks);
    weekStart.setDate(weekStart.getDate() + w.startOffset);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);
    weekEnd.setHours(23, 59, 59, 999);

    w.startDate = weekStart;
    w.endDate = weekEnd;
    w.days = dayNames.map((name, idx) => {
      const dayDate = new Date(weekStart);
      dayDate.setDate(weekStart.getDate() + idx);
      return {
        name,
        dateObj: dayDate,
        dateString: dayDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        isToday: dayDate.toDateString() === today.toDateString(),
        shows: []
      };
    });
  });

  let totalMatched = 0;
  globalShowsData.forEach(show => {
    if (searchQuery && !(show.name || '').toLowerCase().includes(searchQuery)) return;
    const smart = getSmartStatus(show);
    if (smart.type === 'ended') return;

    const matchedEps = getShowEpisodesInRange(show, startOf2Weeks, endOf2Weeks);
    matchedEps.forEach(item => {
      const itemDateStr = item.dateObj.toDateString();
      weeks.forEach(w => {
        const targetDay = w.days.find(d => d.dateObj.toDateString() === itemDateStr);
        if (targetDay) {
          targetDay.shows.push(item);
          totalMatched++;
        }
      });
    });
  });

  let html = `<div class="two-week-container">`;
  weeks.forEach(w => {
    const wStartStr = w.startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const wEndStr = w.endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    html += `
      <div class="week-section">
        <div class="week-row-header">
          <span class="week-title">${escapeHtml(w.name)}:</span>
          <span class="week-range">${escapeHtml(wStartStr)} – ${escapeHtml(wEndStr)}</span>
        </div>
        ${renderWeekDaysBlock(w.days, w.endDate)}
      </div>
    `;
  });
  html += `</div>`;
  container.innerHTML = html;
  return totalMatched;
}

// Helper to render standard poster cards for a day column (zero inline onclick)
function renderDayCardsHtml(showsList) {
  if (!showsList || showsList.length === 0) {
    return `<div class="no-shows">Nothing scheduled</div>`;
  }

  let showsHtml = '';
  showsList.forEach(item => {
    const showId = item.show.id || item.show.tmdb_id;
    const posterUrl = item.show.backdrop_path
      ? `${IMAGE_BASE}${item.show.backdrop_path}`
      : (item.show.poster_path ? `${IMAGE_BASE}${item.show.poster_path}` : PLACEHOLDER_BACKDROP);
    const epStr = `S${String(item.episode.season_number).padStart(2, '0')} E${String(item.episode.episode_number).padStart(2, '0')}`;
    const dateStr = item.dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    const isPremiere = item.episode.episode_number === 1;
    const isFinale = item.episode.episode_type === 'finale';

    let badgeHtml = '';
    if (isPremiere) {
      badgeHtml = `<div class="badge-soon">Season Premiere</div>`;
    } else if (isFinale) {
      badgeHtml = `<div class="badge-soon" style="background: #f59e0b; box-shadow: 0 2px 8px rgba(245, 158, 11, 0.5);">Season Finale</div>`;
    }

    const epKey = `${showId}-S${item.episode.season_number}E${item.episode.episode_number}`;
    const isWatched = !!watchedHistory[epKey];
    const safeName = escapeHtml(item.show.name);

    showsHtml += `
      <div class="poster-card ${badgeHtml ? 'airing-soon' : ''} ${isWatched ? 'watched-card' : ''}"
           data-action="open-drawer"
           data-show-id="${escapeHtml(showId)}"
           data-season="${Number(item.episode.season_number)}"
           data-episode="${Number(item.episode.episode_number)}">
        <div class="poster-img-container">
          <img src="${posterUrl}" alt="${safeName}" class="poster-img" loading="lazy">
          ${badgeHtml}
        </div>
        <div class="poster-info">
          <h3 class="poster-title" title="${safeName}">${safeName}</h3>
          <div class="poster-meta">
            <span class="ep-badge">${escapeHtml(epStr)}</span>
            <span class="ep-date">${escapeHtml(dateStr)}</span>
            <button class="watch-btn ${isWatched ? 'watched-btn-active' : ''}"
                    data-action="toggle-watched"
                    data-show-id="${escapeHtml(showId)}"
                    data-season="${Number(item.episode.season_number)}"
                    data-episode="${Number(item.episode.episode_number)}"
                    title="${isWatched ? 'Mark unwatched' : 'Mark watched'}"
                    aria-label="${isWatched ? 'Mark unwatched' : 'Mark watched'}">
              ${isWatched ? '✔' : '○'}
            </button>
          </div>
        </div>
      </div>
    `;
  });
  return showsHtml;
}

// Monthly Calendar Grid Renderer
function renderMonthView(container, today) {
  const targetMonth = new Date(today.getFullYear(), today.getMonth() + currentOffset, 1);
  const year = targetMonth.getFullYear();
  const month = targetMonth.getMonth();

  const firstDayOfMonth = new Date(year, month, 1);
  const lastDayOfMonth = new Date(year, month + 1, 0, 23, 59, 59, 999);

  const rangeLabel = document.getElementById('schedule-range-label');
  if (rangeLabel) {
    rangeLabel.textContent = firstDayOfMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  const firstDayWeekday = firstDayOfMonth.getDay();
  const startOffset = firstDayWeekday === 0 ? 6 : firstDayWeekday - 1;
  const gridStart = new Date(year, month, 1 - startOffset, 0, 0, 0, 0);

  const lastDayWeekday = lastDayOfMonth.getDay();
  const endOffset = lastDayWeekday === 0 ? 0 : 7 - lastDayWeekday;
  const gridEnd = new Date(year, month + 1, 0 + endOffset, 23, 59, 59, 999);

  const calendarCells = [];
  const curr = new Date(gridStart);
  while (curr <= gridEnd) {
    calendarCells.push({
      dateObj: new Date(curr),
      dayNumber: curr.getDate(),
      isCurrentMonth: curr.getMonth() === month,
      isToday: curr.toDateString() === today.toDateString(),
      shows: []
    });
    curr.setDate(curr.getDate() + 1);
  }

  let totalMatched = 0;
  globalShowsData.forEach(show => {
    if (searchQuery && !(show.name || '').toLowerCase().includes(searchQuery)) return;
    const smart = getSmartStatus(show);
    if (smart.type === 'ended') return;

    const matchedEps = getShowEpisodesInRange(show, gridStart, gridEnd);
    matchedEps.forEach(item => {
      const itemDateStr = item.dateObj.toDateString();
      const targetCell = calendarCells.find(c => c.dateObj.toDateString() === itemDateStr);
      if (targetCell) {
        targetCell.shows.push(item);
        if (targetCell.isCurrentMonth) totalMatched++;
      }
    });
  });

  const weekdayHeaders = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  let html = `
    <div class="month-calendar-view">
      <div class="month-grid-header">
        ${weekdayHeaders.map(w => `<div class="month-weekday-title">${w}</div>`).join('')}
      </div>
      <div class="month-grid">
  `;

  calendarCells.forEach(cell => {
    cell.shows.sort((a, b) => a.dateObj - b.dateObj);

    let showsHtml = '';
    cell.shows.forEach(item => {
      const showId = item.show.id || item.show.tmdb_id;
      const posterUrl = item.show.poster_path
        ? `${IMAGE_BASE}${item.show.poster_path}`
        : (item.show.backdrop_path ? `${IMAGE_BASE}${item.show.backdrop_path}` : PLACEHOLDER_POSTER);
      const epStr = `S${item.episode.season_number}E${item.episode.episode_number}`;
      const isPremiere = item.episode.episode_number === 1;
      const isFinale = item.episode.episode_type === 'finale';

      let badgeHtml = '';
      if (isPremiere) badgeHtml = `<span class="badge-mini-premiere">Premiere</span>`;
      else if (isFinale) badgeHtml = `<span class="badge-mini-finale">Finale</span>`;

      const epKey = `${showId}-S${item.episode.season_number}E${item.episode.episode_number}`;
      const isWatched = !!watchedHistory[epKey];
      const safeName = escapeHtml(item.show.name);

      showsHtml += `
        <div class="month-show-card ${isWatched ? 'watched-card' : ''}"
             title="${safeName} - ${escapeHtml(epStr)}"
             data-action="open-drawer"
             data-show-id="${escapeHtml(showId)}"
             data-season="${Number(item.episode.season_number)}"
             data-episode="${Number(item.episode.episode_number)}">
          <img src="${posterUrl}" alt="${safeName}" class="month-show-img" loading="lazy">
          <div class="month-show-details">
            <span class="month-show-title">${safeName}</span>
            <div class="month-show-sub">
              <span class="month-ep-badge">${escapeHtml(epStr)}</span>
              ${badgeHtml}
            </div>
          </div>
          <button class="watch-btn-mini ${isWatched ? 'watched-active' : ''}"
                  data-action="toggle-watched"
                  data-show-id="${escapeHtml(showId)}"
                  data-season="${Number(item.episode.season_number)}"
                  data-episode="${Number(item.episode.episode_number)}"
                  title="${isWatched ? 'Watched' : 'Mark Watched'}"
                  aria-label="${isWatched ? 'Mark unwatched' : 'Mark watched'}">
            ${isWatched ? '✔' : '○'}
          </button>
        </div>
      `;
    });

    html += `
      <div class="month-day-cell ${cell.isCurrentMonth ? '' : 'other-month'} ${cell.isToday ? 'month-today' : ''}">
        <div class="month-day-header">
          <span class="month-day-num ${cell.isToday ? 'today-badge' : ''}">${cell.dayNumber}</span>
        </div>
        <div class="month-day-events">
          ${showsHtml}
        </div>
      </div>
    `;
  });

  html += `
      </div>
    </div>
  `;

  container.innerHTML = html;
  return totalMatched;
}

// =========================================================================
// EPISODE / SHOW DETAIL SLIDE-OVER DRAWER
// =========================================================================

function openDetailDrawer(showId, focusSeason = null, focusEpisode = null) {
  const show = globalShowsData.find(s => String(s.id) === String(showId));
  if (!show) return;

  activeDrawerContext = { showId: show.id, season: focusSeason, episode: focusEpisode };

  const backdrop = document.getElementById('detail-drawer-backdrop');
  const content = document.getElementById('detail-drawer-content');
  if (!backdrop || !content) return;

  const smart = getSmartStatus(show);
  const heroImg = show.backdrop_path
    ? `${IMAGE_BASE}${show.backdrop_path}`
    : (show.poster_path ? `${IMAGE_BASE}${show.poster_path}` : PLACEHOLDER_BACKDROP);

  // Determine spotlight episode (explicitly clicked episode, else next upcoming, else last aired)
  let spotlightEp = null;
  if (focusSeason !== null && focusEpisode !== null) {
    if (Array.isArray(show.current_season_episodes)) {
      spotlightEp = show.current_season_episodes.find(
        e => Number(e.season_number) === Number(focusSeason) && Number(e.episode_number) === Number(focusEpisode)
      );
    }
    if (!spotlightEp && show.next_episode_to_air &&
        Number(show.next_episode_to_air.season_number) === Number(focusSeason) &&
        Number(show.next_episode_to_air.episode_number) === Number(focusEpisode)) {
      spotlightEp = show.next_episode_to_air;
    }
    if (!spotlightEp && show.last_episode_to_air &&
        Number(show.last_episode_to_air.season_number) === Number(focusSeason) &&
        Number(show.last_episode_to_air.episode_number) === Number(focusEpisode)) {
      spotlightEp = show.last_episode_to_air;
    }
  }
  if (!spotlightEp) {
    spotlightEp = show.next_episode_to_air || show.last_episode_to_air || null;
  }

  const year = show.first_air_date ? show.first_air_date.slice(0, 4) : '';
  const runtime = (spotlightEp && spotlightEp.runtime) || show.episode_run_time;
  const genresHtml = Array.isArray(show.genres) && show.genres.length > 0
    ? show.genres.map(g => `<span class="drawer-pill">${escapeHtml(g)}</span>`).join('')
    : '';

  let spotlightHtml = '';
  if (spotlightEp && spotlightEp.air_date) {
    const epCode = `S${String(spotlightEp.season_number).padStart(2, '0')}E${String(spotlightEp.episode_number).padStart(2, '0')}`;
    const epDateObj = parseAirDateLocal(spotlightEp.air_date);
    const epDateStr = epDateObj
      ? epDateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
      : spotlightEp.air_date;
    const todayMidnight = getLocalMidnight();
    let countdownText = '';
    if (epDateObj) {
      const diff = Math.round((epDateObj - todayMidnight) / (1000 * 60 * 60 * 24));
      if (diff === 0) countdownText = ' · Airs Today';
      else if (diff === 1) countdownText = ' · Airs Tomorrow';
      else if (diff > 1) countdownText = ` · In ${diff} days`;
    }
    const epKey = `${show.id}-S${spotlightEp.season_number}E${spotlightEp.episode_number}`;
    const isWatched = !!watchedHistory[epKey];

    spotlightHtml = `
      <div class="drawer-episode-spotlight">
        <div class="drawer-ep-top">
          <span class="drawer-ep-code">${escapeHtml(epCode)}</span>
          <span class="drawer-ep-date">${escapeHtml(epDateStr)}${escapeHtml(countdownText)}</span>
        </div>
        <div class="drawer-ep-title">${escapeHtml(spotlightEp.name || 'Episode TBA')}</div>
        ${spotlightEp.overview ? `<p class="drawer-ep-overview">${escapeHtml(spotlightEp.overview)}</p>` : ''}
        <button class="drawer-watch-cta ${isWatched ? 'watched-active' : ''}"
                data-action="toggle-watched"
                data-show-id="${escapeHtml(show.id)}"
                data-season="${Number(spotlightEp.season_number)}"
                data-episode="${Number(spotlightEp.episode_number)}">
          ${isWatched ? '✔ Watched' : '○ Mark Episode Watched'}
        </button>
      </div>
    `;
  }

  // Season Episodes List + Bulk Season Watch Toggle
  let episodesSectionHtml = '';
  const seasonEps = Array.isArray(show.current_season_episodes) ? show.current_season_episodes : [];
  if (seasonEps.length > 0) {
    const activeSeasonNum = (spotlightEp && spotlightEp.season_number) || seasonEps[seasonEps.length - 1].season_number;
    const epsInSeason = seasonEps
      .filter(e => Number(e.season_number) === Number(activeSeasonNum))
      .sort((a, b) => Number(a.episode_number) - Number(b.episode_number));

    if (epsInSeason.length > 0) {
      const allWatched = epsInSeason.every(ep => !!watchedHistory[`${show.id}-S${ep.season_number}E${ep.episode_number}`]);
      const rowsHtml = epsInSeason.map(ep => {
        const epKey = `${show.id}-S${ep.season_number}E${ep.episode_number}`;
        const isWatched = !!watchedHistory[epKey];
        const code = `S${String(ep.season_number).padStart(2, '0')}E${String(ep.episode_number).padStart(2, '0')}`;
        const dObj = parseAirDateLocal(ep.air_date);
        const dLabel = dObj ? dObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : (ep.air_date || 'TBA');
        return `
          <div class="drawer-ep-row ${isWatched ? 'watched-row' : ''}">
            <button class="watch-btn ${isWatched ? 'watched-btn-active' : ''}"
                    data-action="toggle-watched"
                    data-show-id="${escapeHtml(show.id)}"
                    data-season="${Number(ep.season_number)}"
                    data-episode="${Number(ep.episode_number)}"
                    title="${isWatched ? 'Mark unwatched' : 'Mark watched'}">
              ${isWatched ? '✔' : '○'}
            </button>
            <div class="drawer-ep-row-info">
              <div class="drawer-ep-row-title">${escapeHtml(code)} · ${escapeHtml(ep.name || 'TBA')}</div>
              <div class="drawer-ep-row-sub">${escapeHtml(dLabel)}${ep.runtime ? ` · ${escapeHtml(ep.runtime)}m` : ''}</div>
            </div>
          </div>
        `;
      }).join('');

      episodesSectionHtml = `
        <div>
          <div class="drawer-section-title">
            <span>Season ${escapeHtml(activeSeasonNum)} Episodes (${epsInSeason.length})</span>
            <button class="drawer-bulk-btn"
                    data-action="mark-season-watched"
                    data-show-id="${escapeHtml(show.id)}"
                    data-season="${Number(activeSeasonNum)}">
              ${allWatched ? 'Unmark Season' : 'Mark Season Watched'}
            </button>
          </div>
          <div class="drawer-episodes-list">${rowsHtml}</div>
        </div>
      `;
    }
  }

  const adminRemoveHtml = isAdminUser
    ? `
      <div class="drawer-admin-danger">
        <button class="drawer-remove-btn" data-action="remove-show" data-show-id="${escapeHtml(show.id)}">
          🗑️ Remove Show from Watchlist
        </button>
      </div>
    `
    : '';

  content.innerHTML = `
    <div class="drawer-hero">
      <img src="${heroImg}" alt="${escapeHtml(show.name)}" class="drawer-hero-img">
      <div class="drawer-hero-gradient"></div>
      <button class="drawer-close-btn" data-action="close-drawer" aria-label="Close drawer">×</button>
      <div class="drawer-hero-overlay">
        <h2 id="drawer-show-title" class="drawer-show-title">${escapeHtml(show.name)}</h2>
        <div class="drawer-meta-pills">
          <span class="smart-status-badge ${escapeHtml(smart.badgeClass)}">${escapeHtml(smart.label)}</span>
          ${show.network ? `<span class="drawer-pill drawer-pill-network">${escapeHtml(show.network)}</span>` : ''}
          ${show.vote_average ? `<span class="drawer-pill drawer-pill-rating">★ ${escapeHtml(show.vote_average)}</span>` : ''}
          ${runtime ? `<span class="drawer-pill">${escapeHtml(runtime)} min</span>` : ''}
          ${year ? `<span class="drawer-pill">${escapeHtml(year)}</span>` : ''}
          ${genresHtml}
        </div>
      </div>
    </div>
    <div class="drawer-body">
      ${spotlightHtml}
      <div>
        <div class="drawer-section-title"><span>Overview</span><span>${escapeHtml(smart.detail)}</span></div>
        <p class="drawer-synopsis">${escapeHtml(show.overview || 'No synopsis available for this series.')}</p>
      </div>
      ${episodesSectionHtml}
      ${adminRemoveHtml}
    </div>
  `;

  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
}

function closeDetailDrawer() {
  const backdrop = document.getElementById('detail-drawer-backdrop');
  if (backdrop) {
    backdrop.classList.add('hidden');
    backdrop.setAttribute('aria-hidden', 'true');
  }
  activeDrawerContext = null;
}

function handleToggleSeasonWatched(showId, seasonNum) {
  const show = globalShowsData.find(s => String(s.id) === String(showId));
  if (!show || !Array.isArray(show.current_season_episodes)) return;

  const epsInSeason = show.current_season_episodes.filter(e => Number(e.season_number) === Number(seasonNum));
  if (epsInSeason.length === 0) return;

  const allWatched = epsInSeason.every(ep => !!watchedHistory[`${show.id}-S${ep.season_number}E${ep.episode_number}`]);
  epsInSeason.forEach(ep => {
    const key = `${show.id}-S${ep.season_number}E${ep.episode_number}`;
    if (allWatched) {
      delete watchedHistory[key];
    } else {
      watchedHistory[key] = true;
    }
  });

  safeLocalStorageSet('tvshows-watched', JSON.stringify(watchedHistory));
  renderView();
  openDetailDrawer(show.id, activeDrawerContext ? activeDrawerContext.season : null, activeDrawerContext ? activeDrawerContext.episode : null);
  showToast(allWatched ? `Unmarked Season ${seasonNum} episodes.` : `Marked Season ${seasonNum} as watched!`);
}

// ==========================================================================
// PWA Install App Prompt, iOS Safari Guide & Service Worker (v1.9.1)
// ==========================================================================
let deferredInstallPrompt = null;

function isStandaloneMode() {
  return (
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = String(navigator.userAgent || '');
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios|opios/i.test(ua);
  return isIos && isSafari;
}

function initPwaInstall() {
  const installBtn = document.getElementById('installAppBtn');
  const iosDialog = document.getElementById('iosInstallDialog');

  if (iosDialog) {
    iosDialog.addEventListener('close', () => {
      iosDialog.returnValue = '';
    });

    // Light-dismiss fallback for browsers without closedBy (e.g. iOS Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutsideDialog = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      iosDialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutsideDialog(e, iosDialog);
      });
      iosDialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutsideDialog(e, iosDialog)) {
          iosDialog.close();
        }
      });
    }
  }

  if (installBtn) {
    if (isStandaloneMode()) {
      installBtn.hidden = true;
    } else if (isIosSafari()) {
      installBtn.hidden = false;
    }

    installBtn.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        try {
          await promptEvent.prompt();
          const choice = await promptEvent.userChoice;
          installBtn.hidden = true;
          if (choice && choice.outcome === 'accepted') {
            showToast('TV Show Tracker installed!');
          }
        } catch (err) {
          installBtn.hidden = true;
          console.warn('Install prompt notice:', err);
        }
        return;
      }

      if (isIosSafari() && !isStandaloneMode() && iosDialog && typeof iosDialog.showModal === 'function') {
        iosDialog.showModal();
      }
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn && !isStandaloneMode()) {
      installBtn.hidden = false;
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (installBtn) installBtn.hidden = true;
    if (iosDialog && iosDialog.open) iosDialog.close();
    showToast('TV Show Tracker installed to your home screen!');
  });

  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service worker registration notice:', err);
      });
    });
  }
}

initPwaInstall();
init();
