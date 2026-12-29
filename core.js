// Pure logic: money, splitting, balances, share links. No DOM, no storage.
// All amounts are whole cents (integers), so nothing is lost to rounding.

export const MAX_CENTS = 1e12; // Rs 10 billion
const MAX_UNPACKED = 5_000_000; // stops a hostile link from filling memory

export const newId = () => crypto.randomUUID();

export function parseMoney(text) {
  const clean = String(text).replace(/^\s*(rs\.?|lkr)/i, '').replace(/[,\s]/g, '');
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  return cents <= MAX_CENTS ? cents : null;
}

export function formatMoney(cents) {
  const abs = Math.abs(cents);
  const rupees = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
  return `${cents < 0 ? '-' : ''}Rs ${rupees}.${String(abs % 100).padStart(2, '0')}`;
}

// Spots card, account and phone numbers: 10 or more digits, even with spaces or dashes between.
// A safety net, not a guarantee.
export const hasLongNumber = value => /\p{Nd}(?:[ -]?\p{Nd}){9,}/u.test(value);

// Leftover cents go one each to the first people, so shares always add up.
export function splitEqual(cents, ids) {
  const base = Math.floor(cents / ids.length);
  const extra = cents % ids.length;
  return ids.map((id, i) => ({ id, cents: base + (i < extra ? 1 : 0) }));
}

export function summarize(event) {
  const rows = new Map(event.members.map(m => [m.id, { id: m.id, paid: 0, share: 0, balance: 0 }]));
  let total = 0;
  for (const e of event.expenses) {
    total += e.cents;
    rows.get(e.payer).paid += e.cents;
    rows.get(e.payer).balance += e.cents;
    for (const s of e.shares) {
      rows.get(s.id).share += s.cents;
      rows.get(s.id).balance -= s.cents;
    }
  }
  for (const p of event.payments) {
    rows.get(p.from).balance += p.cents;
    rows.get(p.to).balance -= p.cents;
  }
  return { total, people: [...rows.values()] };
}

// Exact matches first, then biggest debtor to biggest creditor.
// Never needs more than (people - 1) transfers.
export function whoPaysWhom(people) {
  const debtors = people.filter(p => p.balance < 0).map(p => ({ id: p.id, left: -p.balance }));
  const creditors = people.filter(p => p.balance > 0).map(p => ({ id: p.id, left: p.balance }));
  const out = [];
  const pay = (d, c) => {
    const cents = Math.min(d.left, c.left);
    d.left -= cents;
    c.left -= cents;
    out.push({ from: d.id, to: c.id, cents });
  };
  for (const d of debtors) {
    const c = creditors.find(x => x.left > 0 && x.left === d.left);
    if (c) pay(d, c);
  }
  const biggest = list => list.reduce((a, b) => (b.left > a.left ? b : a));
  while (debtors.some(d => d.left > 0)) pay(biggest(debtors), biggest(creditors));
  return out;
}

// Plain text for a chat app: who sends money to whom.
export function messageText(event) {
  const { total, people } = summarize(event);
  const nameOf = new Map(event.members.map(m => [m.id, m.name]));
  const lines = whoPaysWhom(people).map(t => `${nameOf.get(t.from)} → ${nameOf.get(t.to)}: ${formatMoney(t.cents)}`);
  return [event.name, `Total spent: ${formatMoney(total)}`, '', ...(lines.length ? lines : ['All settled. Nobody owes anything.'])].join('\n');
}

// ---------- Validation: backups and links are untrusted input ----------

const fail = msg => { throw new Error(msg); };
const text = (v, max) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('Invalid text');
  return v.trim();
};
const idOf = v => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : fail('Invalid id'));
const amount = (v, min = 1) => (Number.isSafeInteger(v) && v >= min && v <= MAX_CENTS ? v : fail('Invalid amount'));
const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fail('Invalid date'));
const list = v => (Array.isArray(v) ? v : fail('Invalid list'));
const unique = ids => (new Set(ids).size === ids.length ? ids : fail('Duplicate id'));

export function cleanEvent(raw) {
  if (!raw || typeof raw !== 'object') fail('Invalid event');
  const members = list(raw.members).map(m => ({ id: idOf(m.id), name: text(m.name, 60) }));
  const known = new Set(unique(members.map(m => m.id)));
  const member = v => (known.has(v) ? v : fail('Unknown person'));

  const expenses = list(raw.expenses).map(e => {
    const shares = list(e.shares).map(s => ({ id: member(s.id), cents: amount(s.cents, 0) }));
    unique(shares.map(s => s.id));
    const cents = amount(e.cents);
    if (shares.reduce((sum, s) => sum + s.cents, 0) !== cents) fail('Shares do not add up');
    return {
      id: idOf(e.id), desc: text(e.desc, 100), cents, payer: member(e.payer), date: day(e.date),
      mode: e.mode === 'exact' ? 'exact' : 'equal', shares,
    };
  });
  const payments = list(raw.payments).map(p => {
    if (p.from === p.to) fail('Invalid payment');
    return { id: idOf(p.id), from: member(p.from), to: member(p.to), cents: amount(p.cents), date: day(p.date) };
  });
  unique(expenses.map(e => e.id));
  unique(payments.map(p => p.id));
  return {
    id: idOf(raw.id), name: text(raw.name, 80), members, expenses, payments,
    updatedAt: Number.isSafeInteger(raw.updatedAt) && raw.updatedAt > 0 && raw.updatedAt < 8e15 ? raw.updatedAt : 1,
  };
}

// ---------- Share links ----------

const toBase64Url = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function pump(bytes, transform) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_UNPACKED) { reader.cancel().catch(() => {}); fail('Link is too large'); }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

// People become list positions and equal splits store no amounts: shorter links.
export async function encodeShare(event) {
  const pos = new Map(event.members.map((m, i) => [m.id, i]));
  const data = [
    event.name, event.updatedAt, event.members.map(m => m.name),
    event.expenses.map(e => [e.desc, e.cents, pos.get(e.payer), e.date,
      e.shares.map(s => pos.get(s.id)), ...(e.mode === 'exact' ? [e.shares.map(s => s.cents)] : [])]),
    event.payments.map(p => [pos.get(p.from), pos.get(p.to), p.cents, p.date]),
  ];
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream === 'undefined') return '0' + toBase64Url(bytes);
  return '1' + toBase64Url(await pump(bytes, new CompressionStream('deflate')));
}

export async function decodeShare(code) {
  let bytes = fromBase64Url(code.slice(1));
  if (code[0] === '1') {
    if (typeof DecompressionStream === 'undefined') fail('Please update your browser to open this link');
    bytes = await pump(bytes, new DecompressionStream('deflate'));
  } else if (code[0] !== '0') fail('Unknown link version');
  const [name, updatedAt, names, expenses, payments] = JSON.parse(new TextDecoder().decode(bytes));
  const m = i => 'm' + i;
  return cleanEvent({
    id: 'shared', name, updatedAt,
    members: list(names).map((n, i) => ({ id: m(i), name: n })),
    expenses: list(expenses).map(([desc, cents, payer, date, who, exact], i) => ({
      id: 'e' + i, desc, cents, payer: m(payer), date, mode: exact ? 'exact' : 'equal',
      shares: exact ? list(who).map((w, k) => ({ id: m(w), cents: exact[k] })) : splitEqual(cents, list(who).map(m)),
    })),
    payments: list(payments).map(([from, to, cents, date], i) => ({ id: 'p' + i, from: m(from), to: m(to), cents, date })),
  });
}
