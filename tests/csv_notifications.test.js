const test = require('node:test');
const assert = require('node:assert/strict');
const { toCSV, parseCSV } = require('../lib/csv');
const { buildMessage } = require('../lib/notifications');

test('toCSV escapes commas, quotes and newlines', () => {
    const csv = toCSV([{ a: 'x,y', b: 'say "hi"', c: 'line1\nline2', d: null }]);
    assert.equal(csv, 'a,b,c,d\n"x,y","say ""hi""","line1\nline2",\n');
});

test('parseCSV round-trips toCSV output', () => {
    const rows = [{ Item_Name: 'Wire, 22AWG', Total_Stock: '5' }, { Item_Name: 'He said "ok"', Total_Stock: '9' }];
    assert.deepEqual(parseCSV(toCSV(rows)), rows);
});

test('parseCSV ignores blank lines and handles CRLF', () => {
    assert.deepEqual(parseCSV('a,b\r\n1,2\r\n\r\n3,4\r\n'), [{ a: '1', b: '2' }, { a: '3', b: '4' }]);
});

test('buildMessage pluralizes correctly', () => {
    const one = buildMessage({ Name: 'Ann', Quantity: 1, Item_Name: 'Arduino Uno', Checkout_ID: 7, Days_Overdue: 1 });
    assert.match(one, /1 x Arduino Uno/);
    assert.match(one, /is 1 day overdue/);
    assert.match(one, /return it/);
    const many = buildMessage({ Name: 'Bob', Quantity: 10, Item_Name: 'Servo', Checkout_ID: 8, Days_Overdue: 3 });
    assert.match(many, /are 3 days overdue/);
    assert.match(many, /return them/);
});
