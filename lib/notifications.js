// Overdue "nudges": builds messages, stores them in the Notifications outbox table,
// and (optionally) delivers them. Delivery is pluggable -- see deliver().
//
// To send real email: set SMTP/SendGrid credentials and implement the "email" branch in deliver().
// Without credentials the message is logged to the console and marked as SENT (simulated).

function buildMessage(row) {
    const days = row.Days_Overdue;
    return `Hey ${row.Name}, your ${row.Quantity} x ${row.Item_Name} (checkout #${row.Checkout_ID}) ` +
        `${days === 1 ? 'is 1 day' : `are ${days} days`} overdue. Please return ${row.Quantity === 1 ? 'it' : 'them'} to the lab today.`;
}

async function deliver(channel, to, message) {
    // Hook for real providers (SendGrid / Twilio / SMTP). Simulated for now.
    console.log(`[notify:${channel}] -> ${to}: ${message}`);
    return true;
}

/** Sends one nudge per overdue, unresolved checkout. Skips checkouts nudged within the last `cooldownHours`. */
async function runNudges(pool, { cooldownHours = 20 } = {}) {
    const [rows] = await pool.query(`
        SELECT c.Checkout_ID, c.Quantity, s.Student_ID, s.Name, s.Email, h.Item_Name,
               DATEDIFF(CURDATE(), c.Due_Date) AS Days_Overdue
        FROM Checkouts c
        JOIN Students s ON s.Student_ID = c.Student_ID
        JOIN Hardware_Vault h ON h.Item_ID = c.Item_ID
        WHERE c.Due_Date < CURDATE() AND c.Return_Status = FALSE AND c.Resolved = FALSE
          AND NOT EXISTS (
              SELECT 1 FROM Notifications n
              WHERE n.Checkout_ID = c.Checkout_ID AND n.Created_At > (NOW() - INTERVAL ? HOUR)
          )`, [cooldownHours]);

    let sent = 0;
    for (const row of rows) {
        const message = buildMessage(row);
        let status = 'SENT';
        try { await deliver('email', row.Email, message); } catch (e) { status = 'FAILED'; }
        await pool.query(
            'INSERT INTO Notifications (Student_ID, Checkout_ID, Channel, Message, Status) VALUES (?, ?, ?, ?, ?)',
            [row.Student_ID, row.Checkout_ID, 'email', message, status]
        );
        if (status === 'SENT') sent++;
    }
    return { overdue: rows.length, sent };
}

/** Runs runNudges once a day at `hour` (server local time, default 08:00). */
function startScheduler(pool, hour = 8) {
    let lastRunDay = null;
    const tick = async () => {
        const now = new Date();
        const day = now.toDateString();
        if (now.getHours() === hour && lastRunDay !== day) {
            lastRunDay = day;
            try {
                const r = await runNudges(pool);
                console.log(`[scheduler] nightly nudges: ${r.sent}/${r.overdue} sent`);
            } catch (e) { console.error('[scheduler] nudge run failed:', e.message); }
        }
    };
    return setInterval(tick, 60 * 1000);
}

module.exports = { buildMessage, runNudges, startScheduler };
