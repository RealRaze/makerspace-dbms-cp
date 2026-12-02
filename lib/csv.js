// Minimal CSV helpers (no dependencies).

function escapeCell(value) {
    if (value === null || value === undefined) return '';
    let s = value instanceof Date ? value.toISOString() : String(value);
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
}

function toCSV(rows, columns) {
    const cols = columns || (rows.length ? Object.keys(rows[0]) : []);
    const lines = [cols.map(escapeCell).join(',')];
    for (const row of rows) lines.push(cols.map(c => escapeCell(row[c])).join(','));
    return lines.join('\n') + '\n';
}

// Parses CSV text into an array of arrays. Handles quoted cells and escaped quotes.
function parseCSVRows(text) {
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (ch === '"') inQuotes = false;
            else cell += ch;
        } else if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(cell); cell = ''; }
        else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(cell); cell = '';
            if (row.some(c => c.trim() !== '')) rows.push(row);
            row = [];
        } else cell += ch;
    }
    row.push(cell);
    if (row.some(c => c.trim() !== '')) rows.push(row);
    return rows;
}

// Parses CSV text into an array of objects keyed by the header row.
function parseCSV(text) {
    const rows = parseCSVRows(text);
    if (rows.length === 0) return [];
    const header = rows[0].map(h => h.trim());
    return rows.slice(1).map(r => {
        const obj = {};
        header.forEach((h, i) => { obj[h] = (r[i] ?? '').trim(); });
        return obj;
    });
}

module.exports = { toCSV, parseCSV, parseCSVRows };
