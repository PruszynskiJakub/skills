// node --test tests/productive_absence_test.mjs - fetch is replaced, nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.join(import.meta.dirname, '../providers/productive/productive.js');
// FAKE: { bookings: already there, readBackFails, stored: attributes Productive changes on its side }
const fake = 'data:text/javascript,' + encodeURIComponent(`
  const world = JSON.parse(process.env.FAKE);
  const event = (id, name, absence_type = 'time_off') => ({ id, type: 'events', attributes: { name, absence_type, event_type_id: 1, archived_at: null } });
  const events = [event('10', 'Vacation'), event('11', 'Paternity leave'), event('12', 'Remote work', 'remote_work'), event('13', 'Sick'), event('14', 'sick')];
  let sent = null;
  globalThis.fetch = async (url, o = {}) => {
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    url = String(url);
    if (o.method === 'POST' && url.endsWith('/bookings')) {
      sent = JSON.parse(o.body).data;
      console.error('SENT ' + o.body);
      return reply(201, { data: { id: '90', type: 'bookings' } });
    }
    if (url.includes('/events')) return reply(200, { data: events });
    if (url.includes('/bookings/90')) return world.readBackFails ? reply(500, { errors: [{ detail: 'boom' }] })
      : reply(200, { data: { ...sent, id: '90', attributes: { ...sent.attributes, approved: false, ...world.stored } } });
    if (url.includes('/bookings?')) return reply(200, { data: world.bookings || [], included: events });
    throw new Error('unexpected request ' + url);
  };`);
const run = (world, ...args) => spawnSync('node', ['--import', fake, cli, ...args], { encoding: 'utf8',
  env: { ...process.env, FAKE: JSON.stringify(world), PRODUCTIVE_TOKEN: 'x', PRODUCTIVE_ORG_ID: '1', PRODUCTIVE_PERSON_ID: '9' } });
const dates = ['--from', '2028-04-03', '--to', '2028-04-16'];
const leave = ['absence', '--event', 'Paternity leave', ...dates];
const booked = (event, attributes = {}) => ({ id: '77', type: 'bookings',
  attributes: { started_on: '2028-04-10', ended_on: '2028-04-11', approved: true, ...attributes },
  relationships: { event: { data: { type: 'events', id: event } } } });
const sentBy = (r) => JSON.parse(r.stderr.match(/SENT (.*)/)[1]).data;
const refused = (r, code, message) => {
  assert.equal(r.status, code, r.stdout + r.stderr);
  assert.match(r.stderr, message);
  assert.doesNotMatch(r.stderr, /SENT/);
};

test('events lists time off, and remote work only with --all', () => {
  const r = run({}, 'events');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /11\s+Paternity leave\s+\[paid\]/);
  assert.doesNotMatch(r.stdout, /Remote work/);
  assert.match(run({}, 'events', '--all').stdout, /Remote work/);
});

test('without --confirm the request is shown and not sent', () => {
  const r = run({}, ...leave, '--hours-per-day', '8h');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /DRY RUN - nothing was sent/);
  assert.match(r.stdout, /event\s+11\s+Paternity leave/);
  assert.match(r.stdout, /2028-04-03 \.\. 2028-04-16/);
  assert.match(r.stdout, /480 min \(8h\)/);
  assert.doesNotMatch(r.stderr, /SENT/);
});

test('--confirm=false and --confirm false are not a yes, another value is an error', () => {
  for (const no of [['--confirm=false'], ['--confirm', 'false']]) {
    const r = run({}, ...leave, '--hours-per-day', '8h', ...no);
    assert.match(r.stdout, /DRY RUN/);
    assert.doesNotMatch(r.stderr, /SENT/);
  }
  refused(run({}, ...leave, '--hours-per-day', '8h', '--confirm=no'), 2, /takes no value/);
});

test('hours per day: sends this person, the category and no note of its own', () => {
  const r = run({}, ...leave, '--hours-per-day', '8h', '--confirm');
  assert.equal(r.status, 0, r.stderr);
  const sent = sentBy(r);
  assert.deepEqual(sent.attributes, { started_on: '2028-04-03', ended_on: '2028-04-16', time: 480, booking_method_id: 1, draft: false });
  assert.deepEqual(sent.relationships, { person: { data: { type: 'people', id: '9' } }, event: { data: { type: 'events', id: '11' } } });
  assert.match(r.stdout, /request 90 .*8h\/day, pending\)/);
});

test('total hours: sends the whole amount', () => {
  const r = run({}, ...leave, '--total-hours', '80h', '--confirm');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(sentBy(r).attributes, { started_on: '2028-04-03', ended_on: '2028-04-16', total_time: 4800, booking_method_id: 3, draft: false });
  assert.match(r.stdout, /80h total, pending\)/);
});

test('says what became of the request', () => {
  const status = (stored) => JSON.parse(run({ stored }, ...leave, '--hours-per-day', '8h', '--confirm', '--json').stdout).status;
  assert.equal(status({ approved: true }), 'approved');
  assert.equal(status({ rejected: true }), 'rejected');
  assert.equal(status({ approved: undefined, approval_status: 2 }), 'pending');
});

test('a decimal comma is read, a duration with an unread part is refused', () => {
  assert.match(run({}, ...leave, '--hours-per-day', '7,5h').stdout, /450 min \(7h 30m\)/);
  assert.match(run({}, ...leave, '--hours-per-day', '1h 30m').stdout, /90 min/);
  for (const bad of ['7.5.1h', '8h or so', '1h30', '25h', '0h']) refused(run({}, ...leave, '--hours-per-day', bad), 2, /hours-per-day/);
});

test('bad input exits 2 before anything is sent', () => {
  refused(run({}, ...leave), 2, /exactly one of/);
  refused(run({}, ...leave, '--hours-per-day', '8h', '--total-hours', '80h'), 2, /exactly one of/);
  refused(run({}, 'absence', ...dates, '--hours-per-day', '8h'), 2, /--event/);
  refused(run({}, 'absence', '--event', '10', '--from', '2027-02-30', '--to', '2027-03-01', '--hours-per-day', '8h'), 2, /valid calendar date/);
  refused(run({}, 'absence', '--event', '10', '--from', '2027-03-02', '--to', '2027-03-01', '--hours-per-day', '8h'), 2, /earlier/);
});

test('only one exact time-off category will do', () => {
  const as = (name) => run({}, 'absence', '--event', name, ...dates, '--hours-per-day', '8h');
  refused(as('Remote work'), 2, /No active time-off category/);
  refused(as('Paternity'), 2, /11\s+Paternity leave/);
  const twins = as('sick');
  refused(twins, 2, /13[^]*14/);
  assert.doesNotMatch(twins.stderr, /Vacation/);
});

test('time off already there refuses the request', () => {
  refused(run({ bookings: [booked('10')] }, ...leave, '--hours-per-day', '8h', '--confirm'), 4, /77 .*Vacation/);
  refused(run({ bookings: [booked('99')] }, ...leave, '--hours-per-day', '8h', '--confirm'), 4, /77 .*event 99/); // unknown category
});

test('remote work, rejected and canceled bookings are not in the way', () => {
  for (const b of [booked('12'), booked('10', { rejected: true }), booked('10', { canceled: true })]) {
    const r = run({ bookings: [b] }, ...leave, '--hours-per-day', '8h', '--confirm');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /SENT/);
  }
});

test('a filed request that cannot be read back is reported as filed', () => {
  const r = run({ readBackFails: true }, ...leave, '--hours-per-day', '8h', '--confirm');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /request 90 WAS filed.*boom.*Do not file it again/);
});

test('names what Productive stored differently', () => {
  const r = (stored, ...more) => run({ stored }, ...leave, '--hours-per-day', '8h', ...more, '--confirm');
  for (const [stored, field] of [[{ time: 240 }, 'hours'], [{ ended_on: '2028-04-15' }, 'dates'], [{ draft: true }, 'draft state']]) {
    const got = r(stored);
    assert.equal(got.status, 1);
    assert.match(got.stderr, new RegExp('request 90 WAS filed.*for: ' + field + '\\.'));
  }
  assert.match(r({ note: null }, '--note', 'a & b').stderr, /for: note\./);
  assert.equal(r({ note: '<div>a &amp; b</div>' }, '--note', 'a & b').status, 0); // same words as rich text
});
