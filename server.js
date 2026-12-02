const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
require('dotenv').config();

const { toCSV, parseCSV } = require('./lib/csv');
const { rankMatches } = require('./lib/matchmaker');
const { inferSkillsFromTitle } = require('./lib/ai');
const { createSession, destroySession, requireAuth, requireAdmin } = require('./lib/auth');
const { runNudges, startScheduler } = require('./lib/notifications');

const app = express();
const port = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || 'admin123';

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static('public'));

// Database connection pool. DATE columns come back as 'YYYY-MM-DD' strings (no timezone surprises).
const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'makerspace',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: ['DATE']
});

// ---------- helpers ----------
const wrap = fn => (req, res) => fn(req, res).catch(err => sendError(res, err));

function sendError(res, error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    if (error.code === 'ER_SIGNAL_EXCEPTION' || error.sqlState === '45000') {
        return res.status(400).json({ error: 'Not enough stock to fulfill the requested quantity' });
    }
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
        return res.status(400).json({ error: 'Unknown student or item ID' });
    }
    console.error(error);
    res.status(500).json({ error: error.message });
}

function httpError(status, message) {
    const e = new Error(message);
    e.status = status;
    return e;
}

const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const toInt = v => (Number.isInteger(Number(v)) ? Number(v) : NaN);
const todayStr = async (conn) => (await conn.query('SELECT CURDATE() AS d'))[0][0].d;

/** Units of an item already promised to ACTIVE reservations overlapping [start, end]. */
async function reservedOverlap(conn, itemId, start, end, excludeId = 0) {
    const [[row]] = await conn.query(
        `SELECT COALESCE(SUM(Quantity), 0) AS q FROM Reservations
         WHERE Item_ID = ? AND Status = 'ACTIVE' AND Start_Date <= ? AND End_Date >= ? AND Reservation_ID <> ?`,
        [itemId, end, start, excludeId]);
    return Number(row.q);
}

async function inTransaction(fn) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const result = await fn(conn);
        await conn.commit();
        return result;
    } catch (e) {
        await conn.rollback();
        throw e;
    } finally {
        conn.release();
    }
}

/** Creates a checkout (single row, with Quantity) honoring upcoming reservations. */
async function createCheckout(conn, { studentId, itemId, quantity, dueDate }) {
    const today = await todayStr(conn);
    if (dueDate < today) throw httpError(400, 'Due date cannot be in the past');
    const [[item]] = await conn.query('SELECT Item_Name, Current_Available FROM Hardware_Vault WHERE Item_ID = ? FOR UPDATE', [itemId]);
    if (!item) throw httpError(400, 'Unknown student or item ID');
    const reserved = await reservedOverlap(conn, itemId, today, dueDate);
    const free = item.Current_Available - reserved;
    if (quantity > free) {
        throw httpError(400, reserved > 0
            ? `Only ${Math.max(free, 0)} of "${item.Item_Name}" can be taken until ${dueDate} (${reserved} are reserved by others)`
            : 'Not enough stock to fulfill the requested quantity');
    }
    const [result] = await conn.query(
        'INSERT INTO Checkouts (Student_ID, Item_ID, Due_Date, Quantity) VALUES (?, ?, ?, ?)',
        [studentId, itemId, dueDate, quantity]);
    return result.insertId;
}

// =====================================================================
// Auth
// =====================================================================
app.get('/api/config', (req, res) => res.json({ pollMs: Number(process.env.POLL_MS) || 3000 }));

app.post('/api/login', wrap(async (req, res) => {
    const { role, pin, studentId } = req.body;
    if (role === 'admin') {
        if (pin !== ADMIN_PIN) throw httpError(401, 'Wrong admin PIN');
        const token = createSession({ role: 'admin', name: 'Admin' });
        return res.json({ token, role: 'admin', name: 'Admin' });
    }
    if (role === 'student') {
        const id = toInt(studentId);
        if (!id) throw httpError(400, 'Enter your numeric Student ID');
        const [[s]] = await pool.query('SELECT Student_ID, Name, Karma_Score FROM Students WHERE Student_ID = ?', [id]);
        if (!s) throw httpError(401, 'No student with that ID');
        const token = createSession({ role: 'student', studentId: s.Student_ID, name: s.Name, karma: s.Karma_Score });
        return res.json({ token, role: 'student', studentId: s.Student_ID, name: s.Name, karma: s.Karma_Score });
    }
    throw httpError(400, 'Invalid role');
}));

app.post('/api/logout', requireAuth, (req, res) => {
    destroySession(req.user.token);
    res.json({ message: 'Logged out' });
});

app.get('/api/me', requireAuth, wrap(async (req, res) => {
    const { role, studentId, name } = req.user;
    let karma = 100;
    if (role === 'student') {
        const [[s]] = await pool.query('SELECT Karma_Score FROM Students WHERE Student_ID = ?', [studentId]);
        if (s) karma = s.Karma_Score;
    }
    res.json({ role, studentId, name, karma });
}));

// =====================================================================
// Hardware
// =====================================================================
app.get('/api/hardware', requireAuth, wrap(async (req, res) => {
    const [rows] = await pool.query(`
        SELECT h.*,
               COALESCE((SELECT SUM(r.Quantity) FROM Reservations r
                         WHERE r.Item_ID = h.Item_ID AND r.Status = 'ACTIVE'
                           AND r.Start_Date <= CURDATE() AND r.End_Date >= CURDATE()), 0) AS Reserved_Today
        FROM Hardware_Vault h
        ORDER BY h.Item_ID`);
    res.json(rows);
}));

app.post('/api/hardware', requireAdmin, wrap(async (req, res) => {
    const { itemName, totalStock, itemType = 'hardware', reorderPoint = 0 } = req.body;
    const total = toInt(totalStock), rp = toInt(reorderPoint);
    if (!itemName || !(total >= 0) || !(rp >= 0)) throw httpError(400, 'Item name, stock and reorder point are required');
    if (!['hardware', 'consumable'].includes(itemType)) throw httpError(400, 'Invalid item type');
    const [r] = await pool.query(
        'INSERT INTO Hardware_Vault (Item_Name, Total_Stock, Current_Available, Item_Type, Reorder_Point) VALUES (?, ?, ?, ?, ?)',
        [itemName.trim(), total, total, itemType, rp]);
    res.status(201).json({ message: 'Item added', itemId: r.insertId });
}));

app.post('/api/hardware/:id/restock', requireAdmin, wrap(async (req, res) => {
    const amount = toInt(req.body.amount);
    if (!(amount > 0)) throw httpError(400, 'Restock amount must be a positive whole number');
    const [r] = await pool.query(
        'UPDATE Hardware_Vault SET Total_Stock = Total_Stock + ?, Current_Available = Current_Available + ? WHERE Item_ID = ?',
        [amount, amount, req.params.id]);
    if (!r.affectedRows) throw httpError(404, 'Item not found');
    // Restocked above the reorder point -> clear its open alerts
    await pool.query(
        `UPDATE Stock_Alerts a JOIN Hardware_Vault h ON h.Item_ID = a.Item_ID
         SET a.Acknowledged = TRUE
         WHERE a.Item_ID = ? AND h.Current_Available > h.Reorder_Point`, [req.params.id]);
    res.json({ message: `Restocked +${amount}` });
}));

// =====================================================================
// Students (admin directory)
// =====================================================================
app.get('/api/students', requireAdmin, wrap(async (req, res) => {
    const [rows] = await pool.query('SELECT Student_ID, Name, Primary_Skill, Availability_Status, Email FROM Students ORDER BY Student_ID');
    res.json(rows);
}));

// =====================================================================
// Checkouts / Returns / Overdue (Using Stored Procedures & Views)
// =====================================================================
app.post('/api/checkouts', requireAuth, wrap(async (req, res) => {
    const { itemId, dueDate } = req.body;
    const quantity = toInt(req.body.quantity ?? 1);
    // Students can only check out for themselves
    const studentId = req.user.role === 'student' ? req.user.studentId : toInt(req.body.studentId);
    if (!studentId || !itemId || !isDate(dueDate) || !(quantity >= 1)) {
        throw httpError(400, 'Missing required fields or invalid quantity');
    }

    const conn = await pool.getConnection();
    try {
        await conn.query(
            'CALL sp_checkout_item(?, ?, ?, ?, @out_id, @out_code, @out_msg)',
            [studentId, toInt(itemId), quantity, dueDate]
        );
        const [[result]] = await conn.query('SELECT @out_id AS checkoutId, @out_code AS statusCode, @out_msg AS message');
        if (result.statusCode >= 400) {
            throw httpError(result.statusCode, result.message);
        }
        res.status(201).json({ message: result.message, checkoutId: result.checkoutId });
    } finally {
        conn.release();
    }
}));

// Student applies for return (initiates return inspection)
app.post('/api/checkouts/:id/apply-return', requireAuth, wrap(async (req, res) => {
    const id = toInt(req.params.id);
    const notes = String(req.body.notes || 'Normal wear reported by student').trim().slice(0, 255);
    const [[c]] = await pool.query(
        'SELECT c.*, s.Name AS Student_Name, h.Item_Name FROM Checkouts c JOIN Students s ON s.Student_ID = c.Student_ID JOIN Hardware_Vault h ON h.Item_ID = c.Item_ID WHERE c.Checkout_ID = ?', [id]);
    if (!c) throw httpError(404, 'Checkout record not found');
    if (c.Return_Status) throw httpError(400, 'Item has already been returned');
    if (req.user.role === 'student' && c.Student_ID !== req.user.studentId) {
        throw httpError(403, 'That checkout belongs to another student');
    }
    if (c.Inspection_Status === 'PENDING') {
        throw httpError(400, 'Return application is already pending admin inspection');
    }

    await pool.query(
        `UPDATE Checkouts 
         SET Inspection_Status = 'PENDING', Condition_Notes = ?, Return_Requested_At = NOW() 
         WHERE Checkout_ID = ?`, [notes, id]);

    // Alert the admin in Stock_Alerts
    await pool.query(
        `INSERT INTO Stock_Alerts (Item_ID, Message) 
         VALUES (?, ?)`, 
        [c.Item_ID, `Return inspection requested: ${c.Quantity}x ${c.Item_Name} by ${c.Student_Name}. Note: ${notes}`]);

    // Audit log
    await pool.query(
        `INSERT INTO Checkout_Log (Checkout_ID, Student_ID, Item_ID, Quantity, Action)
         VALUES (?, ?, ?, ?, 'RETURN_REQUESTED')`,
        [id, c.Student_ID, c.Item_ID, c.Quantity]);

    res.json({ message: 'Return application submitted. Lab admin alerted for hardware inspection.' });
}));

// Admin approves return after physical inspection
app.post('/api/checkouts/:id/approve-return', requireAdmin, wrap(async (req, res) => {
    const id = toInt(req.params.id);
    const [[c]] = await pool.query('SELECT * FROM Checkouts WHERE Checkout_ID = ?', [id]);
    if (!c) throw httpError(404, 'Checkout record not found');
    if (c.Return_Status) throw httpError(400, 'Item has already been returned');

    const conn = await pool.getConnection();
    try {
        await conn.query('CALL sp_return_item(?, @out_code, @out_msg)', [id]);
        const [[result]] = await conn.query('SELECT @out_code AS statusCode, @out_msg AS message');
        if (result.statusCode >= 400) {
            throw httpError(result.statusCode, result.message);
        }
        await conn.query(`UPDATE Checkouts SET Inspection_Status = 'APPROVED' WHERE Checkout_ID = ?`, [id]);
        res.json({ message: 'Inspection approved: ' + result.message });
    } finally {
        conn.release();
    }
}));

// Admin flags a defect / damage
app.post('/api/checkouts/:id/reject-return', requireAdmin, wrap(async (req, res) => {
    const id = toInt(req.params.id);
    const defectReason = String(req.body.defectReason || 'Component damaged/defective upon return inspection').trim().slice(0, 255);
    const [[c]] = await pool.query(
        'SELECT c.*, s.Name AS Student_Name, h.Item_Name FROM Checkouts c JOIN Students s ON s.Student_ID = c.Student_ID JOIN Hardware_Vault h ON h.Item_ID = c.Item_ID WHERE c.Checkout_ID = ?', [id]);
    if (!c) throw httpError(404, 'Checkout record not found');
    if (c.Return_Status) throw httpError(400, 'Item has already been returned');

    // Mark as defective and resolved (archived without restoring stock)
    await pool.query(
        `UPDATE Checkouts 
         SET Inspection_Status = 'DEFECTIVE', Resolved = TRUE, Condition_Notes = ? 
         WHERE Checkout_ID = ?`, [defectReason, id]);

    // Deduct student Karma (-15 points)
    await pool.query('UPDATE Students SET Karma_Score = GREATEST(10, Karma_Score - 15) WHERE Student_ID = ?', [c.Student_ID]);

    // Critical stock alert
    await pool.query(
        `INSERT INTO Stock_Alerts (Item_ID, Message) 
         VALUES (?, ?)`,
        [c.Item_ID, `DEFECT FLAGGED: ${c.Quantity}x ${c.Item_Name} damaged by ${c.Student_Name}. Reason: ${defectReason}. Stock quarantined.`]);

    // Audit log
    await pool.query(
        `INSERT INTO Checkout_Log (Checkout_ID, Student_ID, Item_ID, Quantity, Action)
         VALUES (?, ?, ?, ?, 'DEFECT_REPORTED')`,
        [id, c.Student_ID, c.Item_ID, c.Quantity]);

    res.json({ message: 'Return rejected: Defect flagged, stock quarantined, and student penalized (-15 Karma).' });
}));

app.post('/api/checkouts/:id/return', requireAuth, wrap(async (req, res) => {
    const id = toInt(req.params.id);
    if (req.user.role === 'student') {
        const [[c]] = await pool.query('SELECT Student_ID FROM Checkouts WHERE Checkout_ID = ?', [id]);
        if (c && c.Student_ID !== req.user.studentId) throw httpError(403, 'That checkout belongs to another student');
        const notes = String(req.body.notes || 'Normal wear reported by student').trim().slice(0, 255);
        await pool.query(
            `UPDATE Checkouts SET Inspection_Status = 'PENDING', Condition_Notes = ?, Return_Requested_At = NOW() WHERE Checkout_ID = ?`,
            [notes, id]);
        const [[info]] = await pool.query(
            `SELECT c.*, s.Name AS Student_Name, h.Item_Name FROM Checkouts c JOIN Students s ON s.Student_ID = c.Student_ID JOIN Hardware_Vault h ON h.Item_ID = c.Item_ID WHERE c.Checkout_ID = ?`, [id]);
        if (info) {
            await pool.query(`INSERT INTO Stock_Alerts (Item_ID, Message) VALUES (?, ?)`,
                [info.Item_ID, `Return inspection requested: ${info.Quantity}x ${info.Item_Name} by ${info.Student_Name}. Note: ${notes}`]);
            await pool.query(`INSERT INTO Checkout_Log (Checkout_ID, Student_ID, Item_ID, Quantity, Action) VALUES (?, ?, ?, ?, 'RETURN_REQUESTED')`,
                [id, info.Student_ID, info.Item_ID, info.Quantity]);
        }
        return res.json({ message: 'Return application submitted. Lab admin alerted for hardware inspection.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.query('CALL sp_return_item(?, @out_code, @out_msg)', [id]);
        const [[result]] = await conn.query('SELECT @out_code AS statusCode, @out_msg AS message');
        if (result.statusCode >= 400) {
            throw httpError(result.statusCode, result.message);
        }
        await conn.query(`UPDATE Checkouts SET Inspection_Status = 'APPROVED' WHERE Checkout_ID = ?`, [id]);
        res.json({ message: result.message });
    } finally {
        conn.release();
    }
}));

// Active (not yet returned) checkouts. Students see only their own.
app.get('/api/checkouts/active', requireAuth, wrap(async (req, res) => {
    const own = req.user.role === 'student';
    const [rows] = await pool.query(`
        SELECT c.Checkout_ID, c.Student_ID, s.Name AS Student_Name, s.Karma_Score, h.Item_Name, c.Quantity, c.Due_Date, c.Resolved,
               c.Inspection_Status, c.Condition_Notes, c.Return_Requested_At,
               GREATEST(DATEDIFF(CURDATE(), c.Due_Date), 0) AS Days_Overdue
        FROM Checkouts c
        JOIN Students s ON c.Student_ID = s.Student_ID
        JOIN Hardware_Vault h ON c.Item_ID = h.Item_ID
        WHERE c.Return_Status = FALSE ${own ? 'AND c.Student_ID = ?' : ''}
        ORDER BY (c.Inspection_Status = 'PENDING') DESC, c.Due_Date ASC LIMIT 200`, own ? [req.user.studentId] : []);
    res.json(rows);
}));

app.get('/api/checkouts/overdue', requireAuth, wrap(async (req, res) => {
    const own = req.user.role === 'student';
    const [rows] = await pool.query(`
        SELECT Checkout_ID, Student_ID, Student_Name, Karma_Score, Item_Name, Due_Date, Quantity,
               Days_Overdue, Urgency_Level
        FROM v_overdue_leaderboard
        ${own ? 'WHERE Student_ID = ?' : ''}
        ORDER BY Days_Overdue DESC`, own ? [req.user.studentId] : []);
    res.json(rows);
}));

// Archive an overdue checkout (written off / handled offline). Stock is NOT restored.
app.post('/api/checkouts/:id/resolve', requireAdmin, wrap(async (req, res) => {
    const [r] = await pool.query(
        `UPDATE Checkouts SET Resolved = TRUE
         WHERE Checkout_ID = ? AND Return_Status = FALSE AND Resolved = FALSE AND Due_Date < CURDATE()`, [req.params.id]);
    if (!r.affectedRows) throw httpError(400, 'Only unreturned, overdue checkouts can be resolved');
    res.json({ message: 'Checkout archived as resolved' });
}));

// =====================================================================
// Reservations
// =====================================================================
app.get('/api/reservations', requireAuth, wrap(async (req, res) => {
    const own = req.user.role === 'student';
    const [rows] = await pool.query(`
        SELECT r.Reservation_ID, r.Student_ID, s.Name AS Student_Name, h.Item_Name, r.Item_ID, r.Quantity,
               r.Start_Date, r.End_Date, r.Status,
               (r.Start_Date <= CURDATE() AND r.End_Date >= CURDATE()) AS Can_Fulfill
        FROM Reservations r
        JOIN Students s ON s.Student_ID = r.Student_ID
        JOIN Hardware_Vault h ON h.Item_ID = r.Item_ID
        ${own ? 'WHERE r.Student_ID = ?' : ''}
        ORDER BY (r.Status = 'ACTIVE') DESC, r.Start_Date ASC LIMIT 200`, own ? [req.user.studentId] : []);
    res.json(rows);
}));

app.post('/api/reservations', requireAuth, wrap(async (req, res) => {
    const { itemId, startDate, endDate } = req.body;
    const quantity = toInt(req.body.quantity ?? 1);
    const studentId = req.user.role === 'student' ? req.user.studentId : toInt(req.body.studentId);
    if (!studentId || !itemId || !isDate(startDate) || !isDate(endDate) || !(quantity >= 1)) {
        throw httpError(400, 'Missing or invalid reservation fields');
    }
    if (endDate < startDate) throw httpError(400, 'End date must be on or after the start date');

    const id = await inTransaction(async conn => {
        const today = await todayStr(conn);
        if (startDate < today) throw httpError(400, 'Start date cannot be in the past');
        const [[item]] = await conn.query('SELECT Item_Name, Total_Stock FROM Hardware_Vault WHERE Item_ID = ? FOR UPDATE', [itemId]);
        if (!item) throw httpError(400, 'Unknown student or item ID');

        // Units still out on loan that won't be back before the window starts (or are already overdue)
        const [[out]] = await conn.query(
            `SELECT COALESCE(SUM(Quantity), 0) AS q FROM Checkouts
             WHERE Item_ID = ? AND Return_Status = FALSE AND (Due_Date >= ? OR Due_Date < CURDATE())`, [itemId, startDate]);
        const reserved = await reservedOverlap(conn, itemId, startDate, endDate);
        const capacity = item.Total_Stock - Number(out.q) - reserved;
        if (quantity > capacity) {
            throw httpError(400, `Only ${Math.max(capacity, 0)} of "${item.Item_Name}" can be reserved for ${startDate} \u2192 ${endDate}`);
        }
        const [r] = await conn.query(
            'INSERT INTO Reservations (Student_ID, Item_ID, Quantity, Start_Date, End_Date) VALUES (?, ?, ?, ?, ?)',
            [studentId, itemId, quantity, startDate, endDate]);
        return r.insertId;
    });
    res.status(201).json({ message: 'Reservation confirmed', reservationId: id });
}));

app.post('/api/reservations/:id/cancel', requireAuth, wrap(async (req, res) => {
    const id = toInt(req.params.id);
    const own = req.user.role === 'student';
    const [r] = await pool.query(
        `UPDATE Reservations SET Status = 'CANCELLED' WHERE Reservation_ID = ? AND Status = 'ACTIVE' ${own ? 'AND Student_ID = ?' : ''}`,
        own ? [id, req.user.studentId] : [id]);
    if (!r.affectedRows) throw httpError(400, 'Reservation not found, not yours, or no longer active');
    res.json({ message: 'Reservation cancelled' });
}));

// Hand over reserved items: converts the reservation into a real checkout (due on the reservation's end date)
app.post('/api/reservations/:id/fulfill', requireAdmin, wrap(async (req, res) => {
    const checkoutId = await inTransaction(async conn => {
        const [[r]] = await conn.query(
            `SELECT * FROM Reservations WHERE Reservation_ID = ? AND Status = 'ACTIVE' FOR UPDATE`, [req.params.id]);
        if (!r) throw httpError(400, 'Reservation not found or no longer active');
        const today = await todayStr(conn);
        if (r.Start_Date > today) throw httpError(400, `Reservation starts on ${r.Start_Date}; it can't be picked up yet`);
        // Mark fulfilled first so it no longer counts against its own stock
        await conn.query(`UPDATE Reservations SET Status = 'FULFILLED' WHERE Reservation_ID = ?`, [r.Reservation_ID]);
        const dueDate = r.End_Date < today ? today : r.End_Date;
        return createCheckout(conn, { studentId: r.Student_ID, itemId: r.Item_ID, quantity: r.Quantity, dueDate });
    });
    res.json({ message: 'Reservation fulfilled', checkoutId });
}));

// =====================================================================
// Projects & matchmaker
// =====================================================================
app.get('/api/projects', requireAuth, wrap(async (req, res) => {
    const [rows] = await pool.query(`
        SELECT p.Project_ID, p.Project_Name, p.Missing_Skill_Needed, p.Creator_ID, s.Name AS Creator_Name
        FROM Active_Projects p LEFT JOIN Students s ON s.Student_ID = p.Creator_ID
        ORDER BY p.Project_ID DESC`);
    res.json(rows);
}));

app.post('/api/projects', requireAuth, wrap(async (req, res) => {
    const { projectName, missingSkill } = req.body;
    const creatorId = req.user.role === 'student' ? req.user.studentId : toInt(req.body.creatorId);
    if (!projectName || !missingSkill || !creatorId) throw httpError(400, 'Missing required fields');
    const [result] = await pool.query(
        'INSERT INTO Active_Projects (Project_Name, Missing_Skill_Needed, Creator_ID) VALUES (?, ?, ?)',
        [projectName.trim(), missingSkill.trim(), creatorId]);

    // Compute immediate smart matches for the new project
    const [students] = await pool.query(`
        SELECT s.Student_ID, s.Name, s.Primary_Skill, s.Availability_Status,
               GROUP_CONCAT(DISTINCT k.Skill_Name SEPARATOR '||') AS Extra_Skills
        FROM Students s
        LEFT JOIN Student_Skills ss ON ss.Student_ID = s.Student_ID
        LEFT JOIN Skills k ON k.Skill_ID = ss.Skill_ID
        GROUP BY s.Student_ID`);
    const studentList = students.map(s => ({
        ...s,
        All_Skills: [s.Primary_Skill, ...(s.Extra_Skills ? s.Extra_Skills.split('||') : [])].filter(Boolean)
    }));
    const [matched] = rankMatches([{
        Project_ID: result.insertId,
        Project_Name: projectName.trim(),
        Missing_Skill_Needed: missingSkill.trim(),
        Creator_ID: creatorId
    }], studentList);

    res.status(201).json({
        message: 'Project created',
        projectId: result.insertId,
        projectName: projectName.trim(),
        missingSkill: missingSkill.trim(),
        matches: (matched && matched.candidates) || []
    });
}));

app.get('/api/students/match', requireAuth, wrap(async (req, res) => {
    const skill = req.query.skill;
    if (!skill) throw httpError(400, 'Skill query parameter is required');
    const [rows] = await pool.query('SELECT * FROM Students WHERE Primary_Skill = ? AND Availability_Status = TRUE', [skill]);
    res.json(rows);
}));

// Original exact-match recommendations
app.get('/api/projects/recommendations', requireAuth, wrap(async (req, res) => {
    const [rows] = await pool.query(`
        SELECT p.Project_Name, p.Missing_Skill_Needed, s.Name AS Recommended_Student, s.Student_ID
        FROM Active_Projects p
        JOIN Students s ON p.Missing_Skill_Needed = s.Primary_Skill
        WHERE s.Availability_Status = TRUE`);
    res.json(rows);
}));

// Smart (synonym-aware, ranked) matches (Newest projects FIRST)
app.get('/api/projects/smart-matches', requireAuth, wrap(async (req, res) => {
    const [projects] = await pool.query('SELECT Project_ID, Project_Name, Missing_Skill_Needed, Creator_ID FROM Active_Projects ORDER BY Project_ID DESC');
    const [students] = await pool.query(`
        SELECT s.Student_ID, s.Name, s.Primary_Skill, s.Availability_Status,
               GROUP_CONCAT(DISTINCT k.Skill_Name SEPARATOR '||') AS Extra_Skills
        FROM Students s
        LEFT JOIN Student_Skills ss ON ss.Student_ID = s.Student_ID
        LEFT JOIN Skills k ON k.Skill_ID = ss.Skill_ID
        GROUP BY s.Student_ID`);
    const studentList = students.map(s => ({
        ...s,
        All_Skills: [s.Primary_Skill, ...(s.Extra_Skills ? s.Extra_Skills.split('||') : [])].filter(Boolean)
    }));
    res.json(rankMatches(projects, studentList));
}));

// GET /api/projects/bom-feasibility — Query the v_project_bom_feasibility view
app.get('/api/projects/bom-feasibility', requireAuth, wrap(async (req, res) => {
    const [rows] = await pool.query('SELECT * FROM v_project_bom_feasibility');
    const order = { 'READY_TO_BUILD': 1, 'PARTS_SHORTAGE': 2, 'NO_BOM_DEFINED': 3 };
    rows.sort((a, b) => (order[a.Build_Readiness] || 99) - (order[b.Build_Readiness] || 99) || (b.Total_BOM_Items - a.Total_BOM_Items));
    res.json(rows);
}));

// GET /api/ai/suggest-skills — NLP heuristic inference from project title
app.get('/api/ai/suggest-skills', requireAuth, (req, res) => {
    const title = req.query.title || '';
    res.json(inferSkillsFromTitle(title));
});

// GET /api/skills — Catalog of normalized skills
app.get('/api/skills', requireAuth, wrap(async (req, res) => {
    const [rows] = await pool.query(`
        SELECT k.*, COUNT(sk.Student_ID) AS Student_Count
        FROM Skills k
        LEFT JOIN Student_Skills sk ON sk.Skill_ID = k.Skill_ID
        GROUP BY k.Skill_ID
        ORDER BY k.Category, k.Skill_Name`);
    res.json(rows);
}));

// =====================================================================
// Scanner (RFID / barcode): STU-<id> or ITM-<id>
// =====================================================================
app.get('/api/scan/:code', requireAuth, wrap(async (req, res) => {
    const m = /^(STU|ITM)-?(\d+)$/i.exec(String(req.params.code).trim());
    if (!m) throw httpError(400, 'Unrecognized code. Expected STU-<id> or ITM-<id>');
    const id = Number(m[2]);
    if (m[1].toUpperCase() === 'STU') {
        const [[s]] = await pool.query('SELECT Student_ID, Name FROM Students WHERE Student_ID = ?', [id]);
        if (!s) throw httpError(404, `No student with ID ${id}`);
        return res.json({ type: 'student', id: s.Student_ID, name: s.Name });
    }
    const [[h]] = await pool.query('SELECT Item_ID, Item_Name, Current_Available FROM Hardware_Vault WHERE Item_ID = ?', [id]);
    if (!h) throw httpError(404, `No item with ID ${id}`);
    res.json({ type: 'item', id: h.Item_ID, name: h.Item_Name, available: h.Current_Available });
}));

// =====================================================================
// Admin: log, alerts, notifications, analytics
// =====================================================================
app.get('/api/log', requireAdmin, wrap(async (req, res) => {
    const limit = Math.min(toInt(req.query.limit) || 100, 500);
    const [rows] = await pool.query(`
        SELECT l.Log_ID, l.Checkout_ID, l.Action, l.Quantity, l.Logged_At, s.Name AS Student_Name, h.Item_Name
        FROM Checkout_Log l
        LEFT JOIN Students s ON s.Student_ID = l.Student_ID
        LEFT JOIN Hardware_Vault h ON h.Item_ID = l.Item_ID
        ORDER BY l.Log_ID DESC LIMIT ?`, [limit]);
    res.json(rows);
}));

app.get('/api/alerts', requireAdmin, wrap(async (req, res) => {
    const [rows] = await pool.query(`
        SELECT a.Alert_ID, a.Item_ID, a.Message, a.Created_At, h.Current_Available, h.Reorder_Point
        FROM Stock_Alerts a JOIN Hardware_Vault h ON h.Item_ID = a.Item_ID
        WHERE a.Acknowledged = FALSE ORDER BY a.Alert_ID DESC`);
    res.json(rows);
}));

app.post('/api/alerts/:id/ack', requireAdmin, wrap(async (req, res) => {
    await pool.query('UPDATE Stock_Alerts SET Acknowledged = TRUE WHERE Alert_ID = ?', [req.params.id]);
    res.json({ message: 'Alert acknowledged' });
}));

app.get('/api/notifications', requireAdmin, wrap(async (req, res) => {
    const [rows] = await pool.query(`
        SELECT n.Notif_ID, n.Checkout_ID, n.Channel, n.Message, n.Status, n.Created_At, s.Name AS Student_Name
        FROM Notifications n JOIN Students s ON s.Student_ID = n.Student_ID
        ORDER BY n.Notif_ID DESC LIMIT 100`);
    res.json(rows);
}));

app.post('/api/notifications/run', requireAdmin, wrap(async (req, res) => {
    const r = await runNudges(pool, { cooldownHours: req.body.force ? 0 : 20 });
    res.json({ message: `Sent ${r.sent} nudge(s) for ${r.overdue} overdue checkout(s)`, ...r });
}));

app.get('/api/analytics', requireAdmin, wrap(async (req, res) => {
    const [[stats]] = await pool.query(`
        SELECT
          (SELECT COUNT(*) FROM Hardware_Vault) AS Items,
          (SELECT COALESCE(SUM(Total_Stock),0) FROM Hardware_Vault) AS Units,
          (SELECT COUNT(*) FROM Checkouts WHERE Return_Status = FALSE) AS Active_Checkouts,
          (SELECT COUNT(*) FROM Checkouts WHERE Return_Status = FALSE AND Resolved = FALSE AND Due_Date < CURDATE()) AS Overdue,
          (SELECT COUNT(*) FROM Reservations WHERE Status = 'ACTIVE') AS Active_Reservations,
          (SELECT COUNT(*) FROM Stock_Alerts WHERE Acknowledged = FALSE) AS Open_Alerts`);

    const [items] = await pool.query(`
        SELECT h.Item_ID, h.Item_Name, h.Item_Type, h.Total_Stock, h.Current_Available,
               COALESCE(SUM(c.Quantity), 0) AS Borrowed_All,
               COALESCE(SUM(CASE WHEN c.Checkout_Date >= (NOW() - INTERVAL 30 DAY) THEN c.Quantity END), 0) AS Borrowed_30d
        FROM Hardware_Vault h LEFT JOIN Checkouts c ON c.Item_ID = h.Item_ID
        GROUP BY h.Item_ID ORDER BY Borrowed_All DESC`);

    const [daily] = await pool.query(`
        SELECT DATE(Checkout_Date) AS Day, SUM(Quantity) AS Units, COUNT(*) AS Checkouts
        FROM Checkouts WHERE Checkout_Date >= (CURDATE() - INTERVAL 13 DAY)
        GROUP BY DATE(Checkout_Date) ORDER BY Day`);

    const heat = items.map(i => ({
        ...i,
        Utilization: i.Total_Stock ? Math.round(((i.Total_Stock - i.Current_Available) / i.Total_Stock) * 100) : 0,
        Demand_Ratio: i.Total_Stock ? +(i.Borrowed_30d / i.Total_Stock).toFixed(2) : 0
    }));

    const recommendations = [];
    for (const i of heat) {
        if (i.Utilization >= 80 || i.Demand_Ratio >= 1.5) {
            const extra = Math.max(1, Math.ceil(i.Total_Stock * 0.5));
            recommendations.push({ Item_Name: i.Item_Name, Type: 'BUY', Detail: `${i.Utilization}% in use, ${i.Borrowed_30d} units borrowed in 30 days. Suggest +${extra} units.` });
        } else if (i.Borrowed_30d === 0 && i.Borrowed_All === 0) {
            recommendations.push({ Item_Name: i.Item_Name, Type: 'IDLE', Detail: 'Never borrowed. Skip purchases of this item.' });
        }
    }
    res.json({ stats, topItems: heat.slice(0, 10), heat, daily, recommendations: recommendations.slice(0, 15) });
}));

// =====================================================================
// Export / Import
// =====================================================================
const EXPORTABLE = {
    hardware: 'Hardware_Vault', students: 'Students', projects: 'Active_Projects',
    checkouts: 'Checkouts', log: 'Checkout_Log', reservations: 'Reservations'
};

app.get('/api/export/:table', requireAdmin, wrap(async (req, res) => {
    const table = EXPORTABLE[req.params.table];
    if (!table) throw httpError(404, `Unknown table. Choose one of: ${Object.keys(EXPORTABLE).join(', ')}`);
    const [rows] = await pool.query(`SELECT * FROM \`${table}\``);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.table}.csv"`);
    res.send(toCSV(rows));
}));

// Import hardware from CSV text (or pre-parsed rows). Validates every row; inserts the valid ones.
app.post('/api/import/hardware', requireAdmin, wrap(async (req, res) => {
    const rows = typeof req.body.csv === 'string' ? parseCSV(req.body.csv)
        : Array.isArray(req.body.rows) ? req.body.rows : null;
    if (!rows || !rows.length) throw httpError(400, 'No rows to import');
    if (rows.length > 1000) throw httpError(400, 'Import at most 1000 rows at a time');

    const [existing] = await pool.query('SELECT LOWER(Item_Name) AS n FROM Hardware_Vault');
    const seen = new Set(existing.map(e => e.n));
    const errors = [];
    const valid = [];
    rows.forEach((r, idx) => {
        const line = idx + 2; // +1 header, +1 for 1-based
        const name = String(r.Item_Name || '').trim();
        const total = toInt(r.Total_Stock);
        const type = (r.Item_Type || 'hardware').toLowerCase();
        const rp = toInt(r.Reorder_Point || 0);
        if (!name) return errors.push(`Row ${line}: missing Item_Name`);
        if (!(total >= 0)) return errors.push(`Row ${line} (${name}): Total_Stock must be a whole number >= 0`);
        if (!['hardware', 'consumable'].includes(type)) return errors.push(`Row ${line} (${name}): Item_Type must be hardware or consumable`);
        if (!(rp >= 0)) return errors.push(`Row ${line} (${name}): Reorder_Point must be a whole number >= 0`);
        if (seen.has(name.toLowerCase())) return errors.push(`Row ${line} (${name}): already exists, skipped`);
        seen.add(name.toLowerCase());
        valid.push([name, total, total, type, rp]);
    });
    if (valid.length) {
        await pool.query('INSERT INTO Hardware_Vault (Item_Name, Total_Stock, Current_Available, Item_Type, Reorder_Point) VALUES ?', [valid]);
    }
    res.json({ message: `Imported ${valid.length} of ${rows.length} rows`, imported: valid.length, errors });
}));

// =====================================================================
if (require.main === module) {
    app.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
        if (process.env.NODE_ENV !== 'test') startScheduler(pool, Number(process.env.NUDGE_HOUR ?? 8));
    });
}

module.exports = { app, pool };
