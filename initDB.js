const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

/** Executes SQL file containing DELIMITER // blocks cleanly over mysql2. */
async function executeSqlWithDelimiters(connection, rawSql) {
    let delimiter = ';';
    let buffer = '';
    const statements = [];

    for (const line of rawSql.split(/\r?\n/)) {
        const trimmed = line.trim();
        const m = /^DELIMITER\s+(\S+)$/i.exec(trimmed);
        if (m) {
            if (buffer.trim()) statements.push(buffer.trim());
            buffer = '';
            delimiter = m[1];
            continue;
        }
        buffer += line + '\n';
        while (buffer.trimEnd().endsWith(delimiter)) {
            const stripped = buffer.trimEnd();
            const body = stripped.slice(0, stripped.length - delimiter.length).trim();
            if (body) statements.push(body);
            buffer = '';
        }
    }
    if (buffer.trim()) statements.push(buffer.trim());

    for (const stmt of statements) {
        // Skip comment-only chunks
        const withoutComments = stmt.replace(/--.*$/gm, '').trim();
        if (!withoutComments) continue;
        await connection.query(stmt);
    }
}

async function init() {
    let connection;
    try {
        console.log('Connecting to MySQL to initialize database...');
        connection = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            multipleStatements: true
        });

        const sqlPath = path.join(__dirname, 'schema.sql');
        const sql = fs.readFileSync(sqlPath, 'utf8');

        console.log('Executing schema.sql...');
        await executeSqlWithDelimiters(connection, sql);
        console.log('Database initialized successfully!');
        process.exit(0);
    } catch (err) {
        console.error('Error initializing DB:', err);
        process.exit(1);
    } finally {
        if (connection) await connection.end().catch(() => {});
    }
}

init();
