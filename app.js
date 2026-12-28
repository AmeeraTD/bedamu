import { newId, parseMoney, formatMoney, splitEqual, summarize, whoPaysWhom, cleanEvent, encodeShare, decodeShare } from './core.js';
import { allEvents, getEvent, putEvent, removeEvent, changeEvent, importEvents, onOtherTabChange } from './store.js';

const app = document.getElementById('app');
const LONG_LINK = 6000;

// ---------- Small helpers ----------

// Builds elements. Text always goes in as text, never as HTML, so names can't inject code.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
}
const ICONS = {
  plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
  share: 'M12 15V4M8 7.5L12 3.5l4 4M5 12v7h14v-7', arrow: 'M5 12h14M13 6l6 6-6 6', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
// First letter as people see it, so Sinhala and Tamil vowel signs stay attached.
const letters = typeof Intl.Segmenter === 'undefined' ? null : new Intl.Segmenter();
const initial = name => (letters ? letters.segment(name)[Symbol.iterator]().next().value.segment : [...name][0]).toUpperCase();
const avatar = (name, i) => h('span', { class: `avatar c${i % 8}`, 'aria-hidden': 'true' }, initial(name));
const stack = members => h('span', { class: 'stack', 'aria-hidden': 'true' },
  members.slice(0, 5).map((m, i) => avatar(m.name, i)), members.length > 5 && h('span', { class: 'avatar more' }, `+${members.length - 5}`));

// Picks a picture from the expense name. Only decoration: nothing is saved.
const PICTURES = [
  [/hotel|villa|room|stay|airbnb|cabana|rent/i, '🏨'], [/petrol|diesel|fuel|gas\b/i, '⛽'],
  [/van|bus|taxi|cab|uber|pickme|tuk|train|transport|parking|highway/i, '🚐'],
  [/dinner|lunch|breakfast|food|rice|kottu|pizza|restaurant|bbq|meal/i, '🍛'], [/tea|coffee|cafe|drink|juice|beer/i, '🥤'],
  [/grocer|keells|cargills|market|shop/i, '🛒'], [/ticket|entrance|entry|movie|safari|park/i, '🎟️'],
  [/electric|water|wifi|internet|bill|dialog|slt/i, '💡'], [/gift|cake|birthday/i, '🎁'],
];
const picture = desc => PICTURES.find(([words]) => words.test(desc))?.[1] ?? '🧾';

// A row of options where one is chosen. Real radio buttons underneath, so keyboards work.
let groups = 0;
function choice(label, cls, options, selected, onchange = () => {}) {
  const name = 'choice' + ++groups;
  const inputs = options.map(o => h('input', { type: 'radio', name, value: o.value, checked: o.value === selected, onchange }));
  return {
    el: h('fieldset', {}, h('legend', {}, label), h('div', { class: cls }, options.map((o, i) => h('label', {}, inputs[i], h('span', {}, o.label))))),
    get value() { return inputs.find(i => i.checked).value; },
  };
}

const button = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);
const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
const showDay = s => new Date(s + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const showTime = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

// Opens a dialog. onSubmit returns an error message to stay open, or nothing to close.
function dialog({ title, body, submit, danger, onSubmit }) {
  const error = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { type: 'submit', class: danger ? 'danger' : 'primary' }, submit);
  const close = () => { box.close(); box.remove(); };
  const box = h('dialog', { 'aria-label': title, onclose: () => box.remove() },
    h('form', {
      noValidate: true,
      oninput: () => { error.textContent = ''; },
      onsubmit: async ev => {
        ev.preventDefault();
        ok.disabled = true;
        error.textContent = '';
        try {
          const problem = await onSubmit();
          if (problem) error.textContent = problem;
          else close();
        } catch (err) {
          console.error(err);
          error.textContent = 'Could not save. Your browser may be out of space or in private mode.';
        }
        ok.disabled = false;
      },
    },
    h('div', { class: 'sheet-head' }, h('h2', {}, title), button(icon('close'), close, 'round', { 'aria-label': 'Close' })),
    h('div', { class: 'sheet-body' }, body), error,
    h('div', { class: 'actions' }, danger && button('Cancel', close), ok)));
  document.body.append(box);
  box.showModal();
}

async function change(id, edit) {
  const saved = await changeEvent(id, edit);
  if (!saved) toast('That event was deleted');
  await render();
}

// ---------- Home ----------

async function homePage() {
  const events = (await allEvents()).sort((a, b) => b.updatedAt - a.updatedAt);
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restore(file) });
  const create = () => button([icon('plus'), 'New event'], newEvent, 'accent');
  return [
    h('div', { class: 'bar' }, h('span', { class: 'brand' }, h('img', { src: 'icon.svg', alt: '', width: 32, height: 32 }), h('span', { lang: 'si' }, 'බෙදමු'))),
    h('header', { class: 'hero' },
      h('h1', {}, events.length ? 'Your events' : 'Share the costs, settle in rupees'),
      h('p', {}, events.length
        ? `${plural(events.length, 'event', 'events')} saved on this device`
        : 'Add what everyone paid and see exactly who sends money to whom. No account needed.'),
      create()),
    events.length > 0 && h('ul', { class: 'events' }, events.map(e => {
      const { total, people } = summarize(e);
      const left = whoPaysWhom(people).length;
      return h('li', {}, h('a', { class: 'card event', href: '#/e/' + e.id },
        h('span', { class: 'event-top' }, h('strong', {}, e.name),
          !e.expenses.length ? h('span', { class: 'tag' }, 'New')
            : left ? h('span', { class: 'tag warn' }, `${plural(left, 'payment', 'payments')} left`)
              : h('span', { class: 'tag ok' }, 'Settled')),
        h('span', { class: 'event-end' }, stack(e.members), h('span', { class: 'money' }, formatMoney(total)))));
    })),
    h('section', { class: 'card backup' },
      h('div', {}, h('h2', {}, icon('lock'), 'Your data stays here'),
        h('p', { class: 'muted' }, 'Events are saved only in this browser. Clearing browser data deletes them, so keep a backup.')),
      h('div', { class: 'row' },
        events.length > 0 && button('Download backup', () => backup(events)),
        button('Restore backup', () => file.click()), file)),
  ];
}

function newEvent() {
  const name = h('input', { maxLength: 80, placeholder: 'Ella trip', autofocus: true });
  const names = [];
  const chips = h('div', { class: 'chips' });
  const person = h('input', {
    maxLength: 200, placeholder: 'Type a name', enterKeyHint: 'enter',
    onkeydown: ev => { if (ev.key === 'Enter' && !ev.isComposing && person.value.trim()) { ev.preventDefault(); addPerson(); } },
  });
  const hint = h('p', { class: 'muted', role: 'status' }, 'Include yourself. Add at least two people.');
  // Accepts one name, or several separated by commas.
  function addPerson() {
    for (const n of person.value.split(/[\n,]/).map(x => x.trim()).filter(Boolean)) {
      if (n.length > 60) { hint.textContent = 'Names can be up to 60 characters.'; return false; }
      if (names.some(x => x.toLowerCase() === n.toLowerCase())) { hint.textContent = `${n} is already added. Use an initial to tell them apart.`; return false; }
      names.push(n);
      hint.textContent = `${plural(names.length, 'person', 'people')} added.`;
      const chip = h('span', { class: 'chip' }, avatar(n, names.length - 1), h('span', {}, n),
        button(icon('close'), () => { names.splice(names.indexOf(n), 1); chip.remove(); hint.textContent = `${n} removed.`; person.focus(); }, 'chip-x', { 'aria-label': `Remove ${n}` }));
      chips.append(chip);
    }
    person.value = '';
    person.focus();
    return true;
  }
  dialog({
    title: 'New event', submit: 'Create event',
    body: [field('Event name', name),
      h('div', { class: 'joined' }, field('Who is in?', person), button('Add', addPerson)), chips, hint],
    onSubmit: async () => {
      if (person.value.trim() && !addPerson()) return hint.textContent;
      if (!name.value.trim()) return 'Enter an event name.';
      if (names.length < 2) return 'Add at least two people.';
      const event = {
        id: newId(), name: name.value.trim(), updatedAt: Date.now(),
        members: names.map(n => ({ id: newId(), name: n })), expenses: [], payments: [],
      };
      await putEvent(event);
      navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear our data
      location.hash = '#/e/' + event.id;
    },
  });
}

function backup(events) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'bedamu', version: 1, events })], { type: 'application/json' }));
  h('a', { href: url, download: `bedamu-backup-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function restore(input) {
  const file = input.files[0];
  if (!file) return;
  let events;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'bedamu') throw new Error('Not a backup');
    events = data.events.map(cleanEvent);
  } catch {
    input.value = '';
    return toast('That file is not a valid බෙදමු backup');
  }
  try {
    const saved = await importEvents(events);
    toast(saved ? `Restored ${plural(saved, 'event', 'events')}` : 'You already have the latest version of everything in that file');
    await render();
  } catch {
    toast('Could not save the backup in this browser');
  }
}

// ---------- Event (organizer and read-only share view) ----------

let openTab = 'settle';

function eventPage(event, editable) {
  const { total, people } = summarize(event);
  const nameOf = new Map(event.members.map(m => [m.id, m.name]));
  const indexOf = new Map(event.members.map((m, i) => [m.id, i]));
  const who = id => h('span', { class: 'who' }, avatar(nameOf.get(id), indexOf.get(id)), h('span', {}, nameOf.get(id)));
  const transfers = whoPaysWhom(people);
  const paid = event.payments.reduce((sum, p) => sum + p.cents, 0);
  const left = transfers.reduce((sum, t) => sum + t.cents, 0);
  const add = (cls = 'accent') => button([icon('plus'), 'Add expense'], () => editExpense(event), cls);
  const empty = (pic, title, detail, action) => h('div', { class: 'card empty' },
    h('span', { class: 'pic', 'aria-hidden': 'true' }, pic), h('h2', {}, title), h('p', { class: 'muted' }, detail), action);

  const bar = h('span', {});
  bar.style.width = `${paid + left ? (paid / (paid + left)) * 100 : 0}%`;

  const settle = [
    !event.expenses.length && !event.payments.length
      ? empty('🧾', 'Nothing to settle yet', editable ? 'Add the first expense and the payments work themselves out.' : 'No expenses have been added.', editable && add('primary'))
      : !transfers.length ? empty('🎉', 'All settled', 'Nobody owes anything.')
        : h('div', { class: 'card flush' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', {}, 'Sends to'), h('th', { class: 'num' }, 'Amount'))),
          h('tbody', {}, transfers.map(t => h('tr', {}, h('td', {}, who(t.from)), h('td', {}, who(t.to)),
            h('td', { class: 'num' }, h('div', { class: 'amount' }, h('strong', {}, formatMoney(t.cents)),
              editable && button([icon('check'), 'Mark paid'], () => markPaid(event, t, nameOf), 'small')))))))),
    event.payments.length > 0 && h('section', {}, h('h2', {}, 'Payments made'),
      h('ul', { class: 'card flush lines' }, event.payments.map(p => h('li', { class: 'line' },
        h('span', { class: 'pic ok', 'aria-hidden': 'true' }, icon('check')),
        h('span', { class: 'grow' }, h('strong', {}, `${nameOf.get(p.from)} paid ${nameOf.get(p.to)}`), h('small', {}, showDay(p.date))),
        h('div', { class: 'amount' }, h('strong', {}, formatMoney(p.cents)),
          editable && button('Undo', () => dialog({
            title: 'Undo this payment?', submit: 'Undo payment', danger: true,
            body: h('p', {}, `${formatMoney(p.cents)} from ${nameOf.get(p.from)} to ${nameOf.get(p.to)} will count as unpaid again.`),
            onSubmit: () => change(event.id, ev => { ev.payments = ev.payments.filter(x => x.id !== p.id); }),
          }), 'small')))))),
  ];

  const byDay = new Map();
  for (const e of [...event.expenses].sort((a, b) => b.date.localeCompare(a.date))) {
    if (!byDay.has(e.date)) byDay.set(e.date, []);
    byDay.get(e.date).push(e);
  }
  const expenses = byDay.size
    ? [...byDay].map(([date, items]) => h('section', { class: 'day' }, h('h2', {}, showDay(date)),
      h('ul', { class: 'card flush lines' }, items.map(e => {
        const sharers = e.shares.length === event.members.length ? 'everyone' : e.shares.map(s => nameOf.get(s.id)).join(', ');
        const content = [h('span', { class: 'pic', 'aria-hidden': 'true' }, picture(e.desc)),
          h('span', { class: 'grow' }, h('strong', {}, e.desc), h('small', {}, `${nameOf.get(e.payer)} paid for ${sharers}`)),
          h('strong', { class: 'money' }, formatMoney(e.cents))];
        return h('li', {}, editable
          ? h('button', { type: 'button', class: 'line', onclick: () => editExpense(event, e) }, content)
          : h('div', { class: 'line' }, content));
      }))))
    : empty('🍛', 'No expenses yet', 'Food, fuel, tickets: add whatever someone paid for.', editable && add('primary'));

  const most = Math.max(1, ...people.map(p => Math.abs(p.balance)));
  const everyone = [
    h('ul', { class: 'card flush lines' }, people.map(p => {
      const fill = h('span', { class: p.balance < 0 ? 'owes' : 'gets' });
      fill.style.width = `${(Math.abs(p.balance) / most) * 50}%`;
      return h('li', { class: 'line person-line' }, avatar(nameOf.get(p.id), indexOf.get(p.id)),
        h('span', { class: 'grow' }, h('strong', {}, nameOf.get(p.id)), h('small', {}, `Paid ${formatMoney(p.paid)}`), h('small', {}, `Share ${formatMoney(p.share)}`)),
        h('span', { class: 'num' }, h('strong', {}, p.balance ? formatMoney(Math.abs(p.balance)) : 'Settled'),
          p.balance !== 0 && h('small', { class: p.balance > 0 ? 'good' : 'bad' }, p.balance > 0 ? 'gets back' : 'owes')),
        h('span', { class: 'balance', 'aria-hidden': 'true' }, fill));
    })),
    editable && h('div', { class: 'row spread' },
      button('Edit people', () => editPeople(event)),
      button('Delete event', () => dialog({
        title: `Delete ${event.name}?`, submit: 'Delete event', danger: true,
        body: h('p', {}, 'This removes the event from this browser and cannot be undone.'),
        onSubmit: async () => { await removeEvent(event.id); location.hash = '#/'; },
      }), 'danger-text')),
  ];

  const panels = { settle, expenses, people: everyone };
  const panel = h('div', { class: 'panel' });
  const labels = { settle: 'Settle up', expenses: 'Expenses', people: 'People' };
  const tabs = Object.keys(panels).map(key => button(labels[key], () => show(key), '', { 'data-tab': key }));
  function show(key) {
    openTab = key;
    tabs.forEach(t => t.setAttribute('aria-pressed', String(t.dataset.tab === key)));
    panel.replaceChildren(...[panels[key]].flat().filter(Boolean));
  }
  show(openTab);

  return [
    h('div', { class: 'bar' },
      editable ? h('a', { href: '#/', class: 'back' }, icon('back'), 'All events')
        : h('span', { class: 'brand' }, h('img', { src: 'icon.svg', alt: '', width: 32, height: 32 }), h('span', { lang: 'si' }, 'බෙදමු')),
      editable && button([icon('share'), 'Share'], () => share(event))),
    h('div', { class: 'layout' },
      h('div', { class: 'side' },
        h('header', { class: 'hero' },
          h('h1', {}, event.name),
          h('p', { class: 'total' }, formatMoney(total)),
          h('p', {}, `spent by ${plural(event.members.length, 'person', 'people')}`),
          stack(event.members),
          paid + left > 0 && h('div', { class: 'progress' }, h('div', { class: 'track' }, bar),
            h('p', {}, left ? `${formatMoney(left)} still to be paid` : 'Everything is paid')),
          editable && add()),
        !editable && h('p', { class: 'note' }, icon('lock'), h('span', {}, 'Read-only copy. Ask the organizer for a new link to see later changes.')),
        h('p', { class: 'muted updated' }, `Updated ${showTime(event.updatedAt)}`)),
      h('div', { class: 'content' }, h('div', { class: 'tabs', role: 'group', 'aria-label': 'Sections' }, tabs), panel,
        !editable && h('p', { class: 'center' }, h('a', { href: '#/' }, 'Split your own expenses')))),
    editable && event.expenses.length > 0 && h('div', { class: 'fab' }, add()),
  ];
}

function markPaid(event, t, nameOf) {
  const amount = h('input', { inputMode: 'decimal', value: (t.cents / 100).toFixed(2), autofocus: true });
  dialog({
    title: `${nameOf.get(t.from)} paid ${nameOf.get(t.to)}`, submit: 'Save payment',
    body: field('Amount (Rs)', amount),
    onSubmit: async () => {
      const cents = parseMoney(amount.value);
      if (!cents) return 'Enter an amount like 1500 or 1500.50.';
      if (cents > t.cents) return `That is more than the ${formatMoney(t.cents)} owed.`;
      await change(event.id, ev => { ev.payments.push({ id: newId(), from: t.from, to: t.to, cents, date: today() }); });
    },
  });
}

function editExpense(event, old) {
  const desc = h('input', { maxLength: 100, value: old?.desc ?? '', placeholder: 'Dinner' });
  const amount = h('input', { inputMode: 'decimal', value: old ? (old.cents / 100).toFixed(2) : '', placeholder: '0.00', autofocus: !old, oninput: refresh });
  const payer = choice('Paid by', 'pills', event.members.map((m, i) => ({ value: m.id, label: [avatar(m.name, i), m.name] })), old?.payer ?? event.members[0].id);
  const date = h('input', { type: 'date', value: old?.date ?? today() });
  const mode = choice('Split', 'segments', [{ value: 'equal', label: 'Equally' }, { value: 'exact', label: 'Exact amounts' }], old?.mode ?? 'equal', refresh);
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });

  const rows = event.members.map((m, i) => {
    const had = old?.shares.find(s => s.id === m.id);
    const check = h('input', { type: 'checkbox', checked: old ? !!had : true, onchange: refresh });
    const equal = h('span', { class: 'num' });
    const exact = h('input', { inputMode: 'decimal', class: 'num', placeholder: '0.00', 'aria-label': `Amount for ${m.name}`, oninput: refresh,
      value: old?.mode === 'exact' && had ? (had.cents / 100).toFixed(2) : '' });
    return { id: m.id, check, equal, exact, el: h('div', { class: 'sharer' }, h('label', {}, check, avatar(m.name, i), h('span', {}, m.name)), equal, exact) };
  });

  function refresh() {
    const cents = parseMoney(amount.value) || 0;
    const picked = rows.filter(r => r.check.checked);
    const isExact = mode.value === 'exact';
    const shares = new Map(picked.length ? splitEqual(cents, picked.map(r => r.id)).map(s => [s.id, s.cents]) : []);
    for (const r of rows) {
      r.exact.hidden = !isExact || !r.check.checked;
      r.equal.hidden = isExact;
      r.equal.textContent = shares.has(r.id) ? formatMoney(shares.get(r.id)) : '';
    }
    const left = cents - picked.reduce((sum, r) => sum + (parseMoney(r.exact.value) || 0), 0);
    status.textContent = !isExact ? '' : left === 0 ? 'Adds up to the full amount.' : left > 0 ? `${formatMoney(left)} left to assign.` : `${formatMoney(-left)} too much.`;
  }
  refresh();

  const remove = old && button('Delete expense', ev => {
    ev.target.closest('dialog').remove();
    dialog({
      title: `Delete ${old.desc}?`, submit: 'Delete expense', danger: true,
      body: h('p', {}, 'This cannot be undone.'),
      onSubmit: () => change(event.id, e => { e.expenses = e.expenses.filter(x => x.id !== old.id); }),
    });
  }, 'danger-text');

  dialog({
    title: old ? 'Edit expense' : 'Add expense', submit: 'Save expense',
    body: [
      h('label', { class: 'big-amount' }, h('span', { class: 'sr' }, 'Amount in rupees'), h('span', { 'aria-hidden': 'true' }, 'Rs'), amount),
      field('What was it for?', desc), payer.el, field('Date', date), mode.el,
      h('fieldset', {}, h('legend', {}, 'Who shares it?'), rows.map(r => r.el)), status, remove],
    onSubmit: async () => {
      const cents = parseMoney(amount.value);
      const picked = rows.filter(r => r.check.checked);
      if (!desc.value.trim()) return 'Enter what it was for.';
      if (!cents) return 'Enter an amount like 1500 or 1500.50.';
      if (!date.value) return 'Choose a date.';
      if (!picked.length) return 'Choose at least one person to share it.';
      let shares = splitEqual(cents, picked.map(r => r.id));
      if (mode.value === 'exact') {
        shares = picked.map(r => ({ id: r.id, cents: r.exact.value.trim() ? parseMoney(r.exact.value) : 0 }));
        if (shares.some(s => s.cents === null)) return 'One of the amounts is not a valid number.';
        if (shares.reduce((sum, s) => sum + s.cents, 0) !== cents) return 'The amounts must add up to the total.';
        shares = shares.filter(s => s.cents > 0);
      }
      const next = { id: old?.id ?? newId(), desc: desc.value.trim(), cents, payer: payer.value, date: date.value, mode: mode.value, shares };
      let missing = false;
      await change(event.id, ev => {
        // Someone may have been removed in another tab while this form was open.
        const known = new Set(ev.members.map(m => m.id));
        missing = !known.has(next.payer) || shares.some(s => !known.has(s.id));
        if (missing) return;
        const i = ev.expenses.findIndex(x => x.id === next.id);
        if (i < 0) ev.expenses.push(next); else ev.expenses[i] = next;
      });
      if (missing) return 'Someone in this expense was removed. Close this and try again.';
    },
  });
}

function editPeople(event) {
  const box = h('div', { class: 'people' });
  const isUsed = (ev, id) => ev.expenses.some(e => e.payer === id || e.shares.some(s => s.id === id)) || ev.payments.some(p => p.from === id || p.to === id);
  const rows = [];
  const add = (id, name = '') => {
    const input = h('input', { maxLength: 60, value: name, 'aria-label': 'Name', placeholder: 'Name' });
    const row = { id, input };
    const used = isUsed(event, id);
    const el = h('div', { class: 'person' }, input,
      used ? h('small', { class: 'muted' }, 'In use') : button('Remove', () => { rows.splice(rows.indexOf(row), 1); el.remove(); }, 'small'));
    rows.push(row);
    box.append(el);
    return input;
  };
  event.members.forEach(m => add(m.id, m.name));
  dialog({
    title: 'Edit people', submit: 'Save people',
    body: [box, button('Add person', () => add(newId()).focus()),
      h('p', { class: 'muted' }, 'New people are not added to past expenses. People already in an expense or payment cannot be removed.')],
    onSubmit: async () => {
      const members = rows.map(r => ({ id: r.id, name: r.input.value.trim() })).filter(m => m.name || isUsed(event, m.id));
      if (members.some(m => !m.name)) return 'Everyone needs a name.';
      if (members.length < 2) return 'Keep at least two people.';
      if (new Set(members.map(m => m.name.toLowerCase())).size !== members.length) return 'Two people have the same name.';
      await change(event.id, ev => {
        const kept = new Set(members.map(m => m.id));
        ev.members = [...members, ...ev.members.filter(m => !kept.has(m.id) && isUsed(ev, m.id))];
      });
    },
  });
}

async function share(event) {
  const url = `${location.origin}${location.pathname}#v=${await encodeShare(event)}`;
  const input = h('input', { readOnly: true, value: url, onfocus: () => input.select() });
  dialog({
    title: 'Share a read-only link', submit: 'Copy link',
    body: [
      h('p', {}, 'Friends can see who pays whom without an account. They cannot change your event.'),
      field('Link', input),
      h('p', { class: 'muted' }, 'Anyone with this link can see this event. It shows the event as it is now, so send a new link after changes.'),
      url.length > LONG_LINK && h('p', { class: 'note' }, 'This is a big event, so the link is long. Some chat apps may cut it off. Test it before you rely on it.'),
      navigator.share && button('Send with an app', () => navigator.share({ title: event.name, url }).catch(() => {}))],
    onSubmit: async () => {
      try { await navigator.clipboard.writeText(url); } catch { input.focus(); return 'Could not copy. Select the link and copy it yourself.'; }
      toast('Link copied');
    },
  });
}

// ---------- Start ----------

const message = (title, detail) => [
  h('header', { class: 'hero' }, h('h1', {}, title), h('p', {}, detail), h('a', { href: '#/' }, 'Go to my events'))];

let renderCount = 0;
async function render() {
  const mine = ++renderCount;
  const hash = location.hash;
  let title = 'බෙදමු', page;
  if (hash.startsWith('#v=')) {
    try {
      const event = await decodeShare(hash.slice(3));
      title = event.name;
      page = eventPage(event, false);
    } catch (err) {
      console.warn(err);
      page = message('This link does not work', 'It may have been cut off when it was sent, or your browser may be too old. Ask the organizer to send it again.');
    }
  } else {
    try {
      const id = /^#\/e\/([\w-]+)$/.exec(hash)?.[1];
      const event = id && await getEvent(id);
      if (event) title = event.name;
      page = !id ? await homePage() : event ? eventPage(event, true)
        : message('Event not found', 'It is not saved in this browser. It may have been deleted, or made on another device.');
    } catch (err) {
      console.error(err);
      page = message('Cannot open your saved events', 'Your browser is blocking storage. Try leaving private mode, then reload.');
    }
  }
  if (mine !== renderCount) return; // a newer render has started
  document.title = title;
  app.replaceChildren(...page.filter(Boolean));
}

addEventListener('hashchange', () => {
  openTab = 'settle';
  document.querySelectorAll('dialog').forEach(d => d.remove());
  render();
  scrollTo(0, 0);
});
onOtherTabChange(render);
render();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(console.warn);
