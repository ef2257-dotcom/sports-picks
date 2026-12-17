/**
 * public/js/common.js
 * ----------------------------------------------------------------------------
 * Helpers shared by every page:
 *   api()          fetch wrapper: sends/receives JSON, redirects to login on 401
 *   initPage()     checks login, draws the header + bottom nav, returns the user
 *   esc()          escapes text before putting it in HTML (prevents XSS)
 *   fmtDateTime(), timeAgo(), statusBadge(), typeLabel(), toast()
 * ----------------------------------------------------------------------------
 */

/** Call the backend. Pass `body` for JSON, or `form` (FormData) for uploads. */
async function api(path, { method = 'GET', body, form } = {}) {
  const opts = { method, headers: {} };
  if (form) {
    opts.body = form; // browser sets the multipart Content-Type itself
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);

  if (res.status === 401 && !path.startsWith('/api/auth/login')) {
    // Not logged in (or session expired): go to login, then come back here.
    location.href = '/login.html?next=' + encodeURIComponent(location.pathname + location.search);
    return new Promise(() => {}); // never resolves: the page is navigating away

  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Escape text for safe use inside HTML. Use it on anything users typed. */
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** SQLite stores times as UTC "YYYY-MM-DD HH:MM:SS"; turn that into a Date. */
function parseDbTime(s) {
  return s ? new Date(s.replace(' ', 'T') + 'Z') : null;
}

function fmtDateTime(s) {
  const d = parseDbTime(s);
  if (!d) return '';
  return d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** "5 min ago", "3 h ago", "2 days ago" */
function timeAgo(s) {
  const d = parseDbTime(s);
  if (!d) return '';
  const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

const STATUS_COLOURS = {
  'Arrived': 'bg-slate-200 text-slate-800',
  'In Prep': 'bg-amber-100 text-amber-800',
  'Ready for Sale': 'bg-green-100 text-green-800',
  'Sold': 'bg-blue-100 text-blue-800',
  'Delivered': 'bg-purple-100 text-purple-800',
};

function statusBadge(status) {
  const cls = STATUS_COLOURS[status] || 'bg-slate-100 text-slate-700';
  return `<span class="inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${cls}">${esc(status)}</span>`;
}

const TYPE_LABELS = { new: 'New', used: 'Used', trade: 'Trade-in' };
function typeLabel(type) {
  return TYPE_LABELS[type] || type;
}

const ROLE_LABELS = { admin: 'Admin', sales: 'Sales', yard: 'Yard / Detailing' };
function roleLabel(role) {
  return ROLE_LABELS[role] || role;
}

/** Small pop-up message at the bottom of the screen. */
function toast(message, isError = false) {
  const el = document.createElement('div');
  el.className = `fixed left-1/2 -translate-x-1/2 bottom-20 z-50 rounded-lg px-4 py-2 text-white shadow-lg
    ${isError ? 'bg-red-600' : 'bg-slate-900'}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

/** Get a query-string value, e.g. qs('id') on car.html?id=5 */
function qs(name) {
  return new URLSearchParams(location.search).get(name);
}

/**
 * Every logged-in page calls this first:
 *   const user = await initPage('cars');
 * It checks the login, draws the header and the bottom navigation bar,
 * and returns { id, name, role }.
 */
async function initPage(activeTab) {
  const user = await api('/api/auth/me');

  // Bottom tab bar (thumb-friendly on phones). Admin gets an extra tab.
  const tabs = [
    { id: 'cars', href: '/cars.html', icon: '🚗', label: 'Cars' },
    { id: 'add', href: '/car-new.html', icon: '➕', label: 'Add car' },
  ];
  if (user.role === 'admin') tabs.push({ id: 'admin', href: '/admin.html', icon: '⚙️', label: 'Admin' });

  const header = document.createElement('header');
  header.className = 'sticky top-0 z-40 bg-slate-900 text-white';
  header.innerHTML = `
    <div class="mx-auto max-w-3xl flex items-center justify-between px-4 py-3">
      <a href="/" class="font-bold text-lg">Yard Manager</a>
      <div class="flex items-center gap-3 text-sm">
        <span>${esc(user.name)} <span class="text-slate-400">· ${esc(roleLabel(user.role))}</span></span>
        <button id="logoutBtn" class="rounded bg-slate-700 px-2 py-1">Log out</button>
      </div>
    </div>`;
  document.body.prepend(header);

  const nav = document.createElement('nav');
  nav.className = 'fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200';
  nav.innerHTML = `<div class="mx-auto max-w-3xl grid" style="grid-template-columns:repeat(${tabs.length},1fr)">
    ${tabs.map((t) => `
      <a href="${t.href}" class="flex flex-col items-center py-2 text-xs
         ${t.id === activeTab ? 'text-blue-600 font-semibold' : 'text-slate-600'}">
        <span class="text-xl leading-none">${t.icon}</span>${t.label}
      </a>`).join('')}
  </div>`;
  document.body.appendChild(nav);
  document.body.classList.add('pb-20'); // room for the bottom nav

  document.getElementById('logoutBtn').onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.href = '/login.html';
  };
  return user;
}
