// Integration tests against a real MySQL database (schema.sql must be loaded).
// Opt-in because they create rows:   TEST_DB=1 node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');

if (!process.env.TEST_DB) {
    test('api integration tests (skipped: set TEST_DB=1 to run)', { skip: true }, () => {});
    return;
}

process.env.NODE_ENV = 'test';
const { app, pool } = require('../server');

let server, base, adminToken, testStudentId;
const createdItemIds = [];

const iso = (offset = 0) => {
    const d = new Date(); d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function call(path, { method = 'GET', body, token = adminToken } = {}) {
    const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}

test.before(async () => {
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
    const r = await call('/api/login', { method: 'POST', body: { role: 'admin', pin: process.env.ADMIN_PIN || 'admin123' }, token: null });
    adminToken = r.body.token;
    const [ins] = await pool.query(
        `INSERT INTO Students (Name, Primary_Skill, Availability_Status, Email) VALUES (?, 'Python', TRUE, ?)`,
        [`__test_student_${Date.now()}`, `__test_${Date.now()}@test.local`]
    );
    testStudentId = ins.insertId;
});

test.after(async () => {
    server.close();
    if (createdItemIds.length) {
        await pool.query('DELETE FROM Checkout_Log WHERE Item_ID IN (?)', [createdItemIds]);
        await pool.query('DELETE FROM Checkouts WHERE Item_ID IN (?)', [createdItemIds]);
        await pool.query('DELETE FROM Reservations WHERE Item_ID IN (?)', [createdItemIds]);
        await pool.query('DELETE FROM Hardware_Vault WHERE Item_ID IN (?)', [createdItemIds]);
    }
    if (testStudentId) {
        await pool.query('DELETE FROM Students WHERE Student_ID = ?', [testStudentId]);
    }
    await pool.end();
});

test('requests without a token are rejected', async () => {
    assert.equal((await call('/api/hardware', { token: null })).status, 401);
});

test('checkout deducts stock, over-checkout is refused, return restores stock', async () => {
    const name = `__test_${Date.now()}`;
    const add = await call('/api/hardware', { method: 'POST', body: { itemName: name, totalStock: 10 } });
    const itemId = add.body.itemId;
    createdItemIds.push(itemId);
    const stock = async () => (await call('/api/hardware')).body.find(i => i.Item_ID === itemId).Current_Available;

    const co = await call('/api/checkouts', { method: 'POST', body: { studentId: testStudentId, itemId, quantity: 4, dueDate: iso(5) } });
    assert.equal(co.status, 201);
    assert.equal(await stock(), 6);

    const tooMany = await call('/api/checkouts', { method: 'POST', body: { studentId: testStudentId, itemId, quantity: 7, dueDate: iso(5) } });
    assert.equal(tooMany.status, 400);
    assert.equal(await stock(), 6);

    assert.equal((await call(`/api/checkouts/${co.body.checkoutId}/return`, { method: 'POST' })).status, 200);
    assert.equal(await stock(), 10);
});

test('reservations block overlapping checkouts', async () => {
    const add = await call('/api/hardware', { method: 'POST', body: { itemName: `__test_res_${Date.now()}`, totalStock: 5 } });
    const itemId = add.body.itemId;
    createdItemIds.push(itemId);

    const res = await call('/api/reservations', { method: 'POST', body: { studentId: 2, itemId, quantity: 4, startDate: iso(1), endDate: iso(3) } });
    assert.equal(res.status, 201);

    // 1 unit is free, 2 would eat into the reservation
    assert.equal((await call('/api/checkouts', { method: 'POST', body: { studentId: testStudentId, itemId, quantity: 2, dueDate: iso(2) } })).status, 400);
    assert.equal((await call('/api/checkouts', { method: 'POST', body: { studentId: testStudentId, itemId, quantity: 1, dueDate: iso(2) } })).status, 201);
    // Past the reservation window there is no conflict
    assert.equal((await call('/api/checkouts', { method: 'POST', body: { studentId: testStudentId, itemId, quantity: 1, dueDate: iso(0) } })).status, 201);

    // Reserving more than the remaining capacity fails
    assert.equal((await call('/api/reservations', { method: 'POST', body: { studentId: 3, itemId, quantity: 3, startDate: iso(1), endDate: iso(2) } })).status, 400);
});

test('students cannot use admin endpoints', async () => {
    const r = await call('/api/login', { method: 'POST', body: { role: 'student', studentId: 1 }, token: null });
    assert.equal(r.status, 200);
    assert.equal((await call('/api/analytics', { token: r.body.token })).status, 403);
});
