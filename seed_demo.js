// Adds rich demo data on top of the existing data (run AFTER migrate_v2.sql / schema.sql):
//   node seed_demo.js
// - ~90 back-dated, returned checkouts over the last 30 days (feeds analytics + audit log)
// - a few very-high-utilization items, overdue checkouts (some > 7 days), low-stock alerts
// - future reservations (+ one that can be picked up today)
// - projects whose skills are synonyms, to show off the smart matchmaker
// Safe to run once; it refuses to run twice.
const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'makerspace',
    dateStrings: ['DATE']
});

const rnd = n => Math.floor(Math.random() * n);
const pick = arr => arr[rnd(arr.length)];
const pad = n => String(n).padStart(2, '0');
const sqlDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sqlDT = d => `${sqlDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(8 + rnd(10), rnd(60), rnd(60)); return d; };
const daysAhead = n => daysAgo(-n);

function weightedPick(items, weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r < 0) return items[i]; }
    return items[items.length - 1];
}

async function main() {
    const [[marker]] = await pool.query("SELECT COUNT(*) AS c FROM Active_Projects WHERE Project_Name = 'Self-Driving Delivery Bot'");
    if (marker.c > 0) { console.log('Demo data already present. Nothing to do.'); return; }

    const [items] = await pool.query('SELECT * FROM Hardware_Vault ORDER BY Item_ID');
    const [students] = await pool.query('SELECT Student_ID FROM Students');
    if (!items.length || !students.length) throw new Error('Need hardware and students first (run schema.sql / seed.js).');

    // ---- 1. Historical returned checkouts with skewed popularity ----
    const hardware = items.filter(i => i.Item_Type === 'hardware');
    const hotCount = Math.min(8, hardware.length);
    const weights = items.map(i => {
        const idx = hardware.findIndex(h => h.Item_ID === i.Item_ID);
        if (idx >= 0 && idx < hotCount) return 12;       // hot items
        if (i.Item_ID % 5 === 0) return 0;                // never borrowed -> "IDLE"
        return 2;
    });
    let history = 0;
    for (let n = 0; n < 90; n++) {
        const item = weightedPick(items, weights);
        const qty = 1 + rnd(Math.min(3, Math.max(item.Total_Stock, 1)));
        const studentId = pick(students).Student_ID;
        const out = daysAgo(1 + rnd(30));
        const due = new Date(out); due.setDate(due.getDate() + 3 + rnd(10));
        const back = new Date(out); back.setDate(back.getDate() + 1 + rnd(8));
        if (back > new Date()) back.setTime(Date.now() - 3600 * 1000);
        try {
            const [r] = await pool.query('INSERT INTO Checkouts (Student_ID, Item_ID, Quantity, Due_Date) VALUES (?, ?, ?, ?)', [studentId, item.Item_ID, qty, sqlDate(due)]);
            await pool.query('UPDATE Checkouts SET Return_Status = TRUE WHERE Checkout_ID = ?', [r.insertId]); // trigger restores stock
            await pool.query('UPDATE Checkouts SET Checkout_Date = ?, Return_Date = ? WHERE Checkout_ID = ?', [sqlDT(out), sqlDT(back), r.insertId]);
            await pool.query("UPDATE Checkout_Log SET Logged_At = ? WHERE Checkout_ID = ? AND Action = 'CHECKOUT'", [sqlDT(out), r.insertId]);
            await pool.query("UPDATE Checkout_Log SET Logged_At = ? WHERE Checkout_ID = ? AND Action = 'RETURN'", [sqlDT(back), r.insertId]);
            history++;
        } catch (e) { /* out of stock at that moment -> skip */ }
    }
    console.log(`Added ${history} historical checkouts.`);

    // ---- 2. High utilization on the top 3 hot hardware items ----
    for (const item of hardware.slice(0, 3)) {
        const [[cur]] = await pool.query('SELECT Current_Available, Total_Stock FROM Hardware_Vault WHERE Item_ID = ?', [item.Item_ID]);
        const take = Math.min(cur.Current_Available, Math.ceil(cur.Total_Stock * 0.85) - (cur.Total_Stock - cur.Current_Available));
        if (take > 0) {
            await pool.query('INSERT INTO Checkouts (Student_ID, Item_ID, Quantity, Due_Date) VALUES (?, ?, ?, ?)',
                [pick(students).Student_ID, item.Item_ID, take, sqlDate(daysAhead(4 + rnd(5)))]);
        }
    }
    console.log('Pushed 3 popular items to high utilization.');

    // ---- 3. Overdue checkouts (1-12 days late) ----
    const overdueDays = [2, 4, 9, 12];
    for (const d of overdueDays) {
        const item = pick(hardware.filter(h => h.Total_Stock >= 3));
        const [r] = await pool.query('INSERT INTO Checkouts (Student_ID, Item_ID, Quantity, Due_Date) VALUES (?, ?, ?, ?)',
            [pick(students).Student_ID, item.Item_ID, 1 + rnd(2), sqlDate(daysAhead(5))]).catch(() => [{}]);
        if (r.insertId) {
            await pool.query('UPDATE Checkouts SET Due_Date = ?, Checkout_Date = ? WHERE Checkout_ID = ?', [sqlDate(daysAgo(d)), sqlDT(daysAgo(d + 7)), r.insertId]);
            await pool.query("UPDATE Checkout_Log SET Logged_At = ? WHERE Checkout_ID = ? AND Action = 'CHECKOUT'", [sqlDT(daysAgo(d + 7)), r.insertId]);
        }
    }
    console.log('Added 4 overdue checkouts (2, 4, 9 and 12 days late).');

    // ---- 4. Trip low-stock alerts on consumables ----
    const [consumables] = await pool.query("SELECT * FROM Hardware_Vault WHERE Item_Type = 'consumable' AND Reorder_Point > 0 ORDER BY Item_ID LIMIT 3");
    let alerts = 0;
    for (const c of consumables) {
        const [[cur]] = await pool.query('SELECT Current_Available FROM Hardware_Vault WHERE Item_ID = ?', [c.Item_ID]);
        const take = cur.Current_Available - c.Reorder_Point;
        if (take >= 1) {
            await pool.query('INSERT INTO Checkouts (Student_ID, Item_ID, Quantity, Due_Date) VALUES (?, ?, ?, ?)',
                [pick(students).Student_ID, c.Item_ID, take, sqlDate(daysAhead(3))]);
            alerts++;
        }
    }
    console.log(`Triggered ${alerts} low-stock alert(s).`);

    // ---- 5. Reservations ----
    const roomy = [...hardware].sort((a, b) => b.Total_Stock - a.Total_Stock).slice(0, 6);
    let reservations = 0;
    for (let i = 0; i < roomy.length; i++) {
        const item = roomy[i];
        const start = i === 0 ? 0 : 1 + rnd(10); // first one is pick-up-able today
        const [[cur]] = await pool.query('SELECT Current_Available FROM Hardware_Vault WHERE Item_ID = ?', [item.Item_ID]);
        const qty = Math.min(2, Math.floor(cur.Current_Available / 3));
        if (qty < 1) continue;
        await pool.query('INSERT INTO Reservations (Student_ID, Item_ID, Quantity, Start_Date, End_Date) VALUES (?, ?, ?, ?, ?)',
            [pick(students).Student_ID, item.Item_ID, qty, sqlDate(daysAhead(start)), sqlDate(daysAhead(start + 3 + rnd(4)))]);
        reservations++;
    }
    console.log(`Added ${reservations} reservations.`);

    // ---- 6. Projects with synonym skills (smart matchmaker demo) ----
    const projects = [
        ['Self-Driving Delivery Bot', 'self-driving'], ['Wearable Health Tracker', 'firmware'], ['Smart Door Lock', 'OpenCV'],
        ['Classroom Air Monitor', 'IoT'], ['Custom Quadcopter Frame', 'mechanical design'], ['Neural Style Mirror', 'deep learning']
    ];
    for (const [name, skill] of projects) {
        await pool.query('INSERT INTO Active_Projects (Project_Name, Missing_Skill_Needed, Creator_ID) VALUES (?, ?, ?)', [name, skill, pick(students).Student_ID]);
    }
    console.log(`Added ${projects.length} projects with synonym skills.`);
    console.log('Demo data ready. Refresh the dashboard.');
}

main().then(() => pool.end()).catch(e => { console.error('Seed failed:', e.message); pool.end(); process.exit(1); });
