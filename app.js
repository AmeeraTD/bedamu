import { newId, hasLongNumber, parseMoney, formatMoney, splitEqual, summarize, whoPaysWhom, messageText, cleanEvent, encodeShare, decodeShare } from './core.js';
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
  plus: 'M12 5v14M5 12h14', edit: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', alert: 'M12 4l9 16H3zM12 10v4M12 17v.1', back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6', share: 'M12 15V4M8 7.5L12 3.5l4 4M5 12v7h14v-7', arrow: 'M5 12h14M13 6l6 6-6 6', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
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

const privacyNote = () => h('p', { class: 'privacy' }, icon('lock'),
  h('span', {}, 'Don\'t add bank account, card or PIN numbers. Anyone with the share link can see what you write.'));
const NUMBER_BLOCKED = 'That looks like a card, account or phone number. Remove it, because anyone with the share link could see it.';

// Remembers when the last backup was downloaded. Backups always hold every event.
const lastBackup = () => { try { return Number(localStorage.getItem('bedamu-backup')) || 0; } catch { return 0; } };
const needsBackup = event => event.expenses.length > 0 && event.updatedAt > lastBackup();

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

// Opens a dialog. onSubmit returns an error message to stay open, or nothing to close.
function dialog({ title, body, submit, danger, side, onSubmit }) {
  const error = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { type: 'submit', class: danger ? 'danger' : 'primary' }, submit);
  const close = () => { box.close(); box.remove(); };
  const box = h('dialog', { class: side ? 'drawer' : '', 'aria-label': title, onclose: () => box.remove() },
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
  const unsaved = events.filter(needsBackup).length;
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
    h('section', { class: `card backup${unsaved ? ' due' : ''}` },
      h('div', {}, h('h2', {}, icon('lock'), unsaved ? 'Time for a backup' : 'Your data stays here'),
        h('p', { class: 'muted' }, unsaved
          ? `${plural(unsaved, 'event has', 'events have')} changes since your last backup. Clearing browser data deletes everything, so save a copy.`
          : 'Events are saved only in this browser and stay after a refresh. Clearing browser data deletes them, so keep a backup.')),
      h('div', { class: 'row' },
        events.length > 0 && button('Download backup', backup, unsaved ? 'primary' : ''),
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
      h('div', { class: 'joined' }, field('Who is in?', person), button('Add', addPerson)), chips, hint, privacyNote()],
    onSubmit: async () => {
      if (person.value.trim() && !addPerson()) return hint.textContent;
      if (!name.value.trim()) return 'Enter an event name.';
      if ([name.value, ...names].some(hasLongNumber)) return NUMBER_BLOCKED;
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

async function backup() {
  let events;
  try { events = await allEvents(); } catch { return toast('Cannot read your saved events'); }
  const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'bedamu', version: 1, events })], { type: 'application/json' }));
  h('a', { href: url, download: `bedamu-backup-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  try { localStorage.setItem('bedamu-backup', String(Date.now())); } catch { /* the reminder just stays */ }
  toast('Backup downloaded. Keep it somewhere private.');
  await render();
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

const confirmUndo = (event, p, nameOf) => dialog({
  title: 'Undo this payment?', submit: 'Undo payment', danger: true,
  body: h('p', {}, `${formatMoney(p.cents)} from ${nameOf.get(p.from)} to ${nameOf.get(p.to)} will count as unpaid again.`),
  onSubmit: () => change(event.id, ev => { ev.payments = ev.payments.filter(x => x.id !== p.id); }),
});
function renameEvent(event) {
  const name = h('input', { maxLength: 80, value: event.name, autofocus: true });
  dialog({
    title: 'Rename event', submit: 'Save name', body: [field('Event name', name), privacyNote()],
    onSubmit: () => {
      const next = name.value.trim();
      if (!next) return 'Enter an event name.';
      if (hasLongNumber(next)) return NUMBER_BLOCKED;
      if (next !== event.name) return change(event.id, ev => { ev.name = next; });
    },
  });
}
const renameButton = event => button(icon('edit'), () => renameEvent(event), 'round rename', { 'aria-label': 'Rename event', title: 'Rename event' });

async function copyMessage(event) {
  const message = messageText(event);
  try {
    await navigator.clipboard.writeText(message);
    toast('Message copied. Paste it into your chat.');
  } catch {
    // Some browsers block copying, so show the text to copy by hand.
    const box = h('textarea', { readOnly: true, rows: 8, value: message, onfocus: () => box.select() });
    dialog({ title: 'Copy this message', submit: 'Done', body: field('Message', box), onSubmit: () => {} });
  }
}
const copyButton = (event, cls = '') => button([icon('copy'), 'Copy as message'], () => copyMessage(event), cls);

const confirmDelete = event => dialog({
  title: 'Are you sure?', submit: 'Yes, delete', danger: true,
  body: h('p', {}, 'You are about to delete ', h('strong', {}, event.name), ` with ${plural(event.members.length, 'person', 'people')} and ${plural(event.expenses.length, 'expense', 'expenses')}. This cannot be undone.`),
  onSubmit: async () => { await removeEvent(event.id); location.hash = '#/'; },
});
const checkNote = () => h('p', { class: 'note check' }, icon('alert'),
  h('span', {}, h('strong', {}, 'Check with the organizer before you pay.'), ' Anyone can make a link like this, so confirm the amount first.'));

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
    !editable && transfers.length > 0 && checkNote(),
    !event.expenses.length && !event.payments.length
      ? empty('🧾', 'Nothing to settle yet', editable ? 'Add the first expense and the payments work themselves out.' : 'No expenses have been added.', editable && add('primary'))
      : !transfers.length ? empty('🎉', 'All settled', 'Nobody owes anything.')
        : h('div', { class: 'card flush' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', {}, 'Sends to'), h('th', { class: 'num' }, 'Amount'))),
          h('tbody', {}, transfers.map(t => h('tr', {}, h('td', {}, who(t.from)), h('td', {}, who(t.to)),
            h('td', { class: 'num' }, h('div', { class: 'amount' }, h('strong', {}, formatMoney(t.cents)),
              editable && button([icon('check'), 'Mark paid'], () => markPaid(event, t, nameOf), 'small')))))))),
    editable && transfers.length > 0 && h('div', { class: 'row' }, copyButton(event)),
    event.payments.length > 0 && h('section', {}, h('h2', {}, 'Payments made'),
      h('ul', { class: 'card flush lines' }, event.payments.map(p => h('li', { class: 'line' },
        h('span', { class: 'pic ok', 'aria-hidden': 'true' }, icon('check')),
        h('span', { class: 'grow' }, h('strong', {}, `${nameOf.get(p.from)} paid ${nameOf.get(p.to)}`), h('small', {}, showDay(p.date))),
        h('div', { class: 'amount' }, h('strong', {}, formatMoney(p.cents)),
          editable && button('Undo', () => confirmUndo(event, p, nameOf), 'small')))))),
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
    editable && h('div', { class: 'row spread' }, button('Edit people', () => editPeople(event))),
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
      editable && h('div', { class: 'row' },
        event.expenses.length > 0 && button([icon('file'), 'PDF'], () => printReport(event), '', { 'aria-label': 'Download PDF', title: 'Download PDF' }),
        button([icon('share'), 'Share'], () => share(event)))),
    h('div', { class: 'layout' },
      h('div', { class: 'side' },
        h('header', { class: 'hero' },
          h('div', { class: 'title-row' }, h('h1', {}, event.name), editable && renameButton(event)),
          h('p', { class: 'total' }, formatMoney(total)),
          h('p', {}, `spent by ${plural(event.members.length, 'person', 'people')}`),
          stack(event.members),
          paid + left > 0 && h('div', { class: 'progress' }, h('div', { class: 'track' }, bar),
            h('p', {}, left ? `${formatMoney(left)} still to be paid` : 'Everything is paid')),
          editable && add()),
        !editable && h('p', { class: 'note' }, icon('lock'), h('span', {}, 'Read-only copy. Ask the organizer for a new link to see later changes.')),
        h('p', { class: 'muted updated' }, `Updated ${showTime(event.updatedAt)}`),
        editable && needsBackup(event) && h('p', { class: 'muted updated' }, 'Changed since your last backup. ', button('Back up now', backup, 'link'))),
      h('div', { class: 'content' }, h('div', { class: 'tabs', role: 'group', 'aria-label': 'Sections' }, tabs), panel,
        editable && h('div', { class: 'delete-row' }, button('Delete event', () => confirmDelete(event), 'danger-text')),
        !editable && h('p', { class: 'center' }, h('a', { href: '#/' }, 'Split your own expenses')))),
    editable && event.expenses.length > 0 && h('div', { class: 'fab' }, add()),
  ];
}

// ---------- Desktop layout (wide windows only; phones and tablets use the pages above) ----------

const wide = matchMedia('(min-width: 1100px)');
const brand = () => h('span', { class: 'brand' }, h('img', { src: 'icon.svg', alt: '', width: 32, height: 32 }), h('span', { lang: 'si' }, 'බෙදමු'));
function restoreButton(cls = '') {
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restore(file) });
  return [button('Restore backup', () => file.click(), cls), file];
}

function deskLanding() {
  const person = (name, i) => h('span', { class: 'who' }, avatar(name, i), h('span', {}, name));
  const example = h('div', { class: 'demo', role: 'img', 'aria-label': 'Example: Ella trip, Rs 63,400 spent by 4 people. Kasuni sends Nimal Rs 14,350 and Priya sends Nimal Rs 8,950.' },
    h('strong', {}, 'Ella trip'), h('p', { class: 'total' }, 'Rs 63,400.00'), h('p', {}, 'spent by 4 people'),
    h('div', { class: 'card flush' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', {}, 'Sends to'), h('th', { class: 'num' }, 'Amount'))),
      h('tbody', {}, [['කසුනි', 3, 'Rs 14,350.00'], ['Priya', 2, 'Rs 8,950.00']].map(([name, i, amount]) =>
        h('tr', {}, h('td', {}, person(name, i)), h('td', {}, person('Nimal', 0)), h('td', { class: 'num strong' }, amount)))))));
  const step = (n, title, detail) => h('li', {}, h('span', { class: 'step', 'aria-hidden': 'true' }, n), h('h2', {}, title), h('p', { class: 'muted' }, detail));
  const how = h('section', { class: 'steps' }, h('ol', { 'aria-label': 'How it works' },
    step('1', 'Add your people', 'Type their names. Nobody needs to sign up or install anything.'),
    step('2', 'Add what was paid', 'Split it equally or by exact amounts. Every cent is counted.'),
    step('3', 'Share one link', 'Friends open it and see what they owe. They can\'t change your event.')));
  const privacy = h('section', { class: 'privacy-band' }, h('h2', {}, 'Your expenses stay on your device'),
    h('p', { class: 'muted' }, 'Events are saved in this browser, not on a server. A share link holds a copy of that one event, so only send it to people you trust. Download a backup to keep your events safe.'));
  // Buttons, not #links: the address after # is used to open events.
  const jump = (label, target) => button(label, () => target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 'plain');
  return [h('div', { class: 'landing' },
    h('header', { class: 'topnav' }, brand(), h('div', { class: 'row' }, jump('How it works', how), jump('Privacy', privacy), restoreButton())),
    h('section', { class: 'intro' },
      h('div', {}, h('h1', {}, 'Share the costs, settle in rupees'),
        h('p', { class: 'lead' }, 'Add what everyone paid on a trip, a party or at home. See exactly who sends money to whom.'),
        button([icon('plus'), 'New event'], newEvent, 'accent big'),
        h('p', { class: 'muted' }, 'Free, with no account and no limits.')),
      example),
    how, privacy)];
}

// The event itself: the same for the organizer's dashboard and the read-only page.
function deskEvent(event, editable) {
  const { total, people } = summarize(event);
  const nameOf = new Map(event.members.map(m => [m.id, m.name]));
  const indexOf = new Map(event.members.map((m, i) => [m.id, i]));
  const who = id => h('span', { class: 'who' }, avatar(nameOf.get(id), indexOf.get(id)), h('span', {}, nameOf.get(id)));
  const transfers = whoPaysWhom(people);
  const paid = event.payments.reduce((sum, p) => sum + p.cents, 0);
  const left = transfers.reduce((sum, t) => sum + t.cents, 0);
  const bar = h('span', {});
  bar.style.width = `${paid + left ? (paid / (paid + left)) * 100 : 0}%`;
  const card = (title, extra, content) => h('section', { class: 'card flush' }, h('div', { class: 'card-head' }, h('h2', {}, title), extra), content);
  const head = labels => h('thead', {}, h('tr', {}, labels.map(l => h('th', { class: l === 'Amount' ? 'num' : '' }, l || h('span', { class: 'sr' }, 'Action')))));
  const nothing = (text, action) => h('div', { class: 'nothing' }, h('p', { class: 'muted' }, text), action);

  const settle = card('Who pays whom', editable && transfers.length > 0 && copyButton(event, 'small'), transfers.length
    ? h('table', {}, head(['Person', 'Sends to', 'Amount', ...(editable ? [''] : [])]), h('tbody', {}, transfers.map(t => h('tr', {},
      h('td', {}, who(t.from)), h('td', {}, who(t.to)), h('td', { class: 'num strong' }, formatMoney(t.cents)),
      editable && h('td', { class: 'num' }, button('Mark paid', () => markPaid(event, t, nameOf), 'small', { 'aria-label': `Mark paid: ${nameOf.get(t.from)} to ${nameOf.get(t.to)}` }))))))
    : nothing(event.expenses.length ? 'All settled. Nobody owes anything.' : 'Payments appear here once there are expenses.'));

  const balances = card('Balances', editable && button('Edit people', () => editPeople(event), 'small'),
    h('table', { class: 'no-head' }, h('tbody', {}, people.map(p => h('tr', {}, h('td', {}, who(p.id)),
      h('td', { class: 'num' }, h('small', {}, `Paid ${formatMoney(p.paid)}`), h('small', {}, `Share ${formatMoney(p.share)}`)),
      h('td', { class: 'num' }, h('strong', {}, p.balance ? formatMoney(Math.abs(p.balance)) : 'Settled'),
        p.balance !== 0 && h('small', { class: p.balance > 0 ? 'good' : 'bad' }, p.balance > 0 ? 'gets back' : 'owes')))))));

  const expenses = card('Expenses', event.expenses.length > 0 && h('span', { class: 'muted' }, plural(event.expenses.length, 'expense', 'expenses')),
    event.expenses.length
      ? h('table', {}, head(['For', 'Paid by', 'Date', 'Amount']), h('tbody', {}, [...event.expenses].sort((a, b) => b.date.localeCompare(a.date)).map(e => {
        const sharers = e.shares.length === event.members.length ? 'everyone' : e.shares.map(s => nameOf.get(s.id)).join(', ');
        const title = h('strong', {}, e.desc);
        // The whole row can be clicked; the button inside is what the keyboard reaches.
        return h('tr', editable ? { class: 'open', onclick: () => editExpense(event, e) } : {},
          h('td', {}, h('div', { class: 'what' }, h('span', { class: 'pic', 'aria-hidden': 'true' }, picture(e.desc)),
            h('span', { class: 'grow' }, editable ? button(title, () => {}, 'plain', { title: 'Edit expense' }) : title, h('small', {}, `Shared by ${sharers}`)))),
          h('td', {}, nameOf.get(e.payer)), h('td', { class: 'when' }, showDay(e.date)), h('td', { class: 'num strong' }, formatMoney(e.cents)));
      })))
      : nothing(editable ? 'Food, fuel, tickets: add whatever someone paid for.' : 'No expenses have been added.',
        editable && button([icon('plus'), 'Add the first expense'], () => editExpense(event), 'primary')));

  const payments = event.payments.length > 0 && card('Payments made', null,
    h('table', { class: 'no-head' }, h('tbody', {}, event.payments.map(p => h('tr', {},
      h('td', {}, who(p.from)), h('td', { class: 'muted' }, `paid ${nameOf.get(p.to)}, ${showDay(p.date)}`), h('td', { class: 'num strong' }, formatMoney(p.cents)),
      editable && h('td', { class: 'num' }, button('Undo', () => confirmUndo(event, p, nameOf), 'small')))))));

  return [
    h('header', { class: 'desk-head' },
      h('div', { class: 'grow' }, h('div', { class: 'title-row' }, h('h1', {}, event.name), editable && renameButton(event)), h('p', { class: 'muted' }, `${editable ? 'Updated' : 'Read-only copy, updated'} ${showTime(event.updatedAt)}`)),
      editable && h('div', { class: 'row' },
        event.expenses.length > 0 && button([icon('file'), 'Download PDF'], () => printReport(event)),
        button([icon('share'), 'Share'], () => share(event)),
        button([icon('plus'), 'Add expense'], () => editExpense(event), 'accent'))),
    h('div', { class: 'card stats' },
      h('div', {}, h('p', { class: 'muted' }, 'Total spent'), h('p', { class: 'total' }, formatMoney(total))),
      h('div', {}, h('p', { class: 'muted' }, 'Still to be paid'), h('p', { class: 'total' }, formatMoney(left)), h('div', { class: 'track' }, bar)),
      h('div', {}, h('p', { class: 'muted' }, plural(event.members.length, 'person', 'people')), stack(event.members))),
    !editable && transfers.length > 0 && checkNote(),
    h('div', { class: 'cols' }, h('div', { class: 'col-money' }, settle, balances), h('div', { class: 'col-list' }, expenses, payments)),
    editable && h('div', { class: 'delete-row' }, button('Delete event', () => confirmDelete(event), 'danger-text')),
  ].filter(Boolean);
}

function deskDashboard(event, events) {
  const unsaved = events.filter(needsBackup).length;
  return [h('div', { class: 'desk' },
    h('aside', { class: 'rail' },
      h('a', { href: '#/', class: 'home', 'aria-label': 'බෙදමු, latest event' }, brand()),
      button([icon('plus'), 'New event'], newEvent, 'accent'),
      h('nav', { 'aria-label': 'Your events' }, events.map(e => {
        const { total, people } = summarize(e);
        const left = whoPaysWhom(people).length;
        return h('a', { href: '#/e/' + e.id, ...(e.id === event.id ? { 'aria-current': 'page' } : {}) },
          h('strong', {}, e.name), h('small', {}, h('span', {}, formatMoney(total)), h('span', {}, !e.expenses.length ? 'New' : left ? `${left} left` : 'Settled')));
      })),
      h('section', { class: `rail-backup${unsaved ? ' due' : ''}` },
        h('strong', {}, unsaved ? 'Time for a backup' : 'Saved in this browser'),
        h('p', { class: 'muted' }, unsaved ? `${plural(unsaved, 'event has', 'events have')} changed since your last one.` : 'Clearing browser data deletes your events, so keep a backup.'),
        button('Download backup', backup, `small ${unsaved ? 'primary' : ''}`), restoreButton('small'))),
    h('div', { class: 'desk-main' }, deskEvent(event, true)))];
}

const deskShared = event => [h('div', { class: 'desk-shared' },
  h('header', { class: 'topnav' }, brand(), h('a', { href: '#/' }, 'Split your own expenses')), deskEvent(event, false))];

// Builds a plain page for paper. The browser's print screen turns it into a PDF,
// which keeps Sinhala and Tamil text correct without shipping a font.
function printReport(event) {
  if (typeof window.print !== 'function') return toast('This browser cannot make a PDF. Open the app in Chrome or Safari.');
  const { total, people } = summarize(event);
  const nameOf = new Map(event.members.map(m => [m.id, m.name]));
  const transfers = whoPaysWhom(people);
  const byDate = (a, b) => a.date.localeCompare(b.date);
  // Columns whose heading starts with # hold amounts.
  const table = (heads, rows) => h('table', {},
    h('thead', {}, h('tr', {}, heads.map(x => h('th', { class: x[0] === '#' ? 'num' : '' }, x.replace('#', ''))))),
    h('tbody', {}, rows.map(row => h('tr', {}, row.map((cell, i) => h('td', { class: heads[i][0] === '#' ? 'num' : heads[i] === 'Date' ? 'date' : '' }, cell))))));
  const part = (title, content) => h('section', {}, h('h2', {}, title), content);
  document.querySelector('.report')?.remove();
  document.body.append(h('article', { class: 'report' },
    h('h1', {}, event.name),
    h('p', {}, `Total spent: ${formatMoney(total)} by ${plural(event.members.length, 'person', 'people')}. Updated ${showTime(event.updatedAt)}.`),
    part('Who pays whom', transfers.length
      ? table(['Person', 'Sends to', '#Amount'], transfers.map(t => [nameOf.get(t.from), nameOf.get(t.to), formatMoney(t.cents)]))
      : h('p', {}, 'All settled. Nobody owes anything.')),
    part('Balances', table(['Person', '#Paid', '#Share', '#Balance'], people.map(p => [nameOf.get(p.id), formatMoney(p.paid), formatMoney(p.share),
      p.balance ? `${p.balance > 0 ? 'Gets back' : 'Owes'} ${formatMoney(Math.abs(p.balance))}` : 'Settled']))),
    part('Expenses', table(['Date', 'For', 'Paid by', 'Shared by', '#Amount'], [...event.expenses].sort(byDate).map(e => [showDay(e.date), e.desc, nameOf.get(e.payer),
      e.mode === 'exact' ? e.shares.map(s => `${nameOf.get(s.id)} (${formatMoney(s.cents)})`).join(', ')
        : e.shares.length === event.members.length ? 'Everyone' : e.shares.map(s => nameOf.get(s.id)).join(', '),
      formatMoney(e.cents)]))),
    event.payments.length > 0 && part('Payments made', table(['Date', 'From', 'To', '#Amount'],
      [...event.payments].sort(byDate).map(p => [showDay(p.date), nameOf.get(p.from), nameOf.get(p.to), formatMoney(p.cents)]))),
    h('footer', {}, 'Made with ', h('span', { lang: 'si' }, 'බෙදමු'))));
  toast('Choose "Save as PDF" on the next screen');
  setTimeout(() => window.print(), 300);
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
    side: true, title: old ? 'Edit expense' : 'Add expense', submit: 'Save expense',
    body: [
      h('label', { class: 'big-amount' }, h('span', { class: 'sr' }, 'Amount in rupees'), h('span', { 'aria-hidden': 'true' }, 'Rs'), amount),
      field('What was it for?', desc), privacyNote(), payer.el, field('Date', date), mode.el,
      h('fieldset', {}, h('legend', {}, 'Who shares it?'), rows.map(r => r.el)), status, remove],
    onSubmit: async () => {
      const cents = parseMoney(amount.value);
      const picked = rows.filter(r => r.check.checked);
      if (!desc.value.trim()) return 'Enter what it was for.';
      if (hasLongNumber(desc.value)) return NUMBER_BLOCKED;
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
      h('p', { class: 'muted' }, 'New people are not added to past expenses. People already in an expense or payment cannot be removed.'), privacyNote()],
    onSubmit: async () => {
      const members = rows.map(r => ({ id: r.id, name: r.input.value.trim() })).filter(m => m.name || isUsed(event, m.id));
      if (members.some(m => !m.name)) return 'Everyone needs a name.';
      if (members.some(m => hasLongNumber(m.name))) return NUMBER_BLOCKED;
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
  const desk = wide.matches;
  let title = 'බෙදමු', page, full = false;
  if (hash.startsWith('#v=')) {
    try {
      const event = await decodeShare(hash.slice(3));
      title = event.name;
      page = desk ? deskShared(event) : eventPage(event, false);
      full = desk;
    } catch (err) {
      console.warn(err);
      page = message('This link does not work', 'It may have been cut off when it was sent, or your browser may be too old. Ask the organizer to send it again.');
    }
  } else {
    try {
      const id = /^#\/e\/([\w-]+)$/.exec(hash)?.[1];
      const events = desk ? (await allEvents()).sort((a, b) => b.updatedAt - a.updatedAt) : [];
      // Wide windows have no separate list page, so open the latest event.
      const event = id ? await getEvent(id) : events[0];
      if (event && !id && mine === renderCount) history.replaceState(null, '', '#/e/' + event.id);
      if (event) title = event.name;
      full = desk && !!(event || !id);
      page = full ? (event ? deskDashboard(event, events) : deskLanding()) : !id ? await homePage() : event ? eventPage(event, true)
        : message('Event not found', 'It is not saved in this browser. It may have been deleted, or made on another device.');
    } catch (err) {
      console.error(err);
      page = message('Cannot open your saved events', 'Your browser is blocking storage. Try leaving private mode, then reload.');
    }
  }
  if (mine !== renderCount) return; // a newer render has started
  document.querySelector('.report')?.remove();
  document.title = title;
  app.className = full ? 'full' : '';
  app.replaceChildren(...page.filter(Boolean));
}

addEventListener('hashchange', () => {
  openTab = 'settle';
  document.querySelectorAll('dialog').forEach(d => d.remove());
  render();
  scrollTo(0, 0);
});
onOtherTabChange(render);
wide.addEventListener('change', render);
render();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(console.warn);
