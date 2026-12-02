// =====================================================================
// Makerspace dashboard (vanilla JS)
// =====================================================================
const API = '/api';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');

function isoDate(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const fmtDT = s => (s ? new Date(s).toLocaleString() : '');

let session = JSON.parse(localStorage.getItem('session') || 'null'); // { token, role, name, studentId }
let activeTab = 'dashboard';
let pollMs = 3000;
let pollTimer = null;
let paused = false;
let hardware = [];
let hardwareSig = '';
const charts = {};

// ---------- helpers ----------
async function api(path, { method = 'GET', body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (session) headers.Authorization = `Bearer ${session.token}`;
    const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const isJson = (res.headers.get('content-type') || '').includes('json');
    const data = isJson ? await res.json() : await res.text();
    if (res.status === 401 && session && path !== '/login') {
        signOut('Session expired. Please sign in again.');
        throw new Error('Session expired');
    }
    if (!res.ok) throw new Error((data && data.error) || res.statusText);
    return data;
}

// Only touch the DOM when the content changed (keeps open dropdowns / focus stable during polling)
function setHTML(el, html) {
    if (el._html !== html) { el.innerHTML = html; el._html = html; }
}

function showMsg(el, text, ok) {
    el.textContent = text;
    el.className = 'message ' + (ok ? 'success' : 'error');
}

function toast(text, type = '') {
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = text;
    $('toasts').appendChild(t);
    setTimeout(() => t.remove(), 4000);
}

// Audio Feedback (Web Audio API)
const audioCtx = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext))
    ? new (window.AudioContext || window.webkitAudioContext)() : null;

function playSound(type) {
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();
    try {
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);

        if (type === 'success') {
            osc.frequency.setValueAtTime(587.33, now); // D5
            osc.frequency.setValueAtTime(880, now + 0.08); // A5
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
            osc.start(now);
            osc.stop(now + 0.25);
        } else if (type === 'return') {
            osc.frequency.setValueAtTime(1046.50, now); // C6
            gain.gain.setValueAtTime(0.15, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
            osc.start(now);
            osc.stop(now + 0.35);
        } else if (type === 'error') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(160, now);
            osc.frequency.setValueAtTime(120, now + 0.12);
            gain.gain.setValueAtTime(0.15, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
            osc.start(now);
            osc.stop(now + 0.3);
        }
    } catch (_) { /* audio error ignored */ }
}

const isAdmin = () => session && session.role === 'admin';

// =====================================================================
// Theme / accessibility
// =====================================================================
function applyTheme() {
    const dark = localStorage.getItem('theme') === 'dark' ||
        (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('theme-toggle').textContent = dark ? 'Light' : 'Dark';
    $('theme-toggle').setAttribute('aria-pressed', String(dark));
    const hc = localStorage.getItem('contrast') === 'high';
    if (hc) document.documentElement.dataset.contrast = 'high'; else delete document.documentElement.dataset.contrast;
    $('contrast-toggle').setAttribute('aria-pressed', String(hc));
    // charts cache colors, rebuild them
    Object.keys(charts).forEach(k => { charts[k].destroy(); delete charts[k]; });
    if (session && activeTab === 'analytics') loadAnalytics();
}

// =====================================================================
// Auth UI
// =====================================================================
let loginRole = 'student';

function setLoginRole(role) {
    loginRole = role;
    $('role-student').setAttribute('aria-pressed', String(role === 'student'));
    $('role-admin').setAttribute('aria-pressed', String(role === 'admin'));
    $('login-student-group').classList.toggle('hidden', role !== 'student');
    $('login-admin-group').classList.toggle('hidden', role !== 'admin');
    $(role === 'student' ? 'login-student-id' : 'login-pin').focus();
}

function setInert(inert) {
    ['main', 'tabs'].forEach(id => { $(id).inert = inert; });
}

function showLogin(message) {
    document.body.removeAttribute('data-role');
    $('login-overlay').classList.remove('hidden');
    $('user-chip').classList.add('hidden');
    $('logout-btn').classList.add('hidden');
    setInert(true);
    if (message) showMsg($('login-msg'), message, false); else $('login-msg').textContent = '';
    setLoginRole(loginRole);
}

function clearTransientMessages() {
    ['project-msg', 'checkout-msg', 'return-msg', 'reserve-msg', 'bom-msg', 'alert-msg', 'notify-msg'].forEach(id => {
        const el = $(id);
        if (el) el.innerHTML = '';
    });
}

function applySession() {
    clearTransientMessages();
    document.body.dataset.role = session.role;
    $('login-overlay').classList.add('hidden');
    setInert(false);
    const karmaBadge = session.role === 'student' ? ` | Karma: ${session.karma ?? 100}` : '';
    $('user-chip').textContent = session.role === 'admin' ? 'Admin' : `${session.name} (#${session.studentId})${karmaBadge}`;
    $('user-chip').classList.remove('hidden');
    $('logout-btn').classList.remove('hidden');
    $('student-as').textContent = session.role === 'student' ? `Checking out as ${session.name} (ID ${session.studentId} | Karma: ${session.karma ?? 100})` : '';
    if ($('return-btn')) $('return-btn').textContent = isAdmin() ? 'Direct Return (Admin)' : 'Apply for Return';
    if ($('return-heading')) $('return-heading').textContent = isAdmin() ? 'Process Return (Admin)' : 'Apply for Return';
    if (!isAdmin() && (activeTab === 'analytics' || activeTab === 'admin')) activeTab = 'dashboard';
    showTab(activeTab);
    setDefaultDates();
    refresh();
    startPolling();
}

function signOut(message) {
    clearTransientMessages();
    if (session) api('/logout', { method: 'POST' }).catch(() => {});
    session = null;
    localStorage.removeItem('session');
    stopPolling();
    hardware = []; hardwareSig = '';
    showLogin(message);
}

$('role-student').addEventListener('click', () => setLoginRole('student'));
$('role-admin').addEventListener('click', () => setLoginRole('admin'));
$('logout-btn').addEventListener('click', () => signOut());

$('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
        const body = loginRole === 'admin'
            ? { role: 'admin', pin: $('login-pin').value }
            : { role: 'student', studentId: $('login-student-id').value };
        const data = await api('/login', { method: 'POST', body });
        session = data;
        localStorage.setItem('session', JSON.stringify(session));
        $('login-pin').value = '';
        applySession();
    } catch (err) {
        showMsg($('login-msg'), err.message, false);
    }
});

// =====================================================================
// Tabs
// =====================================================================
function showTab(name) {
    if (activeTab !== name) {
        clearTransientMessages();
    }
    activeTab = name;
    document.querySelectorAll('#tabs [role=tab]').forEach(t => {
        const sel = t.dataset.tab === name;
        t.setAttribute('aria-selected', String(sel));
        t.tabIndex = sel ? 0 : -1;
    });
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== `panel-${name}`));
    if (name === 'matchmaker') setupAISkillInference();
    refresh();
}

$('tabs').addEventListener('click', e => {
    const t = e.target.closest('[role=tab]');
    if (t) {
        if (t.dataset.tab === activeTab) clearTransientMessages();
        showTab(t.dataset.tab);
    }
});
$('tabs').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const tabs = [...document.querySelectorAll('#tabs [role=tab]')].filter(t => !(t.classList.contains('admin-only') && !isAdmin()));
    let i = tabs.findIndex(t => t.dataset.tab === activeTab);
    if (e.key === 'ArrowRight') i = (i + 1) % tabs.length;
    if (e.key === 'ArrowLeft') i = (i - 1 + tabs.length) % tabs.length;
    if (e.key === 'Home') i = 0;
    if (e.key === 'End') i = tabs.length - 1;
    showTab(tabs[i].dataset.tab);
    tabs[i].focus();
    e.preventDefault();
});

// =====================================================================
// Live polling
// =====================================================================
function startPolling() {
    stopPolling();
    if (!paused && session) pollTimer = setInterval(refresh, pollMs);
}
function stopPolling() { clearInterval(pollTimer); pollTimer = null; }

$('poll-toggle').addEventListener('click', () => {
    paused = !paused;
    $('poll-toggle').textContent = paused ? 'Resume' : 'Pause';
    $('poll-toggle').setAttribute('aria-pressed', String(paused));
    toast(paused ? 'Live updates paused' : 'Live updates resumed');
    if (paused) stopPolling(); else { refresh(); startPolling(); }
});
$('poll-interval').addEventListener('change', e => {
    pollMs = Number(e.target.value);
    localStorage.setItem('pollMs', String(pollMs));
    startPolling();
});

let refreshing = false;
async function refresh() {
    if (!session || refreshing) return;
    refreshing = true;
    try {
        await loadHardware();
        if (activeTab === 'dashboard') await Promise.all([loadActive(), loadOverdue()]);
        else if (activeTab === 'reservations') await loadReservations();
        else if (activeTab === 'matchmaker') await loadMatches();
        else if (activeTab === 'analytics') await loadAnalytics();
        else if (activeTab === 'admin') await Promise.all([loadAlerts(), loadNotifications(), loadLog()]);
    } catch (err) {
        console.error('refresh failed:', err.message);
    } finally {
        refreshing = false;
    }
}

// =====================================================================
// Hardware + checkout form
// =====================================================================
const freeNow = i => Math.max(i.Current_Available - Number(i.Reserved_Today || 0), 0);

async function loadHardware() {
    hardware = await api('/hardware');
    $('vault-count').textContent = `${hardware.length} items`;

    const rows = hardware.map(i => {
        let status = '<span class="badge ok">In stock</span>';
        if (i.Current_Available === 0) status = '<span class="badge out">Out</span>';
        else if (i.Reorder_Point > 0 && i.Current_Available <= i.Reorder_Point) status = '<span class="badge low">Low</span>';
        return `<tr>
            <td>${i.Item_ID}</td><td>${esc(i.Item_Name)}</td>
            <td>${i.Item_Type === 'consumable' ? '<span class="badge info">consumable</span>' : 'hardware'}</td>
            <td>${i.Total_Stock}</td><td>${i.Current_Available}</td><td>${Number(i.Reserved_Today) || '-'}</td><td>${status}</td></tr>`;
    }).join('');
    setHTML(document.querySelector('#hardware-table tbody'), rows || '<tr><td colspan="7" class="empty">No items</td></tr>');

    // Only rebuild dropdowns when data changed so an open dropdown isn't closed by polling
    const sig = JSON.stringify(hardware.map(i => [i.Item_ID, i.Item_Name, i.Current_Available, i.Reserved_Today, i.Total_Stock]));
    if (sig !== hardwareSig) {
        hardwareSig = sig;
        fillSelect($('item-id'), i => freeNow(i) === 0, i => `${i.Item_Name} (Available: ${freeNow(i)})`);
        fillSelect($('res-item-id'), i => i.Total_Stock === 0, i => `${i.Item_Name} (Total: ${i.Total_Stock})`);
        updateQuantityLimits();
    }
}

function fillSelect(select, isDisabled, label) {
    const prev = select.value;
    select.innerHTML = '<option value="" disabled selected>-- Choose an item --</option>' +
        hardware.map(i => `<option value="${i.Item_ID}"${isDisabled(i) ? ' disabled' : ''}>${esc(label(i))}</option>`).join('');
    if (prev && [...select.options].some(o => o.value === prev && !o.disabled)) select.value = prev;
}

function updateQuantityLimits() {
    const sel = $('item-id');
    const group = $('quantity-group');
    const item = hardware.find(i => String(i.Item_ID) === sel.value);
    if (!item || freeNow(item) <= 0) { group.style.display = 'none'; return; }
    const max = freeNow(item);
    group.style.display = 'block';
    $('quantity').max = max;
    $('quantity-max').textContent = `(1 - ${max})`;
    if (Number($('quantity').value) > max) $('quantity').value = max;
    if (Number($('quantity').value) < 1) $('quantity').value = 1;
}
$('item-id').addEventListener('change', updateQuantityLimits);

function setDefaultDates() {
    $('due-date').min = isoDate(0);
    $('due-date').value = isoDate(7);
    ['res-start', 'res-end'].forEach(id => { $(id).min = isoDate(0); });
    $('res-start').value = isoDate(1);
    $('res-end').value = isoDate(4);
}

$('checkout-form').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('checkout-msg');
    const qty = Number($('quantity').value);
    const max = Number($('quantity').max);
    if (!$('item-id').value) return showMsg(msg, 'Choose an item first', false);
    if (!(qty >= 1) || (max && qty > max)) return showMsg(msg, `Quantity must be between 1 and ${max || 1}`, false);
    if (isAdmin() && !$('student-id').value) return showMsg(msg, 'Enter a Student ID', false);
    try {
        const data = await api('/checkouts', {
            method: 'POST',
            body: { studentId: $('student-id').value, itemId: $('item-id').value, quantity: qty, dueDate: $('due-date').value }
        });
        playSound('success');
        showMsg(msg, `${data.message}. Checkout ID: ${data.checkoutId}`, true);
        e.target.reset();
        $('quantity-group').style.display = 'none';
        setDefaultDates();
        hardwareSig = '';
        refresh();
    } catch (err) {
        playSound('error');
        showMsg(msg, err.message, false);
    }
});

// =====================================================================
// Returns, active, overdue
// =====================================================================
async function doReturn(id, msgEl) {
    try {
        const data = await api(`/checkouts/${id}/return`, { method: 'POST' });
        playSound('return');
        if (msgEl) showMsg(msgEl, `${data.message} (Checkout #${id})`, true); else toast(`Checkout #${id} returned`, 'success');
        hardwareSig = '';
        refresh();
        return true;
    } catch (err) {
        playSound('error');
        if (msgEl) showMsg(msgEl, err.message, false); else toast(err.message, 'error');
        return false;
    }
}

async function doApplyReturn(id, note, msgEl) {
    try {
        const data = await api(`/checkouts/${id}/apply-return`, { method: 'POST', body: { notes: note || 'Normal condition reported by student' } });
        playSound('success');
        if (msgEl) showMsg(msgEl, data.message, true); else toast(data.message, 'success');
        refresh();
        return true;
    } catch (err) {
        playSound('error');
        if (msgEl) showMsg(msgEl, err.message, false); else toast(err.message, 'error');
        return false;
    }
}

async function doApproveReturn(id) {
    try {
        const data = await api(`/checkouts/${id}/approve-return`, { method: 'POST' });
        playSound('return');
        toast(data.message, 'success');
        hardwareSig = '';
        refresh();
        return true;
    } catch (err) {
        playSound('error');
        toast(err.message, 'error');
        return false;
    }
}

async function doRejectReturn(id) {
    const reason = prompt('Specify hardware defect / damage found during inspection:\n(Quarantines stock and penalizes student Karma)', 'Hardware damaged / defect identified during physical inspection');
    if (reason === null) return false;
    try {
        const data = await api(`/checkouts/${id}/reject-return`, { method: 'POST', body: { defectReason: reason } });
        playSound('error');
        toast(data.message, 'error');
        hardwareSig = '';
        refresh();
        return true;
    } catch (err) {
        playSound('error');
        toast(err.message, 'error');
        return false;
    }
}

$('return-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = $('checkout-return-id').value;
    const msg = $('return-msg');
    const condition = $('return-condition') ? $('return-condition').value : '';
    if (isAdmin()) {
        if (await doReturn(id, msg)) e.target.reset();
    } else {
        if (await doApplyReturn(id, condition, msg)) e.target.reset();
    }
});

async function loadActive() {
    const data = await api('/checkouts/active');
    const rows = data.map(c => {
        let status = c.Resolved ? '<span class="badge info">resolved</span>'
            : c.Days_Overdue > 0 ? `<span class="badge out">${c.Days_Overdue}d late</span>` : '<span class="badge ok">On time</span>';
        
        let actionBtn = '';
        if (isAdmin()) {
            if (c.Inspection_Status === 'PENDING') {
                status = `<span class="badge low" title="${esc(c.Condition_Notes || 'None')}">Inspection Pending</span>`;
                actionBtn = `<span class="btn-row">
                    <button class="small ok" data-action="approve-return" data-id="${c.Checkout_ID}" title="Approve return and restore hardware stock">Approve Return</button>
                    <button class="small danger" data-action="reject-return" data-id="${c.Checkout_ID}" title="Flag defect / damage and quarantine stock">Flag Defect</button>
                </span>`;
            } else {
                actionBtn = `<button class="small ok" data-action="return" data-id="${c.Checkout_ID}" aria-label="Return checkout ${c.Checkout_ID}">Direct Return</button>`;
            }
        } else {
            // Student side
            if (c.Inspection_Status === 'PENDING') {
                actionBtn = `<span class="badge info" title="Notes: ${esc(c.Condition_Notes || 'Submitted')}">Inspection Pending</span>`;
            } else {
                actionBtn = `<button class="small ok" data-action="apply-return" data-id="${c.Checkout_ID}" aria-label="Apply for return on checkout ${c.Checkout_ID}">Apply for Return</button>`;
            }
        }

        const karma = c.Karma_Score !== undefined ? `<small style="opacity:0.8">(Karma: ${c.Karma_Score})</small>` : '';
        return `<tr><td>#${c.Checkout_ID}</td><td>${esc(c.Student_Name)} ${karma}</td><td>${esc(c.Item_Name)}</td>
            <td>${c.Quantity}</td><td>${esc(c.Due_Date)}</td><td>${status}</td>
            <td>${actionBtn}</td></tr>`;
    }).join('');
    setHTML(document.querySelector('#active-table tbody'), rows || '<tr><td colspan="7" class="empty">Nothing is checked out</td></tr>');
}

async function loadOverdue() {
    const data = await api('/checkouts/overdue');
    $('overdue-count').textContent = data.length;
    const html = data.map(c => {
        const severe = c.Days_Overdue > 7 || c.Urgency_Level === 'CRITICAL';
        let actionBtn = '';
        if (isAdmin()) {
            actionBtn = `
              <button class="small ok" data-action="return" data-id="${c.Checkout_ID}">Direct Return</button>
              <button class="small danger admin-only" data-action="resolve" data-id="${c.Checkout_ID}" title="Archive: item is lost / handled offline. Stock is not restored.">Mark resolved</button>`;
        } else {
            actionBtn = `<button class="small ok" data-action="apply-return" data-id="${c.Checkout_ID}">Apply for Return</button>`;
        }
        return `<li class="${severe ? 'severe' : ''}">
            <span>Checkout #${c.Checkout_ID} | ${esc(c.Student_Name)} <small style="opacity:0.8">(Karma: ${c.Karma_Score ?? 100})</small> - ${esc(c.Item_Name)} (Qty: ${c.Quantity}) | due ${esc(c.Due_Date)} (${c.Days_Overdue}d late - <b>${c.Urgency_Level ?? 'OVERDUE'}</b>)</span>
            <span class="btn-row">${actionBtn}</span></li>`;
    }).join('');
    setHTML($('overdue-list'), html || '<li>No overdue items.</li>');
}

// =====================================================================
// Reservations
// =====================================================================
async function loadReservations() {
    const data = await api('/reservations');
    const rows = data.map(r => {
        const badge = { ACTIVE: 'ok', FULFILLED: 'info', CANCELLED: 'out' }[r.Status];
        let actions = '';
        if (r.Status === 'ACTIVE') {
            if (isAdmin() && Number(r.Can_Fulfill)) actions += `<button class="small ok" data-action="fulfill" data-id="${r.Reservation_ID}">Pick up</button> `;
            actions += `<button class="small secondary" data-action="cancel-res" data-id="${r.Reservation_ID}">Cancel</button>`;
        }
        return `<tr><td>#${r.Reservation_ID}</td><td>${esc(r.Student_Name)}</td><td>${esc(r.Item_Name)}</td><td>${r.Quantity}</td>
            <td>${esc(r.Start_Date)} &rarr; ${esc(r.End_Date)}</td><td><span class="badge ${badge}">${r.Status.toLowerCase()}</span></td><td>${actions}</td></tr>`;
    }).join('');
    setHTML(document.querySelector('#res-table tbody'), rows || '<tr><td colspan="7" class="empty">No reservations yet</td></tr>');
}

$('reserve-form').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('reserve-msg');
    if (isAdmin() && !$('res-student-id').value) return showMsg(msg, 'Enter a Student ID', false);
    try {
        const data = await api('/reservations', {
            method: 'POST',
            body: {
                studentId: $('res-student-id').value, itemId: $('res-item-id').value, quantity: $('res-quantity').value,
                startDate: $('res-start').value, endDate: $('res-end').value
            }
        });
        playSound('success');
        showMsg(msg, `${data.message}. Reservation ID: ${data.reservationId}`, true);
        e.target.reset();
        setDefaultDates();
        hardwareSig = '';
        refresh();
    } catch (err) {
        playSound('error');
        showMsg(msg, err.message, false);
    }
});

// =====================================================================
// Matchmaker & BOM Feasibility
// =====================================================================
async function loadMatches() {
    const [smart, exact, bom] = await Promise.all([
        api('/projects/smart-matches'),
        api('/projects/recommendations'),
        api('/projects/bom-feasibility').catch(() => [])
    ]);

    const cards = smart.map(p => {
        const cands = p.candidates.length
            ? p.candidates.map(c => `<div class="cand"><span>${esc(c.Name)} <small>(#${c.Student_ID}, ${esc(c.Matched_Skill || c.Primary_Skill)})</small><br><small>${esc(c.reason)}</small></span><span class="score">${c.score}%</span></div>`).join('')
            : '<div class="cand"><span>No available match yet</span></div>';
        return `<article class="match-card"><h4>${esc(p.Project_Name)}</h4><div class="need">Needs: ${esc(p.Missing_Skill_Needed)}</div>${cands}</article>`;
    }).join('');
    setHTML($('smart-matches'), cards || '<p class="hint">No projects yet.</p>');

    const rows = exact.map(r => `<tr><td>${esc(r.Project_Name)}</td><td>${esc(r.Missing_Skill_Needed)}</td><td>${esc(r.Recommended_Student)}</td><td>${r.Student_ID}</td></tr>`).join('');
    setHTML(document.querySelector('#recommendations-table tbody'), rows || '<tr><td colspan="4" class="empty">No exact matches found</td></tr>');

    // Render BOM feasibility table
    const bomRows = (bom || []).map(b => {
        let badge = '<span class="badge info">No BOM</span>';
        if (b.Build_Readiness === 'READY_TO_BUILD') badge = '<span class="badge ok">READY TO BUILD</span>';
        else if (b.Build_Readiness === 'PARTS_SHORTAGE') badge = '<span class="badge out">PARTS SHORTAGE</span>';
        return `<tr>
            <td><b>${esc(b.Project_Name)}</b></td>
            <td>${esc(b.Creator_Name || 'Unassigned')}</td>
            <td>${b.Total_BOM_Items} parts</td>
            <td>${b.Available_BOM_Items} in-stock</td>
            <td>${badge}</td>
        </tr>`;
    }).join('');
    setHTML(document.querySelector('#bom-table tbody'), bomRows || '<tr><td colspan="5" class="empty">No project BOMs defined</td></tr>');
}

const AI_RULES = [
    { triggers: [['battery', 5], ['bms', 5], ['electric vehicle', 5], ['ev', 4], ['power electronics', 5], ['charger', 4], ['inverter', 4], ['solar', 4]], skill: 'Power Electronics' },
    { triggers: [['pcb', 5], ['circuit', 4], ['schematic', 5], ['kicad', 5], ['altium', 5], ['soldering', 4], ['hardware', 3]], skill: 'PCB Design' },
    { triggers: [['delivery bot', 5], ['robot', 5], ['bot', 4], ['bots', 4], ['rover', 5], ['drone', 5], ['quadcopter', 5], ['uav', 5], ['autonomous', 4], ['submarine', 5], ['ros2', 5], ['slam', 5], ['line follower', 5], ['turret', 4], ['arm', 3]], skill: 'Robotics' },
    { triggers: [['vision', 5], ['opencv', 5], ['face', 4], ['camera', 4], ['detection', 4], ['yolo', 5], ['image processing', 5], ['mirror', 3], ['tracking', 3], ['surveillance', 4]], skill: 'Computer Vision' },
    { triggers: [['neural', 5], ['deep learning', 5], ['machine learning', 5], ['ai', 3], ['classifier', 4], ['nlp', 5], ['predict', 3], ['style transfer', 5], ['intelligent', 3]], skill: 'Machine Learning' },
    { triggers: [['iot', 4], ['weather', 5], ['air quality', 5], ['greenhouse', 5], ['air', 3], ['pollution', 4], ['humidity', 4], ['temperature', 4], ['soil', 4], ['smart', 2], ['telemetry', 5], ['station', 3]], skill: 'IoT' },
    { triggers: [['lock', 4], ['door', 3], ['rfid', 5], ['wearable', 5], ['health tracker', 5], ['firmware', 5], ['microcontroller', 5], ['arduino', 5], ['stm32', 5], ['esp32', 5], ['dispenser', 3]], skill: 'Embedded C' },
    { triggers: [['frame', 4], ['chassis', 4], ['casing', 4], ['enclosure', 4], ['3d print', 5], ['3d', 3], ['cad', 5], ['solidworks', 5], ['mechanical', 4], ['bracket', 4]], skill: 'CAD Design' },
    { triggers: [['web', 4], ['dashboard', 4], ['portal', 4], ['fullstack', 5], ['cloud', 3], ['database', 3], ['api', 3], ['inventory', 3]], skill: 'React' }
];

function clientInferSkill(title) {
    const raw = String(title || '').toLowerCase().trim();
    if (!raw) return '';
    let bestSkill = '';
    let maxScore = 0;
    for (const rule of AI_RULES) {
        let score = 0;
        for (const [trig, weight] of rule.triggers) {
            if (raw.includes(trig)) score += weight;
        }
        if (score > maxScore) {
            maxScore = score;
            bestSkill = rule.skill;
        }
    }
    return bestSkill || 'Python';
}

let currentAISuggestion = '';

function setupAISkillInference() {
    const nameInput = $('proj-name');
    const skillInput = $('proj-skill');
    const ghostEl = $('proj-skill-ghost');
    const ghostText = $('ghost-skill-name');
    const ghostBtn = $('ghost-fill-btn');
    if (!nameInput || !skillInput) return;

    function updateSuggestion() {
        const title = nameInput.value.trim();
        if (title.length >= 3) {
            currentAISuggestion = clientInferSkill(title);
        } else {
            currentAISuggestion = '';
        }
        renderGhost();
    }

    function renderGhost() {
        const hasValue = Boolean(skillInput.value.trim());
        if (!hasValue && currentAISuggestion) {
            if (ghostText) ghostText.textContent = currentAISuggestion;
            if (ghostEl) ghostEl.style.display = 'flex';
            if (ghostBtn) {
                ghostBtn.style.display = 'block';
                ghostBtn.textContent = 'Use ' + currentAISuggestion;
            }
            skillInput.placeholder = '';
        } else {
            if (ghostEl) ghostEl.style.display = 'none';
            if (ghostBtn) ghostBtn.style.display = 'none';
            if (!hasValue) {
                skillInput.placeholder = 'Missing skill needed';
            }
        }
    }

    function applyAutofill() {
        if (currentAISuggestion && !skillInput.value.trim()) {
            skillInput.value = currentAISuggestion;
            renderGhost();
            playSound('success');
            skillInput.focus();
        }
    }

    nameInput.addEventListener('input', updateSuggestion);
    nameInput.addEventListener('change', updateSuggestion);
    nameInput.addEventListener('keyup', updateSuggestion);

    skillInput.addEventListener('input', renderGhost);
    skillInput.addEventListener('focus', applyAutofill);
    skillInput.addEventListener('click', applyAutofill);

    if (ghostBtn) {
        ghostBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            applyAutofill();
        });
    }

    updateSuggestion();
}

$('project-form').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('project-msg');
    try {
        const data = await api('/projects', {
            method: 'POST',
            body: { projectName: $('proj-name').value, missingSkill: $('proj-skill').value, creatorId: $('proj-creator').value }
        });
        
        let matchHtml = '';
        if (data.matches && data.matches.length) {
            matchHtml = `
            <div style="margin-top:10px; padding:12px; background:rgba(99,102,241,0.08); border:1px solid var(--accent); border-radius:8px; position:relative;">
                <button type="button" onclick="document.getElementById('project-msg').innerHTML=''" style="position:absolute; top:8px; right:8px; background:transparent; border:none; color:var(--text-muted); font-size:1.1rem; cursor:pointer; padding:2px 6px; line-height:1;" title="Dismiss">&times;</button>
                <b style="color:var(--accent-color)">Project "${esc(data.projectName)}" Created! Found ${data.matches.length} Matched Candidate(s):</b>
                <ul style="margin:8px 0 0 18px; padding:0; line-height:1.7;">
                    ${data.matches.map(m => `
                        <li>
                            <b>${esc(m.Name)}</b> (Student ID #${m.Student_ID}) — 
                            <span class="badge ok">${m.score}% Match</span> 
                            <small>Skill: <b>${esc(m.Matched_Skill || m.Primary_Skill)}</b> (${esc(m.reason)})</small>
                        </li>
                    `).join('')}
                </ul>
            </div>`;
        } else {
            matchHtml = `
            <div style="margin-top:10px; padding:12px; background:rgba(245,158,11,0.1); border:1px solid #f59e0b; border-radius:8px; position:relative;">
                <button type="button" onclick="document.getElementById('project-msg').innerHTML=''" style="position:absolute; top:8px; right:8px; background:transparent; border:none; color:var(--text-muted); font-size:1.1rem; cursor:pointer; padding:2px 6px; line-height:1;" title="Dismiss">&times;</button>
                <b>Project "${esc(data.projectName)}" created (ID ${data.projectId})</b>, but no currently available students have skills matching "<b>${esc(data.missingSkill)}</b>".
            </div>`;
        }

        msg.innerHTML = matchHtml;
        e.target.reset();
        refresh();
        playSound('success');
    } catch (err) {
        msg.innerHTML = `<div class="message error">${esc(err.message)}</div>`;
        playSound('error');
    }
});

// =====================================================================
// Analytics
// =====================================================================
function upsertChart(key, canvasId, config) {
    if (typeof Chart === 'undefined') return;
    if (charts[key]) { charts[key].data = config.data; charts[key].update(); return; }
    const style = getComputedStyle(document.body);
    Chart.defaults.color = style.getPropertyValue('--text-color').trim() || '#333';
    Chart.defaults.borderColor = style.getPropertyValue('--border-color').trim() || '#ddd';
    charts[key] = new Chart($(canvasId), config);
}

async function loadAnalytics() {
    const a = await api('/analytics');
    const s = a.stats;
    setHTML($('stats'), [
        ['Item types', s.Items], ['Total units', s.Units], ['Checked out', s.Active_Checkouts],
        ['Overdue', s.Overdue], ['Reservations', s.Active_Reservations], ['Open alerts', s.Open_Alerts]
    ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join(''));

    upsertChart('top', 'chart-top', {
        type: 'bar',
        data: { labels: a.topItems.map(i => i.Item_Name), datasets: [{ label: 'Units borrowed (all time)', data: a.topItems.map(i => Number(i.Borrowed_All)), backgroundColor: '#6366f1' }] },
        options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });

    // fill in missing days so the line is continuous
    const byDay = Object.fromEntries(a.daily.map(d => [String(d.Day).slice(0, 10), Number(d.Units)]));
    const days = [...Array(14)].map((_, i) => isoDate(i - 13));
    upsertChart('daily', 'chart-daily', {
        type: 'line',
        data: { labels: days.map(d => d.slice(5)), datasets: [{ label: 'Units checked out', data: days.map(d => byDay[d] || 0), borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.2)', fill: true, tension: 0.3 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
    });

    setHTML($('rec-list'), a.recommendations.length
        ? a.recommendations.map(r => `<li><span class="badge ${r.Type === 'BUY' ? 'low' : 'info'}">${r.Type === 'BUY' ? 'BUY MORE' : 'IDLE'}</span> <b>${esc(r.Item_Name)}</b> - ${esc(r.Detail)}</li>`).join('')
        : '<li>No recommendations yet. Demand looks balanced.</li>');

    const heat = [...a.heat].sort((x, y) => y.Utilization - x.Utilization).map(i =>
        `<tr><td>${esc(i.Item_Name)}</td><td>${i.Total_Stock}</td><td>${i.Total_Stock - i.Current_Available}</td>
         <td><div class="heatbar" role="img" aria-label="${i.Utilization}% utilized"><i style="width:${i.Utilization}%"></i></div> ${i.Utilization}%</td>
         <td>${i.Borrowed_30d}</td><td>${i.Borrowed_All}</td></tr>`).join('');
    setHTML(document.querySelector('#heat-table tbody'), heat);
}

// =====================================================================
// Admin
// =====================================================================
async function loadAlerts() {
    const data = await api('/alerts');
    $('alert-count').textContent = data.length;
    const rows = data.map(a => `<tr><td>${fmtDT(a.Created_At)}</td><td>${esc(a.Message)}</td>
        <td><span class="btn-row"><input type="number" min="1" value="10" id="restock-${a.Item_ID}" aria-label="Units to restock" style="width:80px;padding:5px">
        <button class="small ok" data-action="restock" data-id="${a.Item_ID}">Restock</button></span></td>
        <td><button class="small secondary" data-action="ack-alert" data-id="${a.Alert_ID}">Dismiss</button></td></tr>`).join('');
    setHTML(document.querySelector('#alerts-table tbody'), rows || '<tr><td colspan="4" class="empty">No open alerts</td></tr>');
}

async function loadNotifications() {
    const data = await api('/notifications');
    const rows = data.map(n => `<tr><td>${fmtDT(n.Created_At)}</td><td>${esc(n.Student_Name)}</td>
        <td style="white-space:normal">${esc(n.Message)}</td><td><span class="badge ${n.Status === 'SENT' ? 'ok' : 'out'}">${n.Status.toLowerCase()}</span></td></tr>`).join('');
    setHTML(document.querySelector('#notif-table tbody'), rows || '<tr><td colspan="4" class="empty">No nudges sent yet</td></tr>');
}

async function loadLog() {
    const data = await api('/log?limit=100');
    const cls = { CHECKOUT: 'info', RETURN: 'ok', RESOLVE: 'low' };
    const rows = data.map(l => `<tr><td>${fmtDT(l.Logged_At)}</td><td><span class="badge ${cls[l.Action]}">${l.Action.toLowerCase()}</span></td>
        <td>#${l.Checkout_ID}</td><td>${esc(l.Student_Name)}</td><td>${esc(l.Item_Name)}</td><td>${l.Quantity}</td></tr>`).join('');
    setHTML(document.querySelector('#log-table tbody'), rows || '<tr><td colspan="6" class="empty">No activity yet</td></tr>');
}

$('additem-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
        const data = await api('/hardware', {
            method: 'POST',
            body: { itemName: $('new-name').value, totalStock: $('new-stock').value, itemType: $('new-type').value, reorderPoint: $('new-reorder').value }
        });
        showMsg($('additem-msg'), `${data.message} (ID ${data.itemId})`, true);
        e.target.reset();
        hardwareSig = '';
        refresh();
    } catch (err) {
        showMsg($('additem-msg'), err.message, false);
    }
});

async function runNudges(force) {
    try {
        const data = await api('/notifications/run', { method: 'POST', body: { force } });
        showMsg($('nudge-msg'), data.message, true);
        refresh();
    } catch (err) {
        showMsg($('nudge-msg'), err.message, false);
    }
}
$('nudge-run').addEventListener('click', () => runNudges(false));
$('nudge-force').addEventListener('click', () => runNudges(true));

// ----- Export -----
async function downloadCSV(table) {
    const res = await fetch(`${API}/export/${table}`, { headers: { Authorization: `Bearer ${session.token}` } });
    if (!res.ok) throw new Error((await res.json()).error || 'Export failed');
    const blob = await res.blob();
    saveBlob(blob, `${table}.csv`);
}
function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
document.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', () =>
    downloadCSV(b.dataset.export).catch(err => toast(err.message, 'error'))));
$('export-all').addEventListener('click', async () => {
    try {
        for (const t of ['hardware', 'students', 'projects', 'checkouts', 'log', 'reservations']) {
            await downloadCSV(t);
            await new Promise(r => setTimeout(r, 250));
        }
        toast('Exported 6 CSV files', 'success');
    } catch (err) { toast(err.message, 'error'); }
});

// ----- Import -----
$('import-template').addEventListener('click', () => {
    const csv = 'Item_Name,Total_Stock,Item_Type,Reorder_Point\nUltrasonic Sensor HC-SR04,25,hardware,0\nM3 Screws (box),200,consumable,50\n';
    saveBlob(new Blob([csv], { type: 'text/csv' }), 'hardware_import_template.csv');
});
$('import-btn').addEventListener('click', async () => {
    const msg = $('import-msg');
    const file = $('import-file').files[0];
    if (!file) return showMsg(msg, 'Choose a CSV file first', false);
    try {
        const csv = await file.text();
        const data = await api('/import/hardware', { method: 'POST', body: { csv } });
        const extra = data.errors.length ? `\n${data.errors.slice(0, 8).join('\n')}${data.errors.length > 8 ? `\n...and ${data.errors.length - 8} more` : ''}` : '';
        showMsg(msg, data.message + extra, data.imported > 0);
        msg.style.whiteSpace = 'pre-line';
        $('import-file').value = '';
        hardwareSig = '';
        refresh();
    } catch (err) { showMsg(msg, err.message, false); }
});

// =====================================================================
// Central click handler for table / list actions
// =====================================================================
document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    try {
        switch (btn.dataset.action) {
            case 'return': await doReturn(id); break;
            case 'apply-return': {
                const n = prompt('Condition note (e.g. "Working properly", or describe defect/damage):\nLeave blank for normal condition:', 'Working properly');
                if (n !== null) await doApplyReturn(id, n);
                break;
            }
            case 'approve-return': await doApproveReturn(id); break;
            case 'reject-return': await doRejectReturn(id); break;
            case 'resolve':
                if (!confirm(`Archive checkout #${id} as resolved? Stock will NOT be restored (use Return if the items came back).`)) return;
                await api(`/checkouts/${id}/resolve`, { method: 'POST' });
                toast(`Checkout #${id} archived`, 'success');
                break;
            case 'cancel-res': await api(`/reservations/${id}/cancel`, { method: 'POST' }); toast('Reservation cancelled', 'success'); break;
            case 'fulfill': {
                const d = await api(`/reservations/${id}/fulfill`, { method: 'POST' });
                toast(`Picked up. New checkout #${d.checkoutId}`, 'success');
                break;
            }
            case 'ack-alert': await api(`/alerts/${id}/ack`, { method: 'POST' }); break;
            case 'restock': {
                const amount = $(`restock-${id}`).value;
                const d = await api(`/hardware/${id}/restock`, { method: 'POST', body: { amount } });
                toast(d.message, 'success');
                break;
            }
        }
        hardwareSig = '';
        refresh();
    } catch (err) {
        toast(err.message, 'error');
    }
});

// =====================================================================
// Scanner (RFID / barcode): keyboard-wedge readers + optional camera
// =====================================================================
async function handleScan(code) {
    code = code.trim();
    if (!code) return;
    try {
        const r = await api(`/scan/${encodeURIComponent(code)}`);
        playSound('success');
        if (r.type === 'student') {
            if (isAdmin()) ['student-id', 'res-student-id', 'proj-creator'].forEach(id => { $(id).value = r.id; });
            toast(`Student: ${r.name} (#${r.id})`, 'success');
        } else {
            if (!['dashboard', 'reservations'].includes(activeTab)) showTab('dashboard');
            const sel = activeTab === 'reservations' ? $('res-item-id') : $('item-id');
            const opt = [...sel.options].find(o => o.value === String(r.id));
            if (!opt || opt.disabled) {
                playSound('error');
                toast(`${r.name} is not available right now`, 'error');
            } else {
                sel.value = String(r.id);
                if (sel === $('item-id')) { updateQuantityLimits(); $('quantity').focus(); }
                toast(`Item: ${r.name} (${r.available} available)`, 'success');
            }
        }
    } catch (err) {
        playSound('error');
        toast(err.message, 'error');
    }
}

$('scan-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); handleScan(e.target.value); e.target.value = ''; }
});
document.addEventListener('keydown', e => {
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && session) {
        e.preventDefault();
        $('scan-input').focus();
    }
    if (e.key === 'Escape') closeCamera();
});

let camStream = null, camTimer = null;
if ('BarcodeDetector' in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    $('scan-cam-btn').classList.remove('hidden');
}
$('scan-cam-btn').addEventListener('click', async () => {
    try {
        const detector = new BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13'] });
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const video = $('scan-video');
        video.srcObject = camStream;
        await video.play();
        $('scan-modal').classList.remove('hidden');
        $('scan-close').focus();
        camTimer = setInterval(async () => {
            try {
                const found = await detector.detect(video);
                if (found.length) { const code = found[0].rawValue; closeCamera(); handleScan(code); }
            } catch (_) { /* frame not ready */ }
        }, 300);
    } catch (err) {
        toast('Camera unavailable: ' + err.message, 'error');
    }
});
function closeCamera() {
    clearInterval(camTimer);
    if (camStream) camStream.getTracks().forEach(t => t.stop());
    camStream = null;
    $('scan-modal').classList.add('hidden');
}
$('scan-close').addEventListener('click', closeCamera);

// Theme toggles
$('theme-toggle').addEventListener('click', () => {
    localStorage.setItem('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    applyTheme();
});
$('contrast-toggle').addEventListener('click', () => {
    localStorage.setItem('contrast', localStorage.getItem('contrast') === 'high' ? 'normal' : 'high');
    applyTheme();
});

// =====================================================================
// Init
// =====================================================================
(async function init() {
    applyTheme();
    setupAISkillInference();
    try {
        const cfg = await fetch(`${API}/config`).then(r => r.json());
        pollMs = Number(localStorage.getItem('pollMs')) || cfg.pollMs || 3000;
    } catch (_) { /* default */ }
    const sel = $('poll-interval');
    if (![...sel.options].some(o => Number(o.value) === pollMs)) sel.add(new Option(`${pollMs / 1000}s`, pollMs));
    sel.value = String(pollMs);

    if (session) {
        try { await api('/me'); applySession(); return; } catch (_) { /* fall through to login */ }
    }
    showLogin();
})();
