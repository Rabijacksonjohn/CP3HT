/**
 * app.js — Shared utilities, API client, and auth helpers
 *
 * IMPORTANT: Replace the value of API_BASE_URL below with your
 * API Gateway invoke URL after deploying (from the stage page in
 * the AWS Console). Example:
 *   https://abc123xyz.execute-api.us-east-1.amazonaws.com/dev
 */
const API_BASE_URL = 'https://YOUR_API_GATEWAY_ID.execute-api.YOUR_REGION.amazonaws.com/dev';

// ── Token / session helpers ──────────────────────────────────────────────────

function saveSession(token, role, name, userId) {
  localStorage.setItem('token', token);
  localStorage.setItem('role', role);
  localStorage.setItem('name', name);
  localStorage.setItem('userId', userId);
}

function clearSession() {
  ['token', 'role', 'name', 'userId'].forEach((k) => localStorage.removeItem(k));
}

function getToken()  { return localStorage.getItem('token'); }
function getRole()   { return localStorage.getItem('role'); }
function getName()   { return localStorage.getItem('name'); }
function getUserId() { return localStorage.getItem('userId'); }
function isLoggedIn(){ return !!getToken(); }

function logout() {
  clearSession();
  window.location.href = 'login.html';
}

// ── Role-based redirects (call at top of each protected page) ────────────────

/**
 * requireAuth() — redirect to login if not authenticated.
 * requireRole('admin') — also redirect if the role doesn't match.
 */
function requireAuth() {
  if (!isLoggedIn()) { window.location.href = 'login.html'; }
}
function requireRole(role) {
  requireAuth();
  if (getRole() !== role) {
    window.location.href = getRole() === 'admin' ? 'admin-dashboard.html' : 'job-board.html';
  }
}

// ── Render nav on every page ─────────────────────────────────────────────────

function renderNav(activePage) {
  const nav = document.getElementById('main-nav');
  if (!nav) return;

  const name = getName() || '';
  const role = getRole();

  let links = '';
  if (isLoggedIn()) {
    if (role === 'admin') {
      links = `<a href="admin-dashboard.html">Dashboard</a>
               <a href="job-board.html">Browse Jobs</a>`;
    } else {
      links = `<a href="job-board.html">Browse Jobs</a>
               <a href="my-applications.html">My Applications</a>`;
    }
    links += `<span style="color:#bee3f8;font-size:0.9rem">👤 ${name}</span>
              <button onclick="logout()">Logout</button>`;
  } else {
    links = `<a href="login.html">Login</a>
             <a href="register.html">Register</a>`;
  }

  nav.innerHTML = `
    <span class="brand">🎯 Opportunity Portal</span>
    <div class="nav-links">${links}</div>
  `;
}

// ── Shared API fetch wrapper ──────────────────────────────────────────────────

/**
 * apiFetch(path, options)
 *   - path: e.g. '/jobs' or '/auth/login'
 *   - options: standard fetch options (method, body, headers override)
 *   - Automatically adds Authorization header when a token exists.
 *   - Returns parsed JSON or throws an Error with the server message.
 */
async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  let data;
  try { data = await res.json(); } catch { data = {}; }

  if (!res.ok) {
    throw new Error(data.message || `Request failed with status ${res.status}`);
  }

  return data;
}

// ── Alert helpers ─────────────────────────────────────────────────────────────

function showAlert(id, message, type = 'error') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = message;
  el.className = `alert alert-${type} show`;
}

function hideAlert(id) {
  const el = document.getElementById(id);
  if (el) { el.className = 'alert'; el.textContent = ''; }
}

// ── Status badge helper ──────────────────────────────────────────────────────

function statusBadge(status) {
  const cls = { Interested: 'interested', Applied: 'applied', Rejected: 'rejected' };
  return `<span class="badge badge-${cls[status] || 'interested'}">${status}</span>`;
}

// ── Date formatting ──────────────────────────────────────────────────────────

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch { return iso; }
}
