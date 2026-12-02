// Quick smoke test against the running server (node smoke.js)
const base = 'http://localhost:3000';
(async () => {
    const login = await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'admin', pin: process.env.ADMIN_PIN || 'admin123' }) })).json();
    const h = { Authorization: 'Bearer ' + login.token };
    for (const p of ['hardware', 'checkouts/active', 'checkouts/overdue', 'reservations', 'projects/smart-matches', 'projects/recommendations', 'analytics', 'alerts', 'notifications', 'log?limit=3', 'scan/ITM-3', 'scan/STU-2']) {
        const r = await fetch(base + '/api/' + p, { headers: h });
        const body = await r.json();
        const summary = Array.isArray(body) ? `${body.length} rows` : JSON.stringify(body).slice(0, 160);
        console.log(r.status, p.padEnd(26), summary);
    }
    for (const p of ['/', '/app.js', '/style.css', '/api-docs.html', '/swagger.yaml']) {
        console.log((await fetch(base + p)).status, p);
    }
    const run = await (await fetch(base + '/api/notifications/run', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: '{}' })).json();
    console.log('nudges:', run.message);
    const csv = await (await fetch(base + '/api/export/hardware', { headers: h })).text();
    console.log('export hardware:', csv.split('\n')[0]);
})().catch(e => { console.error('SMOKE FAILED', e); process.exit(1); });
