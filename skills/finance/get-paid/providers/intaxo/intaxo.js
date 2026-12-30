#!/usr/bin/env node
/*
 * intaxo.js - a small CLI over the Intaxo API for one account: build the monthly
 * sales invoice as a draft, send it to KSeF, download its PDF.
 *
 * Credentials come from the environment and nowhere else:
 *   INTAXO_LOGIN     account login
 *   INTAXO_PASSWORD  account password
 *
 * Mutations are a dry run unless --confirm is given.
 *
 * Node 18+ (global fetch). Zero dependencies.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const API = 'https://intaxo.pl/api.json';

// Exit codes, so a caller can branch without parsing prose.
const EXIT_OK = 0;
const EXIT_ERROR = 1;      // API, runtime or KSeF failure
const EXIT_INPUT = 2;      // bad input, or a name matched zero or several things
const EXIT_CONFIG = 3;     // environment not set up
const EXIT_REFUSED = 5;    // refused by the invoice's state
const EXIT_PENDING = 6;    // queued in KSeF, but no answer in time

class CliError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code || EXIT_ERROR;
  }
}

// ------------------------------------------------------------------ config

function loadEnv() {
  const login = process.env.INTAXO_LOGIN;
  const password = process.env.INTAXO_PASSWORD;

  const missing = [];
  if (!login) missing.push('INTAXO_LOGIN');
  if (!password) missing.push('INTAXO_PASSWORD');

  if (missing.length) {
    throw new CliError(
      'Missing environment variable' + (missing.length > 1 ? 's' : '') + ': ' + missing.join(', ') +
      '\nThis CLI reads credentials from the environment only; it never stores them on disk.',
      EXIT_CONFIG
    );
  }
  return {
    login: login.trim(),
    password: password.trim().replace(/,+$/, ''),
    // For tests only; not advertised.
    api: process.env.INTAXO_API_URL || API
  };
}

// ------------------------------------------------------------------ http

// Every Intaxo call: POST, Basic auth, form fields r (resource) and q (JSON query).
async function request(cfg, resource, query) {
  let res;
  try {
    res = await fetch(cfg.api, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(cfg.login + ':' + cfg.password).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ r: resource, q: JSON.stringify(query) })
    });
  } catch (e) {
    throw new CliError('Could not reach Intaxo: ' + ((e && e.cause && e.cause.code) || (e && e.message) || e), EXIT_ERROR);
  }

  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch (e) {
    throw new CliError('Intaxo answered HTTP ' + res.status + ' with something that is not JSON: ' +
      text.replace(/\s+/g, ' ').slice(0, 120), EXIT_ERROR);
  }
  if (body && body.error) throw new CliError(describeApiError(body), EXIT_ERROR);
  // add/edit answer {"id":N,"errors":[...]}; a non-empty list means nothing usable was saved.
  if (body && Array.isArray(body.errors) && body.errors.length) {
    const errors = body.errors.map(function (e) { return typeof e === 'string' ? e : JSON.stringify(e); });
    throw new CliError('Intaxo rejected the ' + query.action + ': ' + errors.join('; '), EXIT_ERROR);
  }
  return body;
}

// Intaxo answers errors as {"error":N,"message":"..."}; keep N, add a hint where one helps.
function describeApiError(body) {
  let text = 'Intaxo error ' + body.error + ': ' + (body.message || 'unknown error');
  if (body.error === 1) text += ' (check INTAXO_LOGIN and INTAXO_PASSWORD)';
  return text;
}

// Intaxo list rows are positional (c1..cN). Always ask for explicit columns and
// map the positions back to those names, so output never depends on Intaxo's defaults.
async function listRows(cfg, resource, columns, query) {
  const body = await request(cfg, resource, Object.assign({ action: 'list' }, query, { columns: columns.join(',') }));
  return (body.rows || []).map(function (row) {
    const out = {};
    columns.forEach(function (name, i) { out[name] = row['c' + (i + 1)]; });
    // With "items":1 an invoice row also carries its lines, positional as well.
    if (row.items) out.items = row.items;
    return out;
  });
}

// ------------------------------------------------------------------ args

const BOOLEAN_FLAGS = ['json', 'help', 'confirm', 'replace', 'no-wait', 'draft'];
// Given more than once, these collect into an array.
const REPEATABLE_FLAGS = ['line', 'cost'];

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
      if (value === null) {
        if (BOOLEAN_FLAGS.indexOf(key) !== -1) {
          value = true;
        } else {
          value = argv[i + 1];
          if (value === undefined || String(value).startsWith('--')) {
            throw new CliError('--' + key + ' needs a value.', EXIT_INPUT);
          }
          i += 1;
        }
      }
      if (REPEATABLE_FLAGS.indexOf(key) !== -1) {
        flags[key] = (flags[key] || []).concat([value]);
      } else {
        flags[key] = value;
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

// Amounts are shown in the invoice currency with two decimals.
function money(n) {
  return Number(n).toFixed(2);
}

function clip(str, width) {
  str = String(str || '');
  return str.length > width ? str.slice(0, width - 1) + '…' : str;
}

function output(flags, jsonValue, renderText) {
  if (flags.json) {
    process.stdout.write(JSON.stringify(jsonValue, null, 2) + '\n');
  } else {
    renderText();
  }
}

// ------------------------------------------------------------------ commands

async function cmdWhoami(cfg, flags) {
  const body = await request(cfg, 'login', {});
  const info = { account_id: body.cid, user_id: body.uid, active: body.active === 1, ksef: body.ksef === 1 };
  output(flags, info, function () {
    console.log('Intaxo login ok');
    console.log('  account id       ' + info.account_id);
    console.log('  user id          ' + info.user_id + (info.user_id === 0 ? '  (main account: full access)' : ''));
    console.log('  KSeF             ' + (info.ksef ? 'connected' : 'not connected'));
  });
}

const CUSTOMER_COLUMNS = ['id', 'symbol', 'name', 'taxid'];

// Intaxo's own search is case-sensitive, so matching happens here.
function matches(row, fields, needle) {
  const n = String(needle).toLowerCase();
  return fields.some(function (f) { return String(row[f] || '').toLowerCase().indexOf(n) !== -1; });
}

async function cmdCustomers(cfg, flags) {
  let rows = await listRows(cfg, 'customers', CUSTOMER_COLUMNS, {});
  if (flags.search) rows = rows.filter(function (c) { return matches(c, ['name', 'symbol', 'taxid'], flags.search); });
  const customers = rows.map(function (c) { return { id: c.id, symbol: c.symbol, name: c.name, taxid: c.taxid }; });

  output(flags, { count: customers.length, customers: customers }, function () {
    console.log(customers.length + ' customer' + (customers.length === 1 ? '' : 's'));
    customers.forEach(function (c) {
      console.log('  ' + pad(c.id, 10) + pad(clip(c.symbol, 14), 16) + pad(clip(c.name, 56), 58) + (c.taxid || ''));
    });
  });
}

const PRODUCT_COLUMNS = ['id', 'symbol', 'name', 'unitid', 'unitsm', 'pnetto', 'vatid', 'vatsm', 'currency'];

function toProduct(p) {
  return {
    id: p.id,
    name: p.name,
    unit: p.unitsm,
    net_price: Number(p.pnetto),
    vat: p.vatsm,
    currency: p.currency
  };
}

async function cmdProducts(cfg, flags) {
  let rows = await listRows(cfg, 'products', PRODUCT_COLUMNS, {});
  if (flags.search) rows = rows.filter(function (p) { return matches(p, ['name', 'symbol'], flags.search); });
  const products = rows.map(toProduct);

  output(flags, { count: products.length, products: products }, function () {
    console.log(products.length + ' product' + (products.length === 1 ? '' : 's'));
    products.forEach(function (p) {
      console.log('  ' + pad(p.id, 10) + pad(clip(p.name, 56), 58) + pad(p.unit, 8) +
        padStart(money(p.net_price), 10) + '  ' + pad(p.vat, 6) + p.currency);
    });
  });
}

// ------------------------------------------------------------------ adding customers and products

function need(flags, names, command) {
  const missing = names.filter(function (n) { return !String(flags[n] || '').trim(); });
  if (missing.length) throw new CliError(command + ' needs ' + missing.map(function (n) { return '--' + n; }).join(', ') + '.', EXIT_INPUT);
}

// Polish tax id: ten digits, the last one a checksum.
function assertNip(value) {
  const nip = String(value).replace(/^PL/i, '').replace(/[\s-]/g, '');
  const sum = [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce(function (s, w, i) { return s + w * Number(nip[i]); }, 0);
  if (!/^\d{10}$/.test(nip) || sum % 11 !== Number(nip[9])) {
    throw new CliError('--nip ' + value + ' is not a valid NIP. Check it with the customer; nothing was sent.', EXIT_INPUT);
  }
  return nip;
}

// Intaxo accepts fields it does not understand and leaves them empty, so what was saved is
// read back and compared. The record exists by then: never add it again.
async function addRecord(cfg, resource, columns, fields) {
  const body = await request(cfg, resource, Object.assign({ action: 'add' }, fields));
  if (!(Number(body && body.id) > 0)) throw new CliError('Intaxo gave no id for the new record. Check the list before trying again.', EXIT_ERROR);
  const id = String(body.id);
  const row = (await listRows(cfg, resource, ['id'].concat(columns), {})).find(function (r) { return String(r.id) === id; });
  const wrong = columns.filter(function (c) {
    if (!row) return true;
    return typeof fields[c] === 'number' ? Number(row[c]) !== fields[c] : String(row[c] || '').trim() !== fields[c];
  });
  if (wrong.length) {
    throw new CliError('Saved as ' + id + ', but Intaxo stored these differently: ' + wrong.map(function (c) {
      return c + ' "' + (row ? row[c] : '') + '" instead of "' + fields[c] + '"';
    }).join(', ') + '. Do not add it again; correct it in the Intaxo panel.', EXIT_ERROR);
  }
  return id;
}

async function cmdCustomer(cfg, flags, positional) {
  if (positional[0] !== 'add') throw new CliError('Usage: customer add --name ... --nip ... --street ... --code ... --city ...', EXIT_INPUT);
  need(flags, ['name', 'nip', 'street', 'code', 'city'], 'customer add');
  const text = function (n) { return String(flags[n]).trim(); };
  // KSeF rejects (450) a buyer without a postal code or country; the country is a full Polish name.
  const country = flags.country ? text('country') : 'Polska';
  if (country.length < 3) throw new CliError('--country takes the full Polish name, such as Polska or Niemcy, not a code.', EXIT_INPUT);
  const polish = country.toLowerCase() === 'polska';
  if (polish && !/^\d{2}-\d{3}$/.test(text('code'))) throw new CliError('--code must look like 00-000 (got "' + flags.code + '").', EXIT_INPUT);

  const fields = {
    name: text('name'),
    symbol: flags.symbol ? text('symbol') : text('name').split(/\s+/)[0].slice(0, 19),
    taxid: polish ? assertNip(flags.nip) : text('nip'),
    street: text('street'),
    code: text('code'),
    city: text('city'),
    country: polish ? 'Polska' : country
  };
  const digits = function (v) { return String(v || '').replace(/^PL/i, '').replace(/[\s-]/g, '').toLowerCase(); };
  const known = (await listRows(cfg, 'customers', CUSTOMER_COLUMNS, {})).find(function (c) { return digits(c.taxid) === digits(fields.taxid); });
  if (known) throw new CliError('Customer ' + known.id + ' (' + known.name + ') already has tax id ' + known.taxid + '. Nothing was added.', EXIT_REFUSED);

  await runMutation(flags, {
    lines: ['adds a customer'].concat(Object.keys(fields).map(function (k) { return pad(k, 11) + fields[k]; })),
    request: { r: 'customers', q: Object.assign({ action: 'add' }, fields) },
    warnings: [],
    json: Object.assign({ action: 'add_customer' }, fields),
    confirmHint: 'add the customer'
  }, async function () {
    const id = await addRecord(cfg, 'customers', Object.keys(fields), fields);
    return { json: Object.assign({ id: id, action: 'add_customer' }, fields), text: 'Added customer ' + id + '  ' + fields.name };
  });
}

async function cmdProduct(cfg, flags, positional) {
  if (positional[0] !== 'add') throw new CliError('Usage: product add --name ... --price <net> --unit <unit> --vat <rate>', EXIT_INPUT);
  need(flags, ['name', 'price', 'unit', 'vat'], 'product add');
  const name = String(flags.name).trim();
  const price = String(flags.price).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(price)) throw new CliError('--price must be a net amount such as 150 or 150.50 (got "' + flags.price + '").', EXIT_INPUT);

  const rows = await listRows(cfg, 'products', PRODUCT_COLUMNS, {});
  const known = rows.find(function (p) { return String(p.name).trim().toLowerCase() === name.toLowerCase(); });
  if (known) throw new CliError('Product ' + known.id + ' is already called "' + known.name + '". Nothing was added.', EXIT_REFUSED);

  // Dictionary positions: c1 id, c3 name, c4 symbol.
  const units = (await request(cfg, 'dictionaries', { action: 'list', what: 'units' })).rows || [];
  const wanted = String(flags.unit).trim().toLowerCase();
  const unit = units.find(function (u) { return [u.c3, u.c4].some(function (v) { return String(v).toLowerCase() === wanted; }); });
  if (!unit) throw new CliError('Unknown --unit "' + flags.unit + '". Known: ' + units.map(function (u) { return u.c4; }).join(', ') + '.', EXIT_INPUT);

  // Intaxo has no list of VAT rates, so the id comes from a product that already uses the rate.
  const rate = String(flags.vat).replace(/\s/g, '').replace(/^(\d+)$/, '$1%').toLowerCase();
  const sample = rows.find(function (p) { return String(p.vatsm).replace(/\s/g, '').toLowerCase() === rate; });
  if (!sample) {
    throw new CliError('No catalog product uses VAT ' + flags.vat + ' yet, so its id is unknown. Add the first one in the Intaxo panel. In use: ' +
      rows.map(function (p) { return p.vatsm; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ') + '.', EXIT_INPUT);
  }

  const fields = {
    name: name,
    symbol: (flags.symbol ? String(flags.symbol).trim() : name).slice(0, 19).trim(),
    pnetto: Number(price),
    unitid: Number(unit.c1),
    vatid: Number(sample.vatid),
    currency: 'PLN'
  };
  await runMutation(flags, {
    lines: ['adds a catalog product', pad('name', 11) + name, pad('net price', 11) + money(fields.pnetto) + ' PLN / ' + unit.c4, pad('VAT', 11) + sample.vatsm],
    request: { r: 'products', q: Object.assign({ action: 'add' }, fields) },
    warnings: [],
    json: { action: 'add_product', name: name, net_price: fields.pnetto, unit: unit.c4, vat: sample.vatsm, currency: 'PLN' },
    confirmHint: 'add the product'
  }, async function () {
    const id = await addRecord(cfg, 'products', Object.keys(fields), fields);
    return { json: { id: id, action: 'add_product', name: name }, text: 'Added product ' + id + '  ' + name };
  });
}

// ------------------------------------------------------------------ dates

function pad2(n) { return n < 10 ? '0' + n : String(n); }

// INTAXO_TODAY pins "today" for tests; not advertised.
function today() {
  if (process.env.INTAXO_TODAY) return process.env.INTAXO_TODAY;
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function lastDayOfMonth(month) {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return month + '-' + pad2(new Date(Date.UTC(y, m, 0)).getUTCDate());
}

function addDays(iso, days) {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));
  d.setUTCDate(d.getUTCDate() + days);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function assertDate(value, label) {
  const s = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || addDays(s, 0) !== s) {
    throw new CliError(label + ' must look like YYYY-MM-DD (got "' + value + '").', EXIT_INPUT);
  }
  return s;
}

function assertMonth(value) {
  const m = String(value).match(/^(\d{4})-(\d{2})$/);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) {
    throw new CliError('--month must look like YYYY-MM (got "' + value + '").', EXIT_INPUT);
  }
  return String(value);
}

// In the first ten days of a month the invoice is for the previous month.
function defaultMonth(day) {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  if (Number(day.slice(8, 10)) > 10) return day.slice(0, 7);
  return m === 1 ? (y - 1) + '-12' : y + '-' + pad2(m - 1);
}

// ------------------------------------------------------------------ working days

// The Polish B2B calendar, as in the count-working-days skill: Mon-Fri minus public
// holidays; a holiday on a Saturday gives no day off. Only used for a warning.
const FIXED_HOLIDAYS = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-25', '12-26'];
const WIGILIA_FROM_YEAR = 2025;

// Easter Sunday, Meeus/Jones/Butcher (Gregorian calendar).
function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return year + '-' + pad2(month) + '-' + pad2(day);
}

function holidays(year) {
  const out = FIXED_HOLIDAYS.map(function (md) { return year + '-' + md; });
  if (year >= WIGILIA_FROM_YEAR) out.push(year + '-12-24');
  const easter = easterSunday(year);
  [0, 1, 49, 60].forEach(function (offset) { out.push(addDays(easter, offset)); });
  return out;
}

function workingDays(month) {
  const off = holidays(Number(month.slice(0, 4)));
  const last = Number(lastDayOfMonth(month).slice(8, 10));
  let count = 0;
  for (let day = 1; day <= last; day++) {
    const iso = month + '-' + pad2(day);
    const dow = new Date(iso + 'T00:00:00Z').getUTCDay();
    if (dow !== 0 && dow !== 6 && off.indexOf(iso) === -1) count += 1;
  }
  return count;
}

// ------------------------------------------------------------------ invoice

function cents(n) { return Math.round(Number(n) * 100); }

function vatRate(symbol) {
  const m = String(symbol || '').match(/^(\d+(?:[.,]\d+)?)\s*%$/);
  return m ? Number(m[1].replace(',', '.')) / 100 : 0;
}

// Units from the Intaxo dictionary that mean an hour.
const HOUR_UNITS = ['godz.', 'godz', 'godzina', 'h', 'rg.', 'rg'];

function isHourUnit(symbol) {
  return HOUR_UNITS.indexOf(String(symbol || '').trim().toLowerCase()) !== -1;
}

// "01/10/2026" -> "1/10/2026": the account numbers invoices without zero padding.
function unpadNumber(nrdoc) {
  return String(nrdoc).replace(/^0+(?=\d)/, '');
}

const INVOICE_COLUMNS = [
  'id', 'buy', 'type2', 'nrdoc', 'nrx', 'mdate', 'sdate', 'tdate', 'c1id', 'c1name', 'c1taxid',
  'vnetto', 'vbrutto', 'currency', 'status', 'ptid'
];

// Every customer has dptype 0 in this account, so the agreed term is the one on
// the customer's latest sales invoice. `days` is set when the user named a due date:
// the payment type is then the transfer with that many days, if Intaxo has one.
async function paymentTerm(cfg, customer, days) {
  const last = await listRows(cfg, 'invoices', INVOICE_COLUMNS, {
    type2: '+FV', buy: 0, include_customer: Number(customer.id), sortby: 'id desc', limit: 1
  });
  if (!last.length && days === null) {
    throw new CliError(
      'There is no previous sales invoice to ' + customer.name + ', so its payment term is unknown. ' +
      'Pass the agreed one with --due-date YYYY-MM-DD.',
      EXIT_INPUT
    );
  }
  // The dictionary has fixed positions: c1 id, c3 name, c4 days to pay.
  const body = await request(cfg, 'dictionaries', { action: 'list', what: 'paytypes' });
  const rows = body.rows || [];
  const type = (days !== null && rows.find(function (r) { return Number(r.c4) === days && /^przelew/i.test(r.c3 || ''); })) ||
    (last.length && rows.find(function (r) { return String(r.c1) === String(last[0].ptid); }));
  if (!type && !last.length) {
    throw new CliError(
      'Intaxo has no transfer with ' + days + ' days to pay. It has:\n' +
      rows.map(function (r) { return '  ' + r.c3 + ' (' + r.c4 + ' days)'; }).join('\n'),
      EXIT_INPUT
    );
  }
  if (!type) {
    throw new CliError(
      'Invoice ' + last[0].id + ' uses payment type ' + last[0].ptid + ', which is not in the paytypes dictionary.',
      EXIT_INPUT
    );
  }
  return { id: type.c1, name: type.c3, days: Number(type.c4) };
}

// Turns "801014" or "pragmatic" into exactly one row, or fails with the candidates.
function resolveOne(rows, input, opts) {
  const raw = String(input).trim();
  const list = function (hits) {
    return hits.map(function (r) { return '  ' + pad(r.id, 10) + opts.describe(r); }).join('\n');
  };

  if (/^\d+$/.test(raw)) {
    const hit = rows.find(function (r) { return String(r.id) === raw; });
    if (!hit) throw new CliError('No ' + opts.noun + ' with id ' + raw + '. Known:\n' + list(rows), EXIT_INPUT);
    return hit;
  }

  const hits = rows.filter(function (r) { return matches(r, opts.fields, raw); });
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    throw new CliError(
      '"' + raw + '" matches ' + hits.length + ' ' + opts.noun + 's:\n' + list(hits) +
      '\nNarrow the name or pass a numeric id.',
      EXIT_INPUT
    );
  }
  throw new CliError('"' + raw + '" matches no ' + opts.noun + '. Known:\n' + list(rows), EXIT_INPUT);
}

async function resolveCustomer(cfg, input) {
  return resolveOne(await listRows(cfg, 'customers', CUSTOMER_COLUMNS, {}), input, {
  noun: 'customer',
  fields: ['name', 'symbol', 'taxid'],
  describe: function (c) { return pad(clip(c.name, 56), 58) + (c.taxid || ''); }
});
}

// Splits "<product id or fragment>=<value>" for --line and --cost.
function splitSpec(flag, spec, example) {
  const eq = spec.lastIndexOf('=');
  const product = eq === -1 ? '' : spec.slice(0, eq).trim();
  const raw = eq === -1 ? '' : spec.slice(eq + 1).trim().replace(',', '.');
  if (!product || !/^\d+(\.\d+)?$/.test(raw)) {
    throw new CliError(flag + ' "' + spec + '" must look like <product id or name>=' + example + '.', EXIT_INPUT);
  }
  return { product: product, raw: raw, value: Number(raw) };
}

// --line <product>=<hours>: hours a positive multiple of 0.5, dot or comma.
// Checked before anything is sent; the CLI never rounds what the caller supplied.
function parseLine(spec) {
  const s = splitSpec('--line', spec, '<hours>, e.g. 363283=160');
  if (s.value <= 0 || !Number.isInteger(s.value * 2)) {
    throw new CliError('--line "' + spec + '": hours must be a positive multiple of 0.5 (got ' + s.raw + ').', EXIT_INPUT);
  }
  return { flag: '--line', product: s.product, hours: s.value };
}

// --cost <product>=<net amount>: one unit of the product at that amount.
function parseCost(spec) {
  const s = splitSpec('--cost', spec, '<net amount>, e.g. 363355=715.52');
  if (s.value <= 0 || !/^\d+(\.\d{1,2})?$/.test(s.raw)) {
    throw new CliError('--cost "' + spec + '": the amount must be positive with at most two decimals (got ' + s.raw + ').', EXIT_INPUT);
  }
  return { flag: '--cost', product: s.product, amount_cents: cents(s.value) };
}

// Resolves each spec to a catalog product and prices it. Rate, VAT and unit
// always come from the catalog; --cost supplies only the amount.
function buildLines(specs, products) {
  const seen = {};
  return specs.map(function (spec) {
    const product = resolveOne(products, spec.product, {
      noun: 'product',
      fields: ['name', 'symbol'],
      describe: function (p) { return pad(clip(p.name, 56), 58) + p.unitsm + '  ' + money(p.pnetto); }
    });
    if (seen[product.id]) {
      throw new CliError('Product ' + product.id + ' (' + product.name + ') is on --line/--cost more than once.', EXIT_INPUT);
    }
    seen[product.id] = true;

    let count;
    let priceCents;
    let quantity;
    if (spec.flag === '--line') {
      if (!isHourUnit(product.unitsm)) {
        throw new CliError(
          'Product ' + product.id + ' (' + product.name + ') is priced per "' + product.unitsm + '", not per hour. ' +
          '--line bills hours × the catalog price, so change the product to an hourly unit and rate in Intaxo first.',
          EXIT_INPUT
        );
      }
      count = spec.hours;
      priceCents = cents(product.pnetto);
      quantity = spec.hours + ' h';
    } else {
      count = 1;
      priceCents = spec.amount_cents;
      quantity = '1 ' + product.unitsm;
    }

    const net = Math.round(count * priceCents);
    return {
      product: product,
      hours: spec.flag === '--line' ? spec.hours : 0,
      count: count,
      quantity: quantity,
      price_cents: priceCents,
      net_cents: net,
      vat_cents: Math.round(net * vatRate(product.vatsm))
    };
  });
}

const STATUS_NAMES = ['draft', 'sent', 'printed', 'paid', 'unpaid', 'cancelled'];

function statusName(status) {
  return STATUS_NAMES[Number(status)] || 'unknown';
}

function isDraft(row) {
  return Number(row.status) === 0;
}

// This month's sales invoice to the customer, if one exists. A retry must not
// create a second one and leave a hole in the numbering.
async function invoiceForMonth(cfg, customer, month) {
  const rows = await listRows(cfg, 'invoices', INVOICE_COLUMNS, {
    type2: '+FV', buy: 0, include_customer: Number(customer.id),
    sdate: month + '-01|' + lastDayOfMonth(month), sortby: 'id desc'
  });
  return rows[0] || null;
}

// The customer's extra costs, from the user's own costs script. Nobody types them.
function costsFor(customer, month, hours, typed) {
  const r = spawnSync(process.execPath, process.execArgv.concat([path.join(__dirname, '../../scripts/costs.mjs'), 'check', '--customer', String(customer.id), '--month', month, '--hours', String(hours), '--json']), { encoding: 'utf8' });
  if (r.status !== 0) throw new CliError('No invoice, the extra costs are not ready. ' + String(r.stderr || r.error || '').trim(), r.status || 1);
  let c;
  try { c = JSON.parse(r.stdout); } catch (e) { throw new CliError('The costs script did not print JSON.', 1); }
  if (c.applies === false) return null;
  if (c.ok !== true || typeof c.extra !== 'number' || !(c.extra >= 0) || !c.product || !(c.net === null || typeof c.net === 'number')) {
    throw new CliError('The costs script answered without a usable ok, extra, product or net.', 1);
  }
  if (typed.length) throw new CliError('--cost is refused for ' + customer.name + ': its extra costs come from the costs script.', EXIT_INPUT);
  return c;
}

async function cmdInvoice(cfg, flags) {
  if (!flags.customer) {
    throw new CliError('invoice needs --customer <id or name>. It is never inferred.', EXIT_INPUT);
  }
  const specs = (flags.line || []).map(parseLine).concat((flags.cost || []).map(parseCost));
  if (!specs.length) throw new CliError('invoice needs at least one --line <product>=<hours> (or --cost).', EXIT_INPUT);

  const mdate = flags['issue-date'] ? assertDate(flags['issue-date'], '--issue-date') : today();
  const saleOverride = flags['sale-date'] ? assertDate(flags['sale-date'], '--sale-date') : null;
  // An explicit sale date decides the billed month, so the duplicate check looks in the right place.
  const month = flags.month ? assertMonth(flags.month) : saleOverride ? saleOverride.slice(0, 7) : defaultMonth(today());
  const sdate = saleOverride || lastDayOfMonth(month);

  const customer = await resolveCustomer(cfg, flags.customer);

  const hoursAsked = specs.reduce(function (s, l) { return s + (l.hours || 0); }, 0);
  const costs = process.env.GET_PAID_COSTS ? costsFor(customer, month, hoursAsked, flags.cost || []) : null;
  if (costs && costs.extra > 0) specs.push({ flag: '--cost', product: String(costs.product), amount_cents: cents(costs.extra) });

  const lines = buildLines(specs, await listRows(cfg, 'products', PRODUCT_COLUMNS, {}));
  const linesNet = lines.reduce(function (s, l) { return s + l.net_cents; }, 0);
  if (costs && costs.net !== null && cents(costs.net) !== linesNet) {
    throw new CliError('The lines add up to ' + money(linesNet / 100) + ' net, the costs script says ' + money(costs.net) + '. Nothing was sent.', EXIT_REFUSED);
  }

  const due = flags['due-date'] ? assertDate(flags['due-date'], '--due-date') : null;
  if (due && due < mdate) throw new CliError('--due-date ' + due + ' is before the issue date ' + mdate + '.', EXIT_INPUT);

  const existing = await invoiceForMonth(cfg, customer, month);
  if (existing && !isDraft(existing)) {
    throw new CliError(
      'Invoice ' + existing.id + ' (' + existing.nrdoc + ') for ' + month + ' is no longer a draft ' +
      '(status ' + existing.status + ' - ' + statusName(existing.status) + '). Nothing was changed; ' +
      'an issued invoice can only be corrected in the Intaxo panel.',
      EXIT_REFUSED
    );
  }
  if (existing && !flags.replace) {
    throw new CliError(
      'A draft ' + existing.id + ' (' + existing.nrdoc + ') already exists for ' + month + ' to this customer. ' +
      'Nothing was created. Pass --replace to update its lines instead.',
      EXIT_REFUSED
    );
  }

  if (existing && due) {
    throw new CliError('--replace keeps the due date of draft ' + existing.id + ' (' + existing.tdate + '); change it in the Intaxo panel.', EXIT_REFUSED);
  }

  // --replace keeps the draft's number and dates and swaps its lines (edit replaces all items).
  const head = existing ? {
    number: existing.nrdoc,
    mdate: flags['issue-date'] ? assertDate(flags['issue-date'], '--issue-date') : existing.mdate,
    sdate: existing.sdate,
    tdate: existing.tdate,
    payment: '',
    currency: existing.currency
  } : await newInvoiceHead(cfg, customer, mdate, sdate, due);

  const net = lines.reduce(function (s, l) { return s + l.net_cents; }, 0);
  const vat = lines.reduce(function (s, l) { return s + l.vat_cents; }, 0);

  // Intaxo ignores "unit" on a line; unitid + unitsm is what sticks.
  const items = lines.map(function (l) {
    return {
      product: l.product.name,
      count: l.count,
      unitid: Number(l.product.unitid),
      unitsm: l.product.unitsm,
      pnetto: l.price_cents / 100,
      vatid: Number(l.product.vatid),
      vatsm: l.product.vatsm
    };
  });
  const query = existing
    ? Object.assign({ action: 'edit', id: Number(existing.id), items: items }, flags['issue-date'] ? { mdate: head.mdate } : {})
    : Object.assign({ action: 'add' }, head.fields, { items: items });

  const plan = [
    existing ? 'replaces the lines of draft ' + existing.id + '; its number and dates stay' : 'creates a new draft',
    pad('month', 11) + month,
    pad('buyer', 11) + customer.id + '  ' + customer.name + '  NIP ' + customer.taxid,
    pad('number', 11) + head.number,
    pad('sale date', 11) + head.sdate,
    pad('issue date', 11) + head.mdate,
    pad('due date', 11) + head.tdate + (head.payment ? '  ' + head.payment : ''),
    'lines'
  ].concat(lines.map(function (l) {
    return '  ' + pad(l.product.name, 52) + '  ' + l.quantity + ' × ' + money(l.price_cents / 100) +
      '  ' + pad(l.product.vatsm, 5) + padStart(money(l.net_cents / 100), 12);
  })).concat([
    pad('net', 11) + money(net / 100) + ' ' + head.currency,
    pad('VAT', 11) + money(vat / 100) + ' ' + head.currency,
    pad('gross', 11) + money((net + vat) / 100) + ' ' + head.currency
  ]);

  const warnings = [];
  const hours = lines.reduce(function (s, l) { return s + l.hours; }, 0);
  const expected = workingDays(month) * 8;
  if (hours !== expected) {
    warnings.push('WARNING: lines total ' + hours + ' h, but ' + month + ' has ' + (expected / 8) +
      ' working days × 8 h = ' + expected + ' h. Check for a missing or extra entry.');
  }

  const action = existing ? 'replace_invoice_lines' : 'create_invoice';
  const summary = {
    action: action,
    month: month,
    customer: { id: customer.id, name: customer.name, taxid: customer.taxid },
    number: head.number,
    sale_date: head.sdate,
    issue_date: head.mdate,
    due_date: head.tdate,
    payment: head.payment || null,
    currency: head.currency,
    lines: lines.map(function (l) {
      return { product_id: l.product.id, product: l.product.name, count: l.count, unit: l.product.unitsm,
        net_price: l.price_cents / 100, vat: l.product.vatsm, net: l.net_cents / 100 };
    }),
    net: net / 100,
    vat: vat / 100,
    gross: (net + vat) / 100,
    warnings: warnings
  };

  await runMutation(flags, {
    lines: plan,
    request: { r: 'invoices', q: query },
    warnings: warnings,
    json: summary,
    confirmHint: existing ? 'replace the lines' : 'create the draft'
  }, async function () {
    const body = await request(cfg, 'invoices', query);
    const id = existing ? existing.id : body.id;
    return {
      json: Object.assign({ id: String(id) }, summary),
      text: (existing ? 'Updated draft ' : 'Created draft ') + id + ' (' + head.number + '). Review it with: show ' + id
    };
  });
}

// Number, dates, currency and payment term for a new sales invoice, from
// Intaxo's defaults and the customer's previous invoice.
async function newInvoiceHead(cfg, customer, mdate, sdate, due) {
  const defaults = await request(cfg, 'invoices', { action: 'default', type2: '+FV', mdate: mdate, sdate: sdate });
  const from = mdate > sdate ? mdate : sdate;
  const term = await paymentTerm(cfg, customer, due ? Math.round((Date.parse(due) - Date.parse(from)) / 86400000) : null);
  const number = unpadNumber(defaults.nrdoc);
  const tdate = due || addDays(from, term.days);
  return {
    number: number,
    mdate: mdate,
    sdate: sdate,
    tdate: tdate,
    payment: term.name,
    currency: defaults.currency,
    fields: {
      type2: '+FV',
      buy: 0,
      status: 0,
      nrdoc: number,
      nrx: Number(defaults.nrx),
      c1id: Number(customer.id),
      mdate: mdate,
      sdate: sdate,
      tdate: tdate,
      ptid: Number(term.id),
      currency: defaults.currency,
      bank_id: Number(defaults.bank_def_std || defaults.bank1_def_std || 0)
    }
  };
}

// Shared tail for every mutation: print the plan and the exact request, stop unless --confirm.
async function runMutation(flags, plan, apply) {
  if (!flags.confirm) {
    output(flags, Object.assign({ dry_run: true, confirmed: false }, plan.json, { request: plan.request }), function () {
      console.log('DRY RUN - nothing was sent.');
      plan.lines.forEach(function (line) { console.log('  ' + line); });
      console.log('  request    r=' + plan.request.r + ' q=' + JSON.stringify(plan.request.q));
      plan.warnings.forEach(function (w) { console.log(w); });
      console.log('Re-run with --confirm to ' + plan.confirmHint + '.');
    });
    return;
  }
  const result = await apply();
  output(flags, Object.assign({ dry_run: false, confirmed: true }, result.json), function () {
    console.log(result.text);
    plan.warnings.forEach(function (w) { console.log(w); });
  });
}

// ------------------------------------------------------------------ reading invoices

function toInvoice(row) {
  return {
    id: row.id,
    number: row.nrdoc,
    issue_date: row.mdate,
    sale_date: row.sdate,
    due_date: row.tdate,
    customer_id: row.c1id,
    customer: row.c1name,
    customer_taxid: row.c1taxid,
    net: Number(row.vnetto),
    gross: Number(row.vbrutto),
    currency: row.currency,
    status: statusName(row.status),
    status_code: Number(row.status)
  };
}

function invoiceRow(i) {
  return pad(i.id, 9) + pad(i.number, 13) + pad(i.issue_date, 12) + pad(i.sale_date, 12) + pad(i.due_date, 12) +
    pad(clip(i.customer, 30), 32) + padStart(money(i.net), 11) + padStart(money(i.gross), 11) + '  ' +
    pad(i.currency, 5) + i.status;
}

// Invoice lines come back positionally, always in this documented order.
const ITEM_ORDER = ['id', 'kid', 'product', 'pkwiu', 'discount', 'unitid', 'unitsm', 'count', 'vatid', 'vatsm',
  'vatname', 'vatrate', 'pnetto', 'pbrutto', 'vnetto', 'vbrutto'];

function toLine(row) {
  const item = {};
  ITEM_ORDER.forEach(function (name, i) { item[name] = row['c' + (i + 1)]; });
  return {
    id: item.id,
    product: item.product,
    count: Number(item.count),
    unit: item.unitsm,
    net_price: Number(item.pnetto),
    vat: item.vatsm,
    net: Number(item.vnetto),
    gross: Number(item.vbrutto)
  };
}

// One sales invoice with its lines, or exit 2.
async function fetchInvoice(cfg, id) {
  if (!/^\d+$/.test(String(id || ''))) throw new CliError('Give an invoice id, e.g. show 5470001.', EXIT_INPUT);
  const rows = await listRows(cfg, 'invoices', INVOICE_COLUMNS, { id: Number(id), buy: 0, items: 1 });
  if (!rows.length) throw new CliError('No sales invoice with id ' + id + '.', EXIT_INPUT);
  const invoice = toInvoice(rows[0]);
  invoice.lines = (rows[0].items || []).map(toLine);
  return invoice;
}

async function cmdShow(cfg, flags, positional) {
  const invoice = await fetchInvoice(cfg, positional[0]);
  output(flags, invoice, function () {
    console.log('Invoice ' + invoice.number + '  (id ' + invoice.id + ', ' + invoice.status + ')');
    console.log('  ' + pad('buyer', 11) + invoice.customer_id + '  ' + invoice.customer + '  NIP ' + invoice.customer_taxid);
    console.log('  ' + pad('sale date', 11) + invoice.sale_date);
    console.log('  ' + pad('issue date', 11) + invoice.issue_date);
    console.log('  ' + pad('due date', 11) + invoice.due_date);
    console.log('  lines');
    invoice.lines.forEach(function (l) {
      console.log('    ' + pad(l.product, 52) + '  ' + l.count + ' ' + l.unit + ' × ' + money(l.net_price) +
        '  ' + pad(l.vat, 5) + padStart(money(l.net), 12));
    });
    console.log('  ' + pad('net', 11) + money(invoice.net) + ' ' + invoice.currency);
    console.log('  ' + pad('VAT', 11) + money(invoice.gross - invoice.net) + ' ' + invoice.currency);
    console.log('  ' + pad('gross', 11) + money(invoice.gross) + ' ' + invoice.currency);
  });
}

async function cmdInvoices(cfg, flags) {
  const query = { type2: '+FV', buy: 0, sortby: 'id desc' };
  if (flags.month) {
    const month = assertMonth(flags.month);
    query.sdate = month + '-01|' + lastDayOfMonth(month);
  }
  if (flags.customer) {
    const customer = await resolveCustomer(cfg, flags.customer);
    query.include_customer = Number(customer.id);
  }
  if (!flags.month && !flags.customer) query.limit = Number(flags.limit || 24);

  const invoices = (await listRows(cfg, 'invoices', INVOICE_COLUMNS, query)).map(toInvoice);
  output(flags, { count: invoices.length, invoices: invoices }, function () {
    if (!invoices.length) { console.log('No sales invoices found.'); return; }
    console.log(invoices.length + ' sales invoice' + (invoices.length === 1 ? '' : 's'));
    console.log('  ' + pad('id', 9) + pad('number', 13) + pad('issued', 12) + pad('sale', 12) + pad('due', 12) +
      pad('customer', 32) + padStart('net', 11) + padStart('gross', 11) + '  ' + pad('curr', 5) + 'status');
    invoices.forEach(function (i) { console.log('  ' + invoiceRow(i)); });
  });
}

// ------------------------------------------------------------------ ksef

// KSeF answers: 200 with a number is accepted; 300+ is a rejection; anything else
// (0 before sending, 100/150 while processing) means it has no final answer yet.
function ksefState(status) {
  const code = Number(status.code) || 0;
  if (status.ksef && (status.ok === 1 || code === 200)) return 'accepted';
  if (code >= 300) return 'rejected';
  if (code === 0 && !status.ok) return 'none';
  return 'pending';
}

const KSEF_POLL_SECONDS = 3;
const KSEF_WAIT_SECONDS = 120;

function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

// Checks right after queueing, then every 3 s until KSeF gives a final answer or time runs out.
async function pollKsef(cfg, id, waitSeconds) {
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const status = await ksefStatus(cfg, id);
    const state = ksefState(status);
    if (state === 'accepted' || state === 'rejected') return status;
    if (Date.now() + KSEF_POLL_SECONDS * 1000 > deadline) return status;
    await sleep(KSEF_POLL_SECONDS * 1000);
  }
}

async function ksefStatus(cfg, id) {
  return request(cfg, 'ksef', { action: 'status', did: Number(id) });
}

async function cmdKsefSend(cfg, flags, id) {
  const waitSeconds = flags.wait === undefined ? KSEF_WAIT_SECONDS : Number(flags.wait);
  if (!Number.isFinite(waitSeconds) || waitSeconds < 0) {
    throw new CliError('--wait must be a number of seconds (got "' + flags.wait + '").', EXIT_INPUT);
  }
  const invoice = await fetchInvoice(cfg, id);
  if (invoice.status !== 'draft') {
    throw new CliError(
      'Invoice ' + invoice.id + ' (' + invoice.number + ') is not a draft (' + invoice.status + '). Nothing was sent.',
      EXIT_REFUSED
    );
  }
  const before = await ksefStatus(cfg, invoice.id);
  const state = ksefState(before);
  if (state === 'accepted') {
    throw new CliError('Invoice ' + invoice.id + ' is already in KSeF as ' + before.ksef + '. Nothing was sent.', EXIT_REFUSED);
  }
  if (state === 'pending') {
    throw new CliError(
      'Invoice ' + invoice.id + ' is already queued in KSeF (code ' + before.code + '). Nothing was sent; ' +
      'follow it with: ksef status ' + invoice.id,
      EXIT_REFUSED
    );
  }
  // Never email/subject/message: the client receives the invoice through KSeF only.
  const query = { action: 'send', did: Number(invoice.id) };

  await runMutation(flags, {
    lines: [
      pad('invoice', 11) + invoice.number + '  (id ' + invoice.id + ', ' + invoice.status + ')',
      pad('buyer', 11) + invoice.customer + '  NIP ' + invoice.customer_taxid,
      pad('sale date', 11) + invoice.sale_date,
      pad('issue date', 11) + invoice.issue_date,
      pad('due date', 11) + invoice.due_date,
      pad('net', 11) + money(invoice.net) + ' ' + invoice.currency,
      pad('gross', 11) + money(invoice.gross) + ' ' + invoice.currency,
      'Sending to KSeF is final: the invoice can then only be corrected, never deleted.'
    ],
    request: { r: 'ksef', q: query },
    warnings: [],
    json: { action: 'ksef_send', invoice: invoice },
    confirmHint: 'queue it in KSeF'
  }, async function () {
    await request(cfg, 'ksef', query);
    if (flags['no-wait']) {
      return {
        json: { action: 'ksef_send', id: invoice.id, number: invoice.number, queued: true },
        text: 'Queued ' + invoice.number + ' in KSeF. Follow it with: ksef status ' + invoice.id
      };
    }
    const status = await pollKsef(cfg, invoice.id, waitSeconds);
    if (ksefState(status) === 'rejected') {
      throw new CliError('KSeF rejected ' + invoice.number + ': ' + status.code + ' ' + (status.description || ''), EXIT_ERROR);
    }
    // Never re-queue after a timeout: the invoice may still be accepted, and twice would be a duplicate.
    if (ksefState(status) !== 'accepted') {
      throw new CliError(
        invoice.number + ' is queued in KSeF, but there was no answer within ' + waitSeconds + ' s' +
        (status.code ? ' (last code ' + status.code + ')' : '') + '. Do not send it again; ' +
        'check with: ksef status ' + invoice.id,
        EXIT_PENDING
      );
    }
    return {
      json: Object.assign({ action: 'ksef_send', id: invoice.id, number: invoice.number }, status),
      text: 'Accepted by KSeF: ' + invoice.number + '\n  ' + pad('KSeF number', 13) + status.ksef
    };
  });
}

const KSEF_STATE_TEXT = {
  none: 'not sent to KSeF',
  pending: 'queued, KSeF has not answered yet',
  accepted: 'accepted',
  rejected: 'rejected'
};

async function cmdKsefStatus(cfg, flags, id) {
  const invoice = await fetchInvoice(cfg, id);
  const status = await ksefStatus(cfg, invoice.id);
  const state = ksefState(status);
  const info = {
    id: invoice.id,
    number: invoice.number,
    state: state,
    code: Number(status.code) || 0,
    description: status.description || null,
    ksef: status.ksef || null,
    session_ref: status.ss || null,
    invoice_ref: status.rf || null,
    hash: status.hash || null
  };
  output(flags, info, function () {
    console.log('Invoice ' + invoice.number + '  (id ' + invoice.id + '): ' + KSEF_STATE_TEXT[state]);
    if (info.code) console.log('  ' + pad('KSeF code', 13) + info.code + (info.description ? '  ' + info.description : ''));
    if (info.ksef) console.log('  ' + pad('KSeF number', 13) + info.ksef);
    if (info.session_ref) console.log('  ' + pad('session ref', 13) + info.session_ref);
    if (info.invoice_ref) console.log('  ' + pad('invoice ref', 13) + info.invoice_ref);
  });
}

async function cmdKsef(cfg, flags, positional) {
  const sub = positional[0];
  if (sub === 'send') return cmdKsefSend(cfg, flags, positional[1]);
  if (sub === 'status') return cmdKsefStatus(cfg, flags, positional[1]);
  throw new CliError('Usage: ksef send <invoice id> | ksef status <invoice id>', EXIT_INPUT);
}

// ------------------------------------------------------------------ pdf

// "1/08/2026" -> "1_08_2026.pdf"
function pdfName(number) {
  return String(number).replace(/\//g, '_').replace(/[\\:*?"<>|]/g, '_') + '.pdf';
}

async function cmdPdf(cfg, flags, positional) {
  const invoice = await fetchInvoice(cfg, positional[0]);
  // A draft's PDF has no KSeF number; keep it out of the archive unless asked for.
  if (invoice.status === 'draft' && !flags.draft) {
    throw new CliError(
      'Invoice ' + invoice.id + ' (' + invoice.number + ') is a draft, so its PDF has no KSeF number. ' +
      'Send it to KSeF first, or pass --draft for a preview.',
      EXIT_REFUSED
    );
  }
  const dir = path.resolve(process.cwd(), flags.out || '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new CliError('--out ' + flags.out + ' is not a directory.', EXIT_INPUT);
  }
  const body = await request(cfg, 'files', { action: 'get', id: Number(invoice.id) });
  const pdf = Buffer.from(String(body.file || ''), 'base64');
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new CliError('Intaxo did not return a PDF for invoice ' + invoice.id + '.', EXIT_ERROR);
  }
  const file = path.join(dir, pdfName(invoice.number));
  fs.writeFileSync(file, pdf);
  output(flags, { id: invoice.id, number: invoice.number, path: file, bytes: pdf.length }, function () {
    console.log(file);
  });
}

// ------------------------------------------------------------------ help

const HELP = [
  'intaxo - the monthly sales invoice from the command line: draft, KSeF, PDF',
  '',
  'Usage: intaxo <command> [options]      (intaxo <command> --help for details)',
  '',
  'Read',
  '  whoami                     check the login; shows the account and user id',
  '  customers                  customers: id, symbol, name, NIP; --search <text>',
  '  products                   catalog: id, name, unit, net price, VAT; --search <text>',
  '  invoices                   sales invoices, drafts included; --month YYYY-MM, --customer <id|name>',
  '  show <id>                  one invoice with all its lines',
  '  ksef status <id>           KSeF state, number and reference numbers',
  '',
  'Write (dry run unless --confirm)',
  '  invoice --customer <id|name> --line <product>=<hours> [--cost <product>=<amount>] ...',
  '                             build this month\'s invoice as a draft',
  '  ksef send <id>             queue a draft in KSeF and wait for the KSeF number',
  '  customer add               a new customer: --name --nip --street --code --city',
  '  product add                a new catalog product: --name --price --unit --vat',
  '',
  'Files',
  '  pdf <id>                   save the invoice PDF; prints its absolute path',
  '',
  'Options',
  '  --confirm                  actually perform a write (without it nothing is sent)',
  '  --json                     machine-readable output',
  '',
  'Environment (required, never read from disk)',
  '  INTAXO_LOGIN  INTAXO_PASSWORD',
  '',
  'Exit codes: 0 ok, 1 API or KSeF failure, 2 bad input or unresolved name,',
  '            3 missing credentials, 5 refused by invoice state, 6 KSeF not confirmed in time'
].join('\n');

const COMMAND_HELP = {
  whoami: 'intaxo whoami [--json]\n\nLogs in and shows the account id and user id.',
  customers: 'intaxo customers [--search <text>] [--json]\n\n' +
    'Lists customers with id, symbol, name and NIP. --search matches any of them, ignoring case.',
  products: 'intaxo products [--search <text>] [--json]\n\n' +
    'Lists catalog products with id, name, unit, net price, VAT rate and currency.',
  customer: 'intaxo customer add --name <full name> --nip <NIP> --street <street and number> --code <00-000> --city <city>\n' +
    '                    [--country <full Polish name, default Polska>] [--symbol <short name>] [--confirm]\n\n' +
    'Adds a customer. Dry run unless --confirm. Exit 5 if the tax id is already there.',
  product: 'intaxo product add --name <text on the invoice> --price <net PLN> --unit <godz.|szt.|...> --vat <23%>\n' +
    '                   [--symbol <short name>] [--confirm]\n\n' +
    'Adds a catalog product. Dry run unless --confirm. Exit 5 if the name is already there.\n' +
    'Priced per hour (godz.) it is billed with --line, anything else with --cost.',
  invoices: 'intaxo invoices [--month YYYY-MM] [--customer <id|name>] [--limit N] [--json]\n\n' +
    'Lists sales invoices (+FV), drafts included. --month filters by sale date.\n' +
    'Without filters it shows the latest 24 (change with --limit).',
  show: 'intaxo show <id> [--json]\n\nShows one sales invoice: header, every line and totals.',
  invoice: [
    'intaxo invoice --customer <id|name> --line <product>=<hours> [--line ...] [--cost <product>=<amount>] [options]',
    '',
    'Builds the monthly sales invoice as a draft. Dry run unless --confirm.',
    '',
    '  --customer <id|name>       required, never inferred; a name must match exactly one customer',
    '  --line <product>=<hours>   hours × the catalog net price; hours a positive multiple of 0.5',
    '                             (7.5 or 7,5); the product must be priced per hour',
    '  --cost <product>=<amount>  one unit of the product at this net amount, e.g. extra costs',
    '                             refused when $GET_PAID_COSTS works out the costs of this customer',
    '  --month YYYY-MM            billed month; default: last month until the 10th, then this month',
    '  --sale-date YYYY-MM-DD     default: last day of the billed month',
    '  --issue-date YYYY-MM-DD    default: today',
    '  --due-date YYYY-MM-DD      default: the term of the previous invoice; required for a first one',
    '  --replace                  rewrite the lines of this month\'s existing draft instead',
    '  --confirm                  create (or update) the draft',
    '',
    'Number and currency come from Intaxo\'s defaults; rate, unit and VAT from the catalog; the',
    'payment term from the customer\'s previous sales invoice (due = later of issue/sale date + term).',
    'Refuses (exit 5) when this month already has an invoice to the customer; a draft can be',
    'updated with --replace, an issued invoice never.'
  ].join('\n'),
  ksef: 'intaxo ksef send <id> [--confirm] [--wait <seconds>] [--no-wait]\nintaxo ksef status <id> [--json]',
  'ksef send': [
    'intaxo ksef send <id> [--confirm] [--wait <seconds>] [--no-wait]',
    '',
    'Queues a draft in KSeF, then checks every 3 s for up to 2 minutes for the KSeF number.',
    'Refuses anything that is not an unsent draft. Never changes the invoice, never emails anyone.',
    '',
    '  --wait <seconds>           how long to wait for KSeF (default 120)',
    '  --no-wait                  queue and return; follow up with ksef status <id>',
    '',
    'Exit 0 with the KSeF number; 1 when KSeF rejects it; 6 when there was no answer in time',
    '(it stays queued: do not send it again, check with ksef status <id>).'
  ].join('\n'),
  'ksef status': 'intaxo ksef status <id> [--json]\n\nShows the KSeF state, code, number and reference numbers.',
  pdf: [
    'intaxo pdf <id> [--out <dir>] [--draft] [--json]',
    '',
    'Saves the invoice PDF as <number>.pdf (with / replaced by _) in the current directory or',
    '--out <dir>, overwriting an earlier download, and prints the absolute path.',
    'Refuses a draft (no KSeF number yet) unless --draft is passed.'
  ].join('\n')
};

// ------------------------------------------------------------------ main

const COMMANDS = {
  whoami: cmdWhoami,
  customers: cmdCustomers,
  products: cmdProducts,
  customer: cmdCustomer,
  product: cmdProduct,
  invoice: cmdInvoice,
  invoices: cmdInvoices,
  show: cmdShow,
  ksef: cmdKsef,
  pdf: cmdPdf
};

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  const command = parsed.positional.shift();

  if (!command || command === 'help') {
    console.log(HELP);
    return;
  }
  const handler = COMMANDS[command];
  if (!handler) {
    throw new CliError('Unknown command "' + command + '". Known: ' + Object.keys(COMMANDS).join(', ') + '.', EXIT_INPUT);
  }
  if (parsed.flags.help) {
    const sub = command === 'ksef' && parsed.positional[0] ? 'ksef ' + parsed.positional[0] : command;
    console.log(COMMAND_HELP[sub] || COMMAND_HELP[command]);
    return;
  }

  if (Number(process.versions.node.split('.')[0]) < 18) {
    throw new CliError('Node 18 or newer is required (running ' + process.version + ').', EXIT_CONFIG);
  }
  await handler(loadEnv(), parsed.flags, parsed.positional);
}

main().then(
  function () { process.exit(EXIT_OK); },
  function (err) {
    const code = err instanceof CliError ? err.code : EXIT_ERROR;
    process.stderr.write((err && err.message ? err.message : String(err)) + '\n');
    process.exit(code);
  }
);
