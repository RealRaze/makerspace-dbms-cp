// Simple role-based auth with in-memory sessions (no external services).
//   Admin   -> logs in with ADMIN_PIN (default "admin123")
//   Student -> logs in with their Student_ID (must exist in the Students table)
const crypto = require('crypto');

const sessions = new Map(); // token -> { role, studentId, name, expires }
const TTL_MS = 8 * 60 * 60 * 1000;

function createSession(payload) {
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { ...payload, expires: Date.now() + TTL_MS });
    return token;
}

function getSession(req) {
    const header = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
    if (!token) return null;
    const s = sessions.get(token);
    if (!s) return null;
    if (s.expires < Date.now()) { sessions.delete(token); return null; }
    return { token, ...s };
}

function destroySession(token) {
    sessions.delete(token);
}

// Attach req.user if logged in, else 401.
function requireAuth(req, res, next) {
    const s = getSession(req);
    if (!s) return res.status(401).json({ error: 'Please log in' });
    req.user = s;
    next();
}

function requireAdmin(req, res, next) {
    const s = getSession(req);
    if (!s) return res.status(401).json({ error: 'Please log in' });
    if (s.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    req.user = s;
    next();
}

module.exports = { createSession, getSession, destroySession, requireAuth, requireAdmin };
