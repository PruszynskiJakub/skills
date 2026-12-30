#!/usr/bin/env node
/*
 * productive.js - a small CLI over the Productive.io API, scoped to one person.
 *
 * Credentials come from the environment and nowhere else:
 *   PRODUCTIVE_TOKEN      API token
 *   PRODUCTIVE_ORG_ID     organization id
 *   PRODUCTIVE_PERSON_ID  the one person this CLI is allowed to act as
 *
 * Every read and write is pinned to PRODUCTIVE_PERSON_ID. There is no way to ask
 * about somebody else, and passing --person is refused rather than ignored.
 *
 * Mutations are a dry run unless --confirm is given.
 *
 * Node 18+ (global fetch). Zero dependencies.
 */

'use strict';

const API = 'https://api.productive.io/api/v2/';
const PAGE = 200;

// Exit codes, so a caller can branch without parsing prose.
const EXIT_OK = 0;
const EXIT_ERROR = 1;      // API or runtime failure
const EXIT_UNRESOLVED = 2; // a name matched zero or several things
const EXIT_CONFIG = 3;     // environment not set up
const EXIT_REFUSED = 4;    // asked to step outside the preselected person

class CliError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code || EXIT_ERROR;
  }
}

// ------------------------------------------------------------------ config

function loadEnv() {
  const token = process.env.PRODUCTIVE_TOKEN;
  const orgId = process.env.PRODUCTIVE_ORG_ID;
  const personId = process.env.PRODUCTIVE_PERSON_ID;

  const missing = [];
  if (!token) missing.push('PRODUCTIVE_TOKEN');
  if (!orgId) missing.push('PRODUCTIVE_ORG_ID');
  if (!personId) missing.push('PRODUCTIVE_PERSON_ID');

  if (missing.length) {
    throw new CliError(
      'Missing environment variable' + (missing.length > 1 ? 's' : '') + ': ' + missing.join(', ') +
      '\nThis CLI reads credentials from the environment only; it never stores them on disk.',
      EXIT_CONFIG
    );
  }
  return { token: token, orgId: orgId, personId: String(personId) };
}

// ------------------------------------------------------------------ http

function headers(cfg) {
  return {
    'X-Auth-Token': cfg.token,
    'X-Organization-Id': String(cfg.orgId),
    'Content-Type': 'application/vnd.api+json',
    Accept: 'application/vnd.api+json'
  };
}

function describeApiError(status, text) {
  let detail = '';
  try {
    const parsed = JSON.parse(text);
    if (parsed && Array.isArray(parsed.errors) && parsed.errors.length) {
      detail = parsed.errors
        .map(function (e) { return e.detail || e.title || ''; })
        .filter(Boolean)
        .join('; ');
    }
  } catch (e) { /* not JSON, fall through to the raw body */ }
  if (!detail) detail = (text || '').slice(0, 300);
  if (status === 401 || status === 403) {
    detail += ' (check PRODUCTIVE_TOKEN and PRODUCTIVE_ORG_ID)';
  }
  return 'Productive API ' + status + ': ' + detail;
}

async function request(cfg, path, options) {
  const opts = options || {};
  const init = { method: opts.method || 'GET', headers: headers(cfg) };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

  let res;
  try {
    res = await fetch(API + path, init);
  } catch (e) {
    throw new CliError('Could not reach Productive: ' + ((e && e.message) || e), EXIT_ERROR);
  }

  const text = await res.text();
  if (!res.ok) throw new CliError(describeApiError(res.status, text), EXIT_ERROR);
  if (!text) return { data: null, included: [] };

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new CliError('Productive returned a response that is not JSON.', EXIT_ERROR);
  }
  if (!parsed.included) parsed.included = [];
  return parsed;
}

// Walks every page and returns the merged data + included.
async function requestAll(cfg, path) {
  const sep = path.indexOf('?') === -1 ? '?' : '&';
  const data = [];
  const included = [];
  let page = 1;
  let total = null;

  for (;;) {
    const url = path + sep + 'page[size]=' + PAGE + '&page[number]=' + page;
    const body = await request(cfg, url);
    const chunk = body.data || [];
    data.push.apply(data, chunk);
    included.push.apply(included, body.included || []);
    if (total === null && body.meta && typeof body.meta.total_count === 'number') {
      total = body.meta.total_count;
    }
    if (chunk.length < PAGE) break;
    page += 1;
    if (page > 50) break; // a hard stop; nothing here should ever be that large
  }

  if (total === null) total = data.length;
  return { data: data, included: included, total: total };
}

// ------------------------------------------------------------------ args

const BOOLEAN_FLAGS = [
  'json', 'confirm', 'mine', 'all', 'any', 'today', 'week', 'month',
  'yesterday', 'help', 'version'
];

// Refusing these is the point of the tool: one person, nobody else.
const FORBIDDEN_FLAGS = ['person', 'person-id', 'personid', 'user', 'user-id', 'assignee'];

function parseArgs(argv) {
  const flags = {};
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--') {
      positional.push.apply(positional, argv.slice(i + 1));
      break;
    }

    if (arg.startsWith('--')) {
      let key = arg.slice(2);
      let value = null;
      const eq = key.indexOf('=');
      if (eq !== -1) {
        value = key.slice(eq + 1);
        key = key.slice(0, eq);
      }
      if (FORBIDDEN_FLAGS.indexOf(key.toLowerCase()) !== -1) {
        throw new CliError(
          'Refusing --' + key + '. This CLI is permanently scoped to the person in ' +
          'PRODUCTIVE_PERSON_ID and cannot read or write anybody else\'s data.',
          EXIT_REFUSED
        );
      }
      if (value === null) {
        if (BOOLEAN_FLAGS.indexOf(key) !== -1) {
          value = true;
        } else {
          value = argv[i + 1];
          if (value === undefined || String(value).startsWith('--')) {
            throw new CliError('--' + key + ' needs a value.', EXIT_ERROR);
          }
          i += 1;
        }
      }
      flags[key] = value;
      continue;
    }

    if (arg.startsWith('-') && arg.length > 1) {
      const short = { t: 'time', s: 'service', d: 'date', n: 'note', q: 'search', h: 'help', j: 'json' };
      const key = short[arg.slice(1)];
      if (!key) throw new CliError('Unknown option ' + arg, EXIT_ERROR);
      if (key === 'help' || key === 'json') {
        flags[key] = true;
      } else {
        const value = argv[i + 1];
        if (value === undefined) throw new CliError(arg + ' needs a value.', EXIT_ERROR);
        flags[key] = value;
        i += 1;
      }
      continue;
    }

    positional.push(arg);
  }

  return { flags: flags, positional: positional };
}

// ------------------------------------------------------------------ format

function pad(str, width) {
  str = String(str === null || str === undefined ? '' : str);
  return str.length >= width ? str : str + ' '.repeat(width - str.length);
}

function padStart(str, width) {
  str = String(str === null || str === undefined ? '' : str);
  return str.length >= width ? str : ' '.repeat(width - str.length) + str;
}

// Minutes -> "2h 30m". Productive stores every duration in minutes.
function humanMinutes(mins) {
  const m = Number(mins) || 0;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h && rest) return h + 'h ' + rest + 'm';
  if (h) return h + 'h';
  return rest + 'm';
}

function humanHours(mins) {
  const m = Number(mins) || 0;
  if (!m) return '0h';
  return (m / 60).toFixed(m % 60 === 0 ? 0 : 1) + 'h';
}

// Accepts 2h, 1h30m, 1:30, 90, 90m, 1.5h -> minutes.
function parseDuration(input) {
  if (input === undefined || input === null) return null;
  const raw = String(input).trim().toLowerCase();
  if (!raw) return null;

  let match = raw.match(/^(\d{1,2}):([0-5]\d)$/);
  if (match) return Number(match[1]) * 60 + Number(match[2]);

  if (/^\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    // A bare number is minutes; that matches what the API stores.
    return Math.round(n);
  }

  let total = 0;
  let matched = false;
  const re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)/g;
  let hit;
  while ((hit = re.exec(raw)) !== null) {
    matched = true;
    const value = Number(hit[1]);
    total += hit[2].startsWith('h') ? value * 60 : value;
  }
  if (!matched) return null;
  return Math.round(total);
}

function pad2(n) { return n < 10 ? '0' + n : String(n); }

function toIsoDate(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function today() { return toIsoDate(new Date()); }

function shiftDays(iso, days) {
  const parts = iso.split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

function assertIsoDate(value, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    throw new CliError((label || 'Date') + ' must look like YYYY-MM-DD (got "' + value + '").', EXIT_ERROR);
  }
  const parts = String(value).split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]) {
    throw new CliError((label || 'Date') + ' must be a valid calendar date (got "' + value + '").', EXIT_ERROR);
  }
  return String(value);
}

// Resolves the date window for `time` from the various convenience flags.
function dateRange(flags) {
  if (flags.from || flags.to) {
    const from = assertIsoDate(flags.from || flags.to, '--from');
    const to = assertIsoDate(flags.to || flags.from, '--to');
    return { from: from, to: to, label: from === to ? from : from + ' .. ' + to };
  }
  if (flags.date) {
    const d = assertIsoDate(flags.date, '--date');
    return { from: d, to: d, label: d };
  }
  if (flags.yesterday) {
    const d = shiftDays(today(), -1);
    return { from: d, to: d, label: d + ' (yesterday)' };
  }
  if (flags.week) {
    const now = new Date();
    const dow = (now.getDay() + 6) % 7; // Monday = 0
    const from = shiftDays(today(), -dow);
    return { from: from, to: today(), label: 'this week (' + from + ' .. ' + today() + ')' };
  }
  if (flags.month) {
    const now = new Date();
    const from = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-01';
    return { from: from, to: today(), label: 'this month (' + from + ' .. ' + today() + ')' };
  }
  if (flags.days) {
    const n = Number(flags.days);
    if (!Number.isFinite(n) || n < 1) throw new CliError('--days must be a positive number.', EXIT_ERROR);
    const from = shiftDays(today(), -(n - 1));
    return { from: from, to: today(), label: 'last ' + n + ' days' };
  }
  const d = today();
  return { from: d, to: d, label: d + ' (today)' };
}

function output(flags, jsonValue, renderText) {
  if (flags.json) {
    process.stdout.write(JSON.stringify(jsonValue, null, 2) + '\n');
  } else {
    renderText();
  }
}

// Builds a lookup of included resources by "type:id".
function indexIncluded(included) {
  const map = {};
  (included || []).forEach(function (item) {
    map[item.type + ':' + item.id] = item;
  });
  return map;
}

function relId(resource, name) {
  const rel = resource.relationships && resource.relationships[name];
  return (rel && rel.data && rel.data.id) || null;
}

function nameOf(resource) {
  if (!resource) return null;
  const a = resource.attributes || {};
  return a.name || a.title || null;
}

// ------------------------------------------------------------------ person scoping

// Every list of time entries goes through here, so the person filter cannot be forgotten.
function myTimeEntriesPath(cfg, from, to, extra) {
  let path = 'time_entries?filter[person_id]=' + encodeURIComponent(cfg.personId) +
    '&filter[after]=' + from + '&filter[before]=' + to +
    '&include=service,task&sort=-date';
  if (extra) path += extra;
  return path;
}

async function fetchEntry(cfg, id) {
  const body = await request(cfg, 'time_entries/' + encodeURIComponent(id) + '?include=service,task,person');
  if (!body.data) throw new CliError('Time entry ' + id + ' not found.', EXIT_UNRESOLVED);
  return body;
}

// The ownership gate for edit and delete: never touch another person's entry.
function assertOwned(cfg, entry) {
  const owner = relId(entry, 'person');
  if (owner === null) {
    // Productive drops relationship linkage unless the relationship is included,
    // so a missing owner means "unknown", never "mine". Fail closed.
    throw new CliError(
      'Could not confirm who owns time entry ' + entry.id + '. Refusing to touch it.',
      EXIT_REFUSED
    );
  }
  if (String(owner) !== String(cfg.personId)) {
    throw new CliError(
      'Time entry ' + entry.id + ' belongs to person ' + owner + ', not to you (' + cfg.personId + '). Refusing.',
      EXIT_REFUSED
    );
  }
}

// ------------------------------------------------------------------ my services

// The services this person has actually logged time to, newest first.
async function myServices(cfg, days) {
  const window = Number(days) || 90;
  const from = shiftDays(today(), -window);
  const entries = await requestAll(cfg, myTimeEntriesPath(cfg, from, today()));

  const stats = {};
  const order = [];
  entries.data.forEach(function (entry) {
    const sid = relId(entry, 'service');
    if (!sid) return;
    if (!stats[sid]) {
      stats[sid] = { id: sid, minutes: 0, entries: 0, lastDate: null };
      order.push(sid);
    }
    stats[sid].minutes += Number(entry.attributes.time) || 0;
    stats[sid].entries += 1;
    const d = entry.attributes.date;
    if (!stats[sid].lastDate || d > stats[sid].lastDate) stats[sid].lastDate = d;
  });

  if (!order.length) return [];

  // The deal link is only exposed on the collection endpoint, not on services/:id.
  const detail = await requestAll(
    cfg,
    'services?filter[id]=' + order.join(',') + '&include=deal'
  );
  const inc = indexIncluded(detail.included);

  const byId = {};
  detail.data.forEach(function (svc) {
    const dealId = relId(svc, 'deal');
    byId[svc.id] = {
      id: svc.id,
      name: nameOf(svc),
      budget_id: dealId,
      budget_name: dealId ? nameOf(inc['deals:' + dealId]) : null
    };
  });

  return order
    .map(function (sid) {
      const base = byId[sid] || { id: sid, name: null, budget_id: null, budget_name: null };
      return Object.assign({}, base, {
        minutes: stats[sid].minutes,
        entries: stats[sid].entries,
        last_date: stats[sid].lastDate
      });
    })
    .sort(function (a, b) { return b.minutes - a.minutes; });
}

// ------------------------------------------------------------------ resolution

// Turns "software dev" or "11938678" into exactly one service, or fails loudly.
async function resolveService(cfg, input, opts) {
  const options = opts || {};
  const raw = String(input).trim();

  if (/^\d+$/.test(raw)) {
    const body = await request(cfg, 'services/' + raw);
    if (!body.data) throw new CliError('No service with id ' + raw + '.', EXIT_UNRESOLVED);
    return { id: body.data.id, name: nameOf(body.data) };
  }

  const needle = raw.toLowerCase();

  // Prefer the handful of services this person actually uses.
  if (!options.any) {
    const mine = await myServices(cfg, options.days || 180);
    const hits = mine.filter(function (s) {
      return (s.name || '').toLowerCase().indexOf(needle) !== -1;
    });
    if (hits.length === 1) return { id: hits[0].id, name: hits[0].name, budget_name: hits[0].budget_name };
    if (hits.length > 1) {
      throw new CliError(
        '"' + raw + '" matches ' + hits.length + ' services you have used:\n' +
        hits.map(function (s) { return '  ' + pad(s.id, 10) + s.name; }).join('\n') +
        '\nNarrow the name or pass a numeric id.',
        EXIT_UNRESOLVED
      );
    }
    if (mine.length) {
      throw new CliError(
        '"' + raw + '" matches none of the services you have logged time to:\n' +
        mine.map(function (s) { return '  ' + pad(s.id, 10) + s.name; }).join('\n') +
        '\nPass --any to search every service in the organization, or use a numeric id.',
        EXIT_UNRESOLVED
      );
    }
  }

  // --any (or no history at all): search the whole organization, server side.
  const found = await requestAll(cfg, 'services?filter[query]=' + encodeURIComponent(raw) + '&include=deal');
  const inc = indexIncluded(found.included);
  const exact = found.data.filter(function (s) { return (nameOf(s) || '').toLowerCase() === needle; });
  const pool = exact.length ? exact : found.data;

  if (!pool.length) throw new CliError('No service matches "' + raw + '".', EXIT_UNRESOLVED);
  if (pool.length > 1) {
    const sample = pool.slice(0, 15).map(function (s) {
      const dealId = relId(s, 'deal');
      const budget = dealId ? nameOf(inc['deals:' + dealId]) : null;
      return '  ' + pad(s.id, 10) + pad(nameOf(s), 34) + (budget || '');
    });
    throw new CliError(
      '"' + raw + '" matches ' + pool.length + ' services' +
      (pool.length > 15 ? ' (first 15 shown)' : '') + ':\n' + sample.join('\n') +
      '\nNarrow the name or pass a numeric id.',
      EXIT_UNRESOLVED
    );
  }

  const svc = pool[0];
  const dealId = relId(svc, 'deal');
  return {
    id: svc.id,
    name: nameOf(svc),
    budget_name: dealId ? nameOf(inc['deals:' + dealId]) : null
  };
}

function budgetPeriod(deal) { return (deal.attributes.date || '...') + ' to ' + (deal.attributes.end_date || 'no end'); }

function budgetCovers(deal, date) {
  const a = deal.attributes;
  return !a.closed_at && (!a.date || a.date <= date) && (!a.end_date || date <= a.end_date);
}

// A service id outlives its budget, so one copied from an earlier entry is refused here
// instead of at the API, after the user has already approved the plan.
async function assertServiceCovers(cfg, service, date) {
  const body = await request(cfg, 'services/' + service.id + '?include=deal');
  const deal = (body.included || []).filter(function (i) { return i.type === 'deals'; })[0];
  if (!deal || budgetCovers(deal, date)) return;
  throw new CliError('Service ' + service.id + ' belongs to budget ' + deal.id + ' ' + nameOf(deal) + ' (' +
    budgetPeriod(deal) + (deal.attributes.closed_at ? ', closed' : '') + '), which does not take time for ' + date +
    '.\nUse --budget "' + nameOf(deal) + '" --service "' + (service.name || '') + '" to find the right one.', EXIT_UNRESOLVED);
}

// Projects get a new budget every period, and an ended one can stay open for weeks. So the
// budget is the open one whose dates cover the entry's date; the newest start breaks a tie.
async function resolveBudgetService(cfg, budgetInput, serviceInput, date) {
  const wanted = String(budgetInput).trim();
  const found = await requestAll(cfg, 'deals?filter[deal_type_id]=2&filter[status]=1&sort=name' +
    (/^\d+$/.test(wanted) ? '&filter[id]=' : '&filter[query]=') + encodeURIComponent(wanted));
  const named = found.data.filter(function (d) {
    return d.id === wanted || (nameOf(d) || '').toLowerCase().indexOf(wanted.toLowerCase()) !== -1;
  });
  const list = function (deals) {
    return deals.map(function (d) { return '  ' + pad(d.id, 10) + pad(nameOf(d), 44) + budgetPeriod(d); }).join('\n');
  };
  if (!named.length) throw new CliError('No open budget matches "' + wanted + '".', EXIT_UNRESOLVED);

  const covering = named.filter(function (d) { return budgetCovers(d, date); }).sort(function (a, b) { return String(b.attributes.date || '').localeCompare(String(a.attributes.date || '')); });
  if (!covering.length) {
    throw new CliError('No open budget "' + wanted + '" covers ' + date + '. Open ones:\n' + list(named) +
      '\nThe next budget may not exist yet, or the one for that day is closed.', EXIT_UNRESOLVED);
  }
  if (covering.some(function (d) { return nameOf(d) !== nameOf(covering[0]); })) {
    throw new CliError('"' + wanted + '" matches several budgets that cover ' + date + ':\n' + list(covering) +
      '\nNarrow the name or pass a budget id.', EXIT_UNRESOLVED);
  }

  const budget = covering[0];
  const services = (await requestAll(cfg, 'services?filter[deal_id]=' + encodeURIComponent(budget.id))).data;
  const needle = String(serviceInput).trim().toLowerCase();
  const exact = services.filter(function (s) { return s.id === needle || (nameOf(s) || '').toLowerCase() === needle; });
  const hits = exact.length ? exact : services.filter(function (s) {
    return (nameOf(s) || '').toLowerCase().indexOf(needle) !== -1;
  });
  if (hits.length !== 1) {
    throw new CliError('"' + serviceInput + '" matches ' + hits.length + ' services on budget ' + budget.id + ' ' +
      nameOf(budget) + ':\n' + (hits.length ? hits : services).map(function (s) {
        return '  ' + pad(s.id, 10) + nameOf(s);
      }).join('\n'), EXIT_UNRESOLVED);
  }
  return { id: hits[0].id, name: nameOf(hits[0]), budget_id: budget.id,
    budget_name: nameOf(budget) + ', budget ' + budget.id + ', ' + budgetPeriod(budget) };
}

async function resolveTask(cfg, input) {
  const raw = String(input).trim();
  if (/^\d+$/.test(raw)) {
    const body = await request(cfg, 'tasks/' + raw);
    if (!body.data) throw new CliError('No task with id ' + raw + '.', EXIT_UNRESOLVED);
    return { id: body.data.id, name: nameOf(body.data) };
  }
  const found = await requestAll(cfg, 'tasks?filter[query]=' + encodeURIComponent(raw) + '&filter[status]=1');
  if (!found.data.length) throw new CliError('No open task matches "' + raw + '".', EXIT_UNRESOLVED);
  if (found.data.length > 1) {
    throw new CliError(
      '"' + raw + '" matches ' + found.data.length + ' open tasks' +
      (found.data.length > 15 ? ' (first 15 shown)' : '') + ':\n' +
      found.data.slice(0, 15).map(function (t) { return '  ' + pad(t.id, 10) + nameOf(t); }).join('\n') +
      '\nNarrow the name or pass a numeric id.',
      EXIT_UNRESOLVED
    );
  }
  return { id: found.data[0].id, name: nameOf(found.data[0]) };
}

// ------------------------------------------------------------------ commands

async function cmdWhoami(cfg, flags) {
  const body = await request(cfg, 'people/' + encodeURIComponent(cfg.personId));
  if (!body.data) throw new CliError('PRODUCTIVE_PERSON_ID ' + cfg.personId + ' does not resolve to a person.', EXIT_CONFIG);
  const a = body.data.attributes || {};
  const name = [a.first_name, a.last_name].filter(Boolean).join(' ') || a.name || '(unnamed)';
  const info = {
    person_id: body.data.id,
    name: name,
    email: a.email || null,
    organization_id: String(cfg.orgId)
  };
  output(flags, info, function () {
    console.log(name);
    console.log('  person id        ' + info.person_id);
    if (info.email) console.log('  email            ' + info.email);
    console.log('  organization     ' + info.organization_id);
    console.log('');
    console.log('Every command is locked to this person.');
  });
}

async function cmdBudgets(cfg, flags) {
  if (flags.mine) {
    const mine = await myServices(cfg, flags.days || 90);
    const budgets = {};
    const order = [];
    mine.forEach(function (s) {
      if (!s.budget_id) return;
      if (!budgets[s.budget_id]) {
        budgets[s.budget_id] = { id: s.budget_id, name: s.budget_name, minutes: 0, entries: 0, services: [] };
        order.push(s.budget_id);
      }
      budgets[s.budget_id].minutes += s.minutes;
      budgets[s.budget_id].entries += s.entries;
      budgets[s.budget_id].services.push({ id: s.id, name: s.name });
    });
    const rows = order.map(function (id) { return budgets[id]; })
      .sort(function (a, b) { return b.minutes - a.minutes; });

    output(flags, { scope: 'mine', days: Number(flags.days || 90), count: rows.length, budgets: rows }, function () {
      if (!rows.length) {
        console.log('You have not logged time to any budget in the last ' + (flags.days || 90) + ' days.');
        return;
      }
      console.log(rows.length + ' budget' + (rows.length === 1 ? '' : 's') +
        ' you logged time to (last ' + (flags.days || 90) + ' days)');
      rows.forEach(function (b) {
        console.log('  ' + pad(b.id, 10) + pad(b.name || '(unnamed)', 44) +
          padStart(b.entries + ' entries', 12) + padStart(humanHours(b.minutes), 9));
      });
    });
    return;
  }

  // deal_type_id=2 is what Productive calls a budget; type 1 is a sales deal.
  let path = 'deals?filter[deal_type_id]=2&include=company,project&sort=name';
  if (!flags.all) path += '&filter[status]=1';
  if (flags.search) path += '&filter[query]=' + encodeURIComponent(flags.search);
  if (flags.project) path += '&filter[project_id]=' + encodeURIComponent(flags.project);

  const found = await requestAll(cfg, path);
  const inc = indexIncluded(found.included);

  const rows = found.data.map(function (deal) {
    const a = deal.attributes || {};
    const companyId = relId(deal, 'company');
    return {
      id: deal.id,
      name: a.name,
      company: companyId ? nameOf(inc['companies:' + companyId]) : null,
      project_id: relId(deal, 'project'),
      worked_minutes: Number(a.worked_time) || 0,
      budgeted_minutes: Number(a.budgeted_time) || 0,
      status: a.status
    };
  });

  const scope = flags.all ? 'all' : 'open';
  output(flags, { scope: scope, search: flags.search || null, count: rows.length, budgets: rows }, function () {
    if (!rows.length) {
      console.log('No ' + scope + ' budgets' + (flags.search ? ' matching "' + flags.search + '"' : '') + '.');
      return;
    }
    console.log(rows.length + ' ' + scope + ' budget' + (rows.length === 1 ? '' : 's') +
      (flags.search ? ' matching "' + flags.search + '"' : ''));
    rows.forEach(function (b) {
      const label = (b.company ? b.company + ' / ' : '') + (b.name || '(unnamed)');
      const used = b.budgeted_minutes
        ? humanHours(b.worked_minutes) + ' of ' + humanHours(b.budgeted_minutes)
        : humanHours(b.worked_minutes) + ' worked';
      console.log('  ' + pad(b.id, 10) + pad(label.slice(0, 52), 54) + used);
    });
  });
}

async function cmdProjects(cfg, flags) {
  let path = 'projects?include=company&sort=name';
  if (!flags.all) path += '&filter[status]=1';
  if (flags.search) path += '&filter[query]=' + encodeURIComponent(flags.search);

  const found = await requestAll(cfg, path);
  const inc = indexIncluded(found.included);
  const rows = found.data.map(function (p) {
    const companyId = relId(p, 'company');
    return {
      id: p.id,
      name: nameOf(p),
      company: companyId ? nameOf(inc['companies:' + companyId]) : null
    };
  });

  output(flags, { count: rows.length, projects: rows }, function () {
    if (!rows.length) { console.log('No projects found.'); return; }
    console.log(rows.length + ' project' + (rows.length === 1 ? '' : 's'));
    rows.forEach(function (p) {
      console.log('  ' + pad(p.id, 10) + pad((p.company ? p.company + ' / ' : '') + p.name, 54));
    });
  });
}

async function cmdServices(cfg, flags) {
  const narrowed = flags.budget || flags.project || flags.search || flags.all;

  // With no selector, show the services this person actually uses - usually a handful.
  if (!narrowed) {
    const mine = await myServices(cfg, flags.days || 180);
    output(flags, { scope: 'mine', days: Number(flags.days || 180), count: mine.length, services: mine }, function () {
      if (!mine.length) {
        console.log('No time logged in the last ' + (flags.days || 180) + ' days, so there is no personal service list yet.');
        console.log('Try: productive services --budget <id>   or   productive services --search <name>');
        return;
      }
      console.log(mine.length + ' service' + (mine.length === 1 ? '' : 's') +
        ' you logged time to (last ' + (flags.days || 180) + ' days)');
      mine.forEach(function (s) {
        console.log('  ' + pad(s.id, 10) + pad(s.name || '(unnamed)', 32) +
          pad(s.budget_name || '', 40) + padStart(humanHours(s.minutes), 8));
      });
    });
    return;
  }

  let path = 'services?include=deal&sort=name';
  if (flags.budget) path += '&filter[deal_id]=' + encodeURIComponent(flags.budget);
  if (flags.project) path += '&filter[project_id]=' + encodeURIComponent(flags.project);
  if (flags.search) path += '&filter[query]=' + encodeURIComponent(flags.search);

  const found = await requestAll(cfg, path);
  const inc = indexIncluded(found.included);
  const rows = found.data.map(function (s) {
    const dealId = relId(s, 'deal');
    return {
      id: s.id,
      name: nameOf(s),
      budget_id: dealId,
      budget_name: dealId ? nameOf(inc['deals:' + dealId]) : null
    };
  });

  output(flags, { scope: 'search', count: rows.length, services: rows }, function () {
    if (!rows.length) { console.log('No services found.'); return; }
    console.log(rows.length + ' service' + (rows.length === 1 ? '' : 's'));
    rows.slice(0, 100).forEach(function (s) {
      console.log('  ' + pad(s.id, 10) + pad(s.name || '(unnamed)', 34) + (s.budget_name || ''));
    });
    if (rows.length > 100) console.log('  ... ' + (rows.length - 100) + ' more (narrow with --search)');
  });
}

async function cmdTasks(cfg, flags) {
  if (!flags.project && !flags.search) {
    throw new CliError('tasks needs --project <id> or --search <text>.', EXIT_ERROR);
  }
  let path = 'tasks?include=project&sort=title';
  if (!flags.all) path += '&filter[status]=1';
  if (flags.project) path += '&filter[project_id]=' + encodeURIComponent(flags.project);
  if (flags.search) path += '&filter[query]=' + encodeURIComponent(flags.search);

  const found = await requestAll(cfg, path);
  const rows = found.data.map(function (t) {
    return { id: t.id, title: nameOf(t), project_id: relId(t, 'project') };
  });

  output(flags, { count: rows.length, tasks: rows }, function () {
    if (!rows.length) { console.log('No tasks found.'); return; }
    console.log(rows.length + ' task' + (rows.length === 1 ? '' : 's'));
    rows.slice(0, 100).forEach(function (t) {
      console.log('  ' + pad(t.id, 10) + (t.title || '(untitled)'));
    });
    if (rows.length > 100) console.log('  ... ' + (rows.length - 100) + ' more (narrow with --search)');
  });
}

async function cmdTime(cfg, flags) {
  const range = dateRange(flags);
  const found = await requestAll(cfg, myTimeEntriesPath(cfg, range.from, range.to));
  const inc = indexIncluded(found.included);

  let total = 0;
  const rows = found.data.map(function (entry) {
    const a = entry.attributes || {};
    const minutes = Number(a.time) || 0;
    total += minutes;
    const serviceId = relId(entry, 'service');
    const taskId = relId(entry, 'task');
    return {
      id: entry.id,
      date: a.date,
      minutes: minutes,
      note: a.note || null,
      service_id: serviceId,
      service: serviceId ? nameOf(inc['services:' + serviceId]) : null,
      task_id: taskId,
      task: taskId ? nameOf(inc['tasks:' + taskId]) : null,
      approved: !!a.approved
    };
  });

  output(flags, {
    person_id: cfg.personId,
    from: range.from,
    to: range.to,
    count: rows.length,
    total_minutes: total,
    entries: rows
  }, function () {
    if (!rows.length) { console.log('No time entries for ' + range.label + '.'); return; }
    console.log(rows.length + ' entr' + (rows.length === 1 ? 'y' : 'ies') + ' for ' + range.label +
      ' - ' + humanMinutes(total) + ' total');
    rows.forEach(function (e) {
      const note = e.note ? '  ' + e.note.replace(/\s+/g, ' ').slice(0, 60) : '';
      console.log('  ' + pad(e.id, 11) + pad(e.date, 12) + padStart(humanMinutes(e.minutes), 7) + '  ' +
        pad((e.service || '?').slice(0, 30), 32) + (e.task ? '[' + e.task.slice(0, 24) + ']' : '') + note);
    });
    console.log('  ' + ' '.repeat(23) + padStart(humanMinutes(total), 7) + '  total');
  });
}

// ------------------------------------------------------------------ absences

async function activeEvents(cfg) {
  const found = await requestAll(cfg, 'events?filter[status]=1');
  return found.data.filter(function (event) {
    const a = event.attributes || {};
    return !a.archived_at;
  });
}

function eventSummary(event) {
  const a = event.attributes || {};
  return {
    id: String(event.id),
    name: nameOf(event),
    absence_type: a.absence_type || null,
    event_type_id: a.event_type_id === undefined ? null : a.event_type_id,
    limitation_type_id: a.limitation_type_id === undefined ? null : a.limitation_type_id,
    description: a.description || null
  };
}

async function cmdEvents(cfg, flags) {
  const all = await activeEvents(cfg);
  const rows = all.map(eventSummary).filter(function (event) {
    return flags.all || event.absence_type === 'time_off';
  }).filter(function (event) {
    return !flags.search || (event.name || '').toLowerCase().includes(String(flags.search).toLowerCase());
  });
  output(flags, { count: rows.length, events: rows }, function () {
    if (!rows.length) {
      console.log('No active ' + (flags.all ? 'absence' : 'time-off') + ' categories' +
        (flags.search ? ' matching "' + flags.search + '"' : '') + '.');
      return;
    }
    console.log(rows.length + ' active ' + (flags.all ? 'absence' : 'time-off') +
      ' categor' + (rows.length === 1 ? 'y' : 'ies'));
    rows.forEach(function (event) {
      const pay = event.event_type_id === 1 ? 'paid' : event.event_type_id === 2 ? 'unpaid' : 'pay type unknown';
      console.log('  ' + pad(event.id, 10) + pad(event.name || '(unnamed)', 36) + '[' + pay + '] ' +
        (event.description ? event.description : ''));
    });
  });
}

function resolveEvent(events, input) {
  const raw = String(input).trim();
  const candidates = events.filter(function (event) {
    return (event.attributes || {}).absence_type === 'time_off';
  });
  const matches = /^\d+$/.test(raw)
    ? candidates.filter(function (event) { return String(event.id) === raw; })
    : candidates.filter(function (event) {
      return (nameOf(event) || '').toLowerCase() === raw.toLowerCase();
    });
  if (matches.length !== 1) {
    const list = candidates.map(function (event) {
      return '  ' + pad(event.id, 10) + (nameOf(event) || '(unnamed)');
    }).join('\n');
    throw new CliError(
      matches.length
        ? 'Several active time-off categories match "' + raw + '":\n' + list + '\nUse an exact category name or id.'
        : 'No active time-off category exactly matches "' + raw + '". Active categories:\n' + list,
      EXIT_UNRESOLVED
    );
  }
  return matches[0];
}

function activeAbsenceBooking(booking) {
  const a = booking.attributes || {};
  const status = Number(a.approval_status || a.status || 0);
  return !a.canceled && !a.rejected && status !== 3 && status !== 5;
}

async function cmdAbsence(cfg, flags) {
  const hasPerDay = !!flags['hours-per-day'];
  const hasTotalHours = !!flags['total-hours'];
  if (hasPerDay === hasTotalHours) {
    throw new CliError('absence requires you to choose exactly one allocation mode: --hours-per-day <duration> or --total-hours <duration>.', EXIT_ERROR);
  }
  if (!flags.event) throw new CliError('absence needs --event <exact category name or id>. Run "events" to list categories.', EXIT_ERROR);
  if (!flags.from || !flags.to) throw new CliError('absence needs both --from and --to in YYYY-MM-DD format.', EXIT_ERROR);
  const from = assertIsoDate(flags.from, '--from');
  const to = assertIsoDate(flags.to, '--to');
  if (to < from) throw new CliError('--to cannot be earlier than --from.', EXIT_ERROR);
  const dateRangeDays = Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1;
  const amount = hasPerDay ? flags['hours-per-day'] : flags['total-hours'];
  const minutes = parseDuration(amount);
  const maxMinutes = 1440 * (hasPerDay ? 1 : dateRangeDays);
  if (minutes === null || minutes <= 0 || minutes > maxMinutes) {
    throw new CliError((hasPerDay ? '--hours-per-day' : '--total-hours') +
      ' must be a positive duration no greater than ' + humanMinutes(maxMinutes) +
      (hasPerDay ? ' per day.' : ' across the date range.'), EXIT_ERROR);
  }
  const bookingMethodId = hasPerDay ? 1 : 3;

  const event = resolveEvent(await activeEvents(cfg), flags.event);
  const bookingPath = 'bookings?filter[person_id]=' + encodeURIComponent(cfg.personId) +
    '&filter[booking_type]=event&filter[after]=' + from + '&filter[before]=' + to +
    '&include=event';
  const existing = await requestAll(cfg, bookingPath);
  const overlaps = existing.data.filter(function (booking) {
    const a = booking.attributes || {};
    return activeAbsenceBooking(booking) && a.started_on <= to && a.ended_on >= from;
  });
  if (overlaps.length) {
    throw new CliError('An active absence booking already overlaps this date range:\n' +
      overlaps.map(function (booking) {
        const a = booking.attributes || {};
        const eventId = relId(booking, 'event');
        const event = eventId && (existing.included || []).find(function (item) {
          return item.type === 'events' && String(item.id) === String(eventId);
        });
        return '  ' + booking.id + '  ' + a.started_on + ' .. ' + a.ended_on + '  ' +
          (event ? nameOf(event) : 'event ' + (eventId || '?'));
      }).join('\n') + '\nReview the existing booking before requesting another absence.', EXIT_REFUSED);
  }

  const note = flags.note ? String(flags.note) : null;
  const attributes = {
    started_on: from,
    ended_on: to,
    booking_method_id: bookingMethodId,
    draft: false
  };
  if (hasPerDay) attributes.time = minutes;
  else attributes.total_time = minutes;
  if (note) attributes.note = note;
  const payload = {
    data: {
      type: 'bookings',
      attributes: attributes,
      relationships: {
        person: { data: { type: 'people', id: String(cfg.personId) } },
        event: { data: { type: 'events', id: String(event.id) } }
      }
    }
  };
  const summary = eventSummary(event);
  const pay = summary.event_type_id === 1 ? 'paid' : summary.event_type_id === 2 ? 'unpaid' : 'pay type unknown';
  const lines = [
    'POST /bookings (time-off request)',
    pad('person', 12) + cfg.personId + '  <- forced from PRODUCTIVE_PERSON_ID',
    pad('event', 12) + summary.id + '  ' + (summary.name || '(unnamed)') + ' [' + pay + ']',
    pad('date', 12) + from + ' .. ' + to,
    pad(hasPerDay ? 'hours/day' : 'total hours', 12) + minutes + ' min (' + humanMinutes(minutes) + ')'
  ];
  if (summary.description) lines.push(pad('category', 12) + summary.description);
  if (note) lines.push(pad('note', 12) + note);

  await runMutation(cfg, flags, {
    lines: lines,
    json: { action: 'request_absence', person_id: cfg.personId, event: summary,
      from: from, to: to, booking_method_id: bookingMethodId,
      minutes_per_day: hasPerDay ? minutes : null, total_minutes: hasPerDay ? null : minutes, note: note }
  }, async function () {
    const created = await request(cfg, 'bookings', { method: 'POST', body: payload });
    const id = created.data && created.data.id;
    if (!id) throw new CliError('Productive did not return the created absence booking id.', EXIT_ERROR);
    const verified = await request(cfg, 'bookings/' + encodeURIComponent(id) + '?include=event,person');
    const booking = verified.data;
    if (!booking || String(booking.id) !== String(id) ||
        String(relId(booking, 'person')) !== String(cfg.personId) ||
        String(relId(booking, 'event')) !== String(event.id) ||
        booking.attributes.started_on !== from || booking.attributes.ended_on !== to ||
        Number(booking.attributes.booking_method_id) !== bookingMethodId ||
        Number(hasPerDay ? booking.attributes.time : booking.attributes.total_time) !== minutes) {
      throw new CliError('Created booking ' + id + ' could not be verified against the requested person, event and dates.', EXIT_ERROR);
    }
    const a = booking.attributes || {};
    const status = Number(a.approval_status || a.status || 0);
    const statusName = a.canceled === true || status === 5 ? 'canceled' :
      a.rejected === true || status === 3 ? 'rejected' :
      a.approved === true || status === 1 ? 'approved' :
      a.approved === false || status === 2 ? 'pending' : 'status unavailable';
    return {
      json: { action: 'request_absence', id: String(id), event: summary, from: from, to: to,
        booking_method_id: bookingMethodId, minutes_per_day: hasPerDay ? minutes : null,
        total_minutes: hasPerDay ? null : minutes, note: note,
        approval_status: status || null, status: statusName },
      text: 'Created and verified time-off request ' + id + ' (' + (summary.name || summary.id) +
        ', ' + from + ' .. ' + to + ', ' + (hasPerDay ? humanMinutes(minutes) + '/day' : humanMinutes(minutes) + ' total') +
        ', ' + statusName + ').'
    };
  });
}

// Shared tail for every mutation: print the plan, stop unless --confirm.
async function runMutation(cfg, flags, plan, apply) {
  if (!flags.confirm) {
    output(flags, Object.assign({ dry_run: true, confirmed: false }, plan.json), function () {
      console.log('DRY RUN - nothing was sent.');
      plan.lines.forEach(function (line) { console.log('  ' + line); });
      console.log('Re-run with --confirm to apply.');
    });
    return;
  }
  const result = await apply();
  output(flags, Object.assign({ dry_run: false, confirmed: true }, result.json), function () {
    console.log(result.text);
  });
}

async function cmdLog(cfg, flags) {
  if (!flags.service) throw new CliError('log needs --service <id or name>.', EXIT_ERROR);
  if (!flags.time) throw new CliError('log needs --time (e.g. 2h, 1h30m, 1:30, 90).', EXIT_ERROR);

  const minutes = parseDuration(flags.time);
  if (minutes === null || minutes <= 0) {
    throw new CliError('Could not read "' + flags.time + '" as a duration. Try 2h, 1h30m, 1:30 or 90.', EXIT_ERROR);
  }
  const date = flags.date ? assertIsoDate(flags.date, '--date') : today();
  const service = flags.budget
    ? await resolveBudgetService(cfg, flags.budget, flags.service, date)
    : await resolveService(cfg, flags.service, { any: !!flags.any });
  if (!flags.budget) await assertServiceCovers(cfg, service, date);
  const task = flags.task ? await resolveTask(cfg, flags.task) : null;
  const note = flags.note || null;

  const payload = {
    data: {
      type: 'time_entries',
      attributes: { date: date, time: minutes, note: note },
      relationships: {
        person: { data: { type: 'people', id: String(cfg.personId) } },
        service: { data: { type: 'services', id: String(service.id) } }
      }
    }
  };
  if (task) payload.data.relationships.task = { data: { type: 'tasks', id: String(task.id) } };

  const lines = [
    'POST /time_entries',
    pad('person', 9) + cfg.personId + '   <- forced, from PRODUCTIVE_PERSON_ID',
    pad('date', 9) + date,
    pad('service', 9) + service.id + '  ' + (service.name || '') +
      (service.budget_name ? '  (' + service.budget_name + ')' : ''),
    pad('time', 9) + minutes + ' min (' + humanMinutes(minutes) + ')'
  ];
  if (task) lines.push(pad('task', 9) + task.id + '  ' + (task.name || ''));
  if (note) lines.push(pad('note', 9) + note);

  await runMutation(cfg, flags, {
    lines: lines,
    json: {
      action: 'create_time_entry',
      person_id: cfg.personId,
      date: date,
      minutes: minutes,
      service: service,
      task: task,
      note: note
    }
  }, async function () {
    const body = await request(cfg, 'time_entries', { method: 'POST', body: payload });
    const id = body.data && body.data.id;
    return {
      json: { action: 'create_time_entry', id: id, date: date, minutes: minutes, service: service, task: task, note: note },
      text: 'Created time entry ' + id + ' (' + humanMinutes(minutes) + ', ' + date + ', ' + (service.name || service.id) + ').'
    };
  });
}

async function cmdEdit(cfg, flags, positional) {
  const id = positional[0];
  if (!id) throw new CliError('edit needs a time entry id: productive edit <id> --time 3h', EXIT_ERROR);
  const adding = flags['append-note'];
  if (!flags.time && flags.note === undefined && !adding && !flags.date && !flags.service) {
    throw new CliError('edit needs at least one of --time, --note, --append-note, --date, --service.', EXIT_ERROR);
  }
  if (adding && flags.note !== undefined) {
    throw new CliError('Use --note to replace the note or --append-note to add to it, not both.', EXIT_ERROR);
  }

  const body = await fetchEntry(cfg, id);
  const entry = body.data;
  assertOwned(cfg, entry);

  const before = entry.attributes || {};
  const attributes = {};
  const lines = ['PATCH /time_entries/' + id];
  const changes = {};

  if (flags.time) {
    const minutes = parseDuration(flags.time);
    if (minutes === null || minutes <= 0) {
      throw new CliError('Could not read "' + flags.time + '" as a duration.', EXIT_ERROR);
    }
    attributes.time = minutes;
    changes.minutes = { from: Number(before.time) || 0, to: minutes };
    lines.push(pad('time', 9) + humanMinutes(before.time) + '  ->  ' + humanMinutes(minutes));
  }
  if (flags.date) {
    const d = assertIsoDate(flags.date, '--date');
    attributes.date = d;
    changes.date = { from: before.date, to: d };
    lines.push(pad('date', 9) + before.date + '  ->  ' + d);
  }
  if (adding && String(before.note || '').includes(adding)) {
    throw new CliError('Entry ' + id + ' already has that note.', EXIT_ERROR);
  }
  const note = adding ? (before.note ? before.note + '; ' + adding : adding) : flags.note;
  if (note !== undefined) {
    attributes.note = note === '' ? null : note;
    changes.note = { from: before.note || null, to: attributes.note };
    lines.push(pad('note', 9) + JSON.stringify(before.note || null) + '  ->  ' + JSON.stringify(attributes.note));
  }

  const payload = { data: { type: 'time_entries', id: String(id), attributes: attributes } };

  if (flags.service) {
    const service = await resolveService(cfg, flags.service, { any: !!flags.any });
    payload.data.relationships = { service: { data: { type: 'services', id: String(service.id) } } };
    changes.service = { to: service };
    lines.push(pad('service', 9) + '->  ' + service.id + '  ' + (service.name || ''));
  }

  await runMutation(cfg, flags, {
    lines: lines,
    json: { action: 'update_time_entry', id: String(id), changes: changes }
  }, async function () {
    await request(cfg, 'time_entries/' + encodeURIComponent(id), { method: 'PATCH', body: payload });
    return {
      json: { action: 'update_time_entry', id: String(id), changes: changes },
      text: 'Updated time entry ' + id + '.'
    };
  });
}

async function cmdDelete(cfg, flags, positional) {
  const id = positional[0];
  if (!id) throw new CliError('delete needs a time entry id: productive delete <id>', EXIT_ERROR);

  const body = await fetchEntry(cfg, id);
  const entry = body.data;
  assertOwned(cfg, entry);

  const inc = indexIncluded(body.included);
  const a = entry.attributes || {};
  const serviceId = relId(entry, 'service');
  const serviceName = serviceId ? nameOf(inc['services:' + serviceId]) : null;

  const summary = {
    id: entry.id,
    date: a.date,
    minutes: Number(a.time) || 0,
    note: a.note || null,
    service_id: serviceId,
    service: serviceName
  };

  await runMutation(cfg, flags, {
    lines: [
      'DELETE /time_entries/' + id,
      pad('date', 9) + a.date,
      pad('time', 9) + humanMinutes(a.time),
      pad('service', 9) + (serviceName || serviceId || '?'),
      pad('note', 9) + (a.note || '(none)'),
      'This cannot be undone.'
    ],
    json: { action: 'delete_time_entry', entry: summary }
  }, async function () {
    await request(cfg, 'time_entries/' + encodeURIComponent(id), { method: 'DELETE' });
    return {
      json: { action: 'delete_time_entry', entry: summary },
      text: 'Deleted time entry ' + id + ' (' + humanMinutes(a.time) + ', ' + a.date + ').'
    };
  });
}

// ------------------------------------------------------------------ help

const HELP = [
  'productive - a one-person CLI for Productive.io',
  '',
  'Usage: productive <command> [options]',
  '',
  'Read',
  '  whoami                     the person every command is locked to',
  '  budgets                    open budgets; --mine, --search <text>, --all, --project <id>',
  '  projects                   active projects; --search <text>, --all',
  '  services                   services you log to; --budget <id>, --project <id>, --search',
  '  tasks --project <id>       open tasks; --search <text>, --all',
  '  events                     active time-off categories; --search <text>, --all',
  '  time                       your time entries; --date, --from/--to, --yesterday,',
  '                             --week, --month, --days <n>  (default: today)',
  '',
  'Write (dry run unless --confirm)',
  '  log --service <id|name> --time <2h> [--date YYYY-MM-DD] [--note "..."] [--task <id|name>]',
  '                             --budget <name|id> picks the open budget covering that date',
  '  edit <entry-id> [--time <2h>] [--date ...] [--note "..."] [--service <id|name>]',
  '                             --append-note "..." adds to the note instead of replacing it',
  '  delete <entry-id>',
  '  absence --event <name|id> --from YYYY-MM-DD --to YYYY-MM-DD (--hours-per-day 8h | --total-hours 40h) [--note ...]',
  '',
  'Options',
  '  --confirm                  actually perform a write (without it nothing is sent)',
  '  --json                     machine-readable output',
  '  --any                      let --service search every service, not just yours',
  '  --days <n>                 lookback window for --mine and personal service lists',
  '',
  'Environment (required, never read from disk)',
  '  PRODUCTIVE_TOKEN  PRODUCTIVE_ORG_ID  PRODUCTIVE_PERSON_ID',
  '',
  'Durations: 2h, 1h30m, 1:30, 90 (bare numbers are minutes)',
  '',
  'Exit codes: 0 ok, 1 error, 2 unresolved name, 3 missing config, 4 refused',
  '',
  'This CLI is permanently scoped to PRODUCTIVE_PERSON_ID. It cannot list or touch',
  'anybody else, and --person is refused rather than ignored.'
].join('\n');

// ------------------------------------------------------------------ main

const COMMANDS = {
  whoami: function (cfg, flags) { return cmdWhoami(cfg, flags); },
  budgets: function (cfg, flags) { return cmdBudgets(cfg, flags); },
  budget: function (cfg, flags) { return cmdBudgets(cfg, flags); },
  projects: function (cfg, flags) { return cmdProjects(cfg, flags); },
  services: function (cfg, flags) { return cmdServices(cfg, flags); },
  tasks: function (cfg, flags) { return cmdTasks(cfg, flags); },
  events: function (cfg, flags) { return cmdEvents(cfg, flags); },
  time: function (cfg, flags) { return cmdTime(cfg, flags); },
  entries: function (cfg, flags) { return cmdTime(cfg, flags); },
  log: function (cfg, flags) { return cmdLog(cfg, flags); },
  absence: function (cfg, flags) { return cmdAbsence(cfg, flags); },
  edit: function (cfg, flags, positional) { return cmdEdit(cfg, flags, positional); },
  delete: function (cfg, flags, positional) { return cmdDelete(cfg, flags, positional); }
};

async function main() {
  const argv = process.argv.slice(2);

  if (!argv.length) { console.log(HELP); process.exit(EXIT_OK); }

  const parsed = parseArgs(argv);
  const command = parsed.positional.shift();

  if (!command || parsed.flags.help || command === 'help') {
    console.log(HELP);
    process.exit(EXIT_OK);
  }

  const handler = COMMANDS[command];
  if (!handler) {
    throw new CliError(
      'Unknown command "' + command + '". Known: ' + Object.keys(COMMANDS).join(', ') + '.',
      EXIT_ERROR
    );
  }

  if (Number(process.versions.node.split('.')[0]) < 18) {
    throw new CliError('Node 18 or newer is required (running ' + process.version + ').', EXIT_CONFIG);
  }

  const cfg = loadEnv();
  await handler(cfg, parsed.flags, parsed.positional);
}

main().then(
  function () { process.exit(EXIT_OK); },
  function (err) {
    const code = err instanceof CliError ? err.code : EXIT_ERROR;
    process.stderr.write((err && err.message ? err.message : String(err)) + '\n');
    process.exit(code);
  }
);
