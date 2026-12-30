// node --test tests/productive_absence_test.mjs - fetch is replaced, nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.join(import.meta.dirname, '../providers/productive/productive.js');
const fake = 'data:text/javascript,' + encodeURIComponent(`
  const event = (id, name, absence_type = 'time_off') => ({ id, type: 'events', attributes: {
    name, absence_type, event_type_id: 1, limitation_type_id: 2, archived_at: null
  } });
  let sent = null;
  globalThis.fetch = async (url, o = {}) => {
    url = String(url);
    if (url.includes('/events')) {
      return new Response(JSON.stringify({ data: [event('10', 'Vacation'), event('11', 'Paternity leave'), event('12', 'Remote work', 'remote_work')] }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('/bookings/90') && (o.method || 'GET') === 'GET') {
      return new Response(JSON.stringify({ data: { id: '90', type: 'bookings',
        attributes: { ...sent.data.attributes, approved: process.env.PRODUCTIVE_TEST_APPROVED === 'true', rejected: false, canceled: false }, relationships: sent.data.relationships } }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('/bookings') && (o.method || 'GET') === 'GET') {
      return new Response(JSON.stringify({ data: globalThis.bookings || [] }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.endsWith('/bookings') && o.method === 'POST') {
      sent = JSON.parse(o.body);
      console.error('SENT ' + JSON.stringify(sent));
      return new Response(JSON.stringify({ data: { id: '90', type: 'bookings',
        attributes: { started_on: sent.data.attributes.started_on, ended_on: sent.data.attributes.ended_on,
          time: sent.data.attributes.time, booking_method_id: sent.data.attributes.booking_method_id,
          approval_status: 2, draft: false }, relationships: sent.data.relationships } }),
        { status: 201, headers: { 'content-type': 'application/json' } });
    }
    throw new Error('unexpected request ' + url + ' ' + (o.method || 'GET'));
  };
`);
const runWithEnv = (extraEnv, ...args) => spawnSync('node', ['--import', fake, cli, ...args], { encoding: 'utf8',
  env: { ...process.env, ...extraEnv, PRODUCTIVE_TOKEN: 'x', PRODUCTIVE_ORG_ID: '1', PRODUCTIVE_PERSON_ID: '9' } });
const run = (...args) => runWithEnv({}, ...args);

test('events lists only active time-off categories by default', () => {
  const r = run('events');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /10\s+Vacation/);
  assert.match(r.stdout, /11\s+Paternity leave/);
  assert.doesNotMatch(r.stdout, /Remote work/);
  assert.doesNotMatch(r.stderr, /SENT/);
});

test('absence request dry-run resolves an exact category and sends no mutation', () => {
  const r = run('absence', '--event', 'Paternity leave', '--from', '2028-04-03', '--to', '2028-04-16', '--hours-per-day', '8h');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /DRY RUN - nothing was sent/);
  assert.match(r.stdout, /event\s+11\s+Paternity leave/);
  assert.match(r.stdout, /2028-04-03.*2028-04-16/);
  assert.match(r.stdout, /480 min \(8h\)/);
  assert.doesNotMatch(r.stderr, /SENT/);
});

test('confirmed absence request posts only the selected person and event, with no default note', () => {
  const r = run('absence', '--event', '11', '--from', '2028-04-03', '--to', '2028-04-16', '--hours-per-day', '8h', '--confirm');
  assert.equal(r.status, 0, r.stderr);
  const sent = JSON.parse(r.stderr.match(/SENT (.*)/)[1]);
  assert.equal(sent.data.type, 'bookings');
  assert.deepEqual(sent.data.attributes, {
    started_on: '2028-04-03', ended_on: '2028-04-16', time: 480, booking_method_id: 1, draft: false
  });
  assert.deepEqual(sent.data.relationships.event.data, { type: 'events', id: '11' });
  assert.deepEqual(sent.data.relationships.person.data, { type: 'people', id: '9' });
  assert.match(r.stdout, /pending|Booking 90/);
});

test('reports the API approved flag after a confirmed request', () => {
  const r = runWithEnv({ PRODUCTIVE_TEST_APPROVED: 'true' }, 'absence', '--event', '11', '--from', '2028-04-03', '--to', '2028-04-16', '--hours-per-day', '8h', '--confirm');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /approved/);
});

test('confirmed total-hours absence uses the total-hours booking method', () => {
  const r = run('absence', '--event', 'Paternity leave', '--from', '2028-04-03', '--to', '2028-04-16', '--total-hours', '80h', '--confirm');
  assert.equal(r.status, 0, r.stderr);
  const sent = JSON.parse(r.stderr.match(/SENT (.*)/)[1]);
  assert.deepEqual(sent.data.attributes, {
    started_on: '2028-04-03', ended_on: '2028-04-16', total_time: 4800, booking_method_id: 3, draft: false
  });
  assert.match(r.stdout, /pending|Booking 90/);
});

test('absence request rejects both allocation modes at once', () => {
  const r = run('absence', '--event', 'Paternity leave', '--from', '2028-04-03', '--to', '2028-04-16', '--hours-per-day', '8h', '--total-hours', '80h');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /choose exactly one allocation mode/i);
  assert.doesNotMatch(r.stderr, /SENT/);
});

test('absence request rejects impossible calendar dates before looking up or submitting anything', () => {
  const r = run('absence', '--event', 'Vacation', '--from', '2027-02-30', '--to', '2027-03-01', '--hours-per-day', '8h');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /valid calendar date/i);
  assert.doesNotMatch(r.stderr, /SENT/);
});

test('absence request refuses remote-work events as time off', () => {
  const r = run('absence', '--event', 'Remote work', '--from', '2028-04-03', '--to', '2028-04-16', '--hours-per-day', '8h');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /No active time-off category/);
  assert.doesNotMatch(r.stderr, /SENT/);
});

test('absence request refuses an overlapping active request instead of duplicating it', () => {
  const overlap = { id: '77', type: 'bookings', attributes: { started_on: '2028-04-10', ended_on: '2028-04-11', canceled: false, rejected: false },
    relationships: { event: { data: { type: 'events', id: '10' } }, person: { data: { type: 'people', id: '9' } } } };
  const fakeWithOverlap = 'data:text/javascript,' + encodeURIComponent(`
    const event = { id: '10', type: 'events', attributes: { name: 'Vacation', absence_type: 'time_off', event_type_id: 1, limitation_type_id: 2, archived_at: null } };
    globalThis.fetch = async (url, o = {}) => {
      url = String(url);
      if (url.includes('/events')) return new Response(JSON.stringify({ data: [event] }), { status: 200 });
      if (url.includes('/bookings') && (o.method || 'GET') === 'GET') return new Response(JSON.stringify({ data: [${JSON.stringify(overlap)}] }), { status: 200 });
      if (url.endsWith('/bookings') && o.method === 'POST') { console.error('SENT'); return new Response('{}', { status: 201 }); }
      throw new Error('unexpected request ' + url);
    };
  `);
  const r = spawnSync('node', ['--import', fakeWithOverlap, cli, 'absence', '--event', 'Vacation', '--from', '2028-04-03', '--to', '2028-04-16', '--hours-per-day', '8h'],
    { encoding: 'utf8', env: { ...process.env, PRODUCTIVE_TOKEN: 'x', PRODUCTIVE_ORG_ID: '1', PRODUCTIVE_PERSON_ID: '9' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /overlap/i);
  assert.doesNotMatch(r.stderr, /SENT/);
});
