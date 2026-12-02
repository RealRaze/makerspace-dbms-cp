const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

async function exportData() {
    try {
        const pool = mysql.createPool({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            database: process.env.DB_NAME || 'makerspace'
        });

        const tables = ['Students', 'Hardware_Vault', 'Active_Projects', 'Checkouts'];

        for (const table of tables) {
            const [rows] = await pool.query(`SELECT * FROM ${table}`);
            if (rows.length === 0) continue;

            const header = Object.keys(rows[0]).join(',') + '\n';
            const body = rows.map(row => {
                return Object.values(row).map(val => {
                    if (val === null) return '';
                    if (typeof val === 'string') return `"${val.replace(/"/g, '""')}"`;
                    if (val instanceof Date) return val.toISOString();
                    return val;
                }).join(',');
            }).join('\n');

            fs.writeFileSync(path.join(__dirname, `${table}_Data.csv`), header + body);
            console.log(`Successfully exported ${table}_Data.csv`);
        }
        
        console.log("All data exported to CSV files successfully!");
        process.exit(0);
    } catch (err) {
        console.error("Error exporting data:", err);
        process.exit(1);
    }
}

exportData();
