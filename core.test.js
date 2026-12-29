// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLongNumber, parseMoney, formatMoney, splitEqual, summarize, whoPaysWhom, messageText, cleanEvent, encodeShare, decodeShare } from './core.js';

const sample = () => ({
  id: 'ev1', name: 'Ella trip 🚂', updatedAt: 1700000000000,
  members: [{ id: 'a', name: 'Nimal' }, { id: 'b', name: 'කසුන්' }, { id: 'c', name: 'Priya' }],
  expenses: [
    { id: 'x1', desc: 'Hotel', cents: 10000, payer: 'a', date: '2026-12-01', mode: 'equal', shares: splitEqual(10000, ['a', 'b', 'c']) },
    { id: 'x2', desc: 'Van', cents: 5000, payer: 'b', date: '2026-12-02', mode: 'exact', shares: [{ id: 'a', cents: 1500 }, { id: 'c', cents: 3500 }] },
  ],
  payments: [{ id: 'p1', from: 'c', to: 'a', cents: 1000, date: '2026-12-03' }],
});

test('money parsing and formatting', () => {
  assert.equal(parseMoney('1,500.5'), 150050);
  assert.equal(parseMoney('Rs. 1500'), 150000);
  assert.equal(parseMoney('0.29'), 29);
  for (const bad of ['', 'abc', '-5', '1.234', '1e5']) assert.equal(parseMoney(bad), null);
  assert.equal(formatMoney(123456789), 'Rs 1,234,567.89');
  assert.equal(formatMoney(-5), '-Rs 0.05');
});

test('card and account numbers are spotted, normal text is not', () => {
  for (const bad of ['4111 1111 1111 1111', 'pay 4111-1111-1111-1111 pls', 'acc 1234567890', '077 123 4567']) assert.ok(hasLongNumber(bad), bad);
  for (const ok of ['Room 204', 'Van 2026-12-28', 'Dec 2026-12-01 - 2026-12-05', 'Bill 123456', 'නිමල්']) assert.ok(!hasLongNumber(ok), ok);
});

test('equal split never loses a cent', () => {
  assert.deepEqual(splitEqual(10000, ['a', 'b', 'c']).map(s => s.cents), [3334, 3333, 3333]);
});

test('balances sum to zero and transfers clear them', () => {
  for (let run = 0; run < 300; run++) {
    const ids = Array.from({ length: 2 + (run % 9) }, (_, i) => 'm' + i);
    const pick = () => ids[Math.floor(Math.random() * ids.length)];
    const event = {
      members: ids.map(id => ({ id, name: id })), payments: [],
      expenses: Array.from({ length: 12 }, () => {
        const cents = 1 + Math.floor(Math.random() * 1e6);
        const who = ids.filter(() => Math.random() > 0.4);
        return { cents, payer: pick(), shares: splitEqual(cents, who.length ? who : ids) };
      }),
    };
    const { people } = summarize(event);
    assert.equal(people.reduce((s, p) => s + p.balance, 0), 0);
    const transfers = whoPaysWhom(people);
    assert.ok(transfers.length <= ids.length - 1);
    event.payments = transfers;
    assert.ok(summarize(event).people.every(p => p.balance === 0));
  }
});

test('chat message lists every payment', () => {
  assert.equal(messageText(sample()), [
    'Ella trip 🚂', 'Total spent: Rs 150.00', '',
    'Priya → Nimal: Rs 41.66', 'Priya → කසුන්: Rs 16.67'].join('\n'));
  assert.match(messageText({ ...sample(), expenses: [], payments: [] }), /All settled/);
});

test('share link round trip keeps every number and name', async () => {
  const event = cleanEvent(sample());
  const back = await decodeShare(await encodeShare(event));
  assert.equal(back.name, event.name);
  assert.deepEqual(back.members.map(m => m.name), event.members.map(m => m.name));
  const nums = e => summarize(e).people.map(({ paid, share, balance }) => [paid, share, balance]);
  assert.deepEqual(nums(back), nums(event));
});

test('damaged links and bad backups are rejected', async () => {
  const code = await encodeShare(sample());
  await assert.rejects(decodeShare(code.slice(0, -12)));
  await assert.rejects(decodeShare('9abc'));
  const wrongSum = sample(); wrongSum.expenses[0].cents += 1;
  assert.throws(() => cleanEvent(wrongSum));
  const stranger = sample(); stranger.expenses[0].payer = 'zzz';
  assert.throws(() => cleanEvent(stranger));
});
