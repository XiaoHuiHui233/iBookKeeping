import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as rules from '../ui/assetLoans.ts';
const sample = [
  { id: 1, kind: '借入', visible: true, currency: 'USD', balance: -100 },
  { id: 2, kind: '借出', visible: true, assetBook: 7, currency: 'CNY', balance: 250 },
  { id: 3, kind: '借入', visible: false, assetBook: 7, currency: 'CNY', balance: -70 },
  { id: 4, kind: '借入', visible: true, assetBook: 8 },
  { id: 5, kind: '借入', visible: true, placeholder: true },
  { id: 6, kind: '借入', visible: true, currency: 'JPY', balance: -300 },
  { id: 7, kind: '钱包', visible: true },
  { id: 8, kind: '借出', visible: true },
];
const ids = rows => rows.map(({ id }) => id);

test('both asset entries map to separate default segments of the same page', () => {
  assert.equal(typeof rules.loanRoute, 'function', 'asset loan routes must exist');
  for (const [kind, path] of [['借入', 'assets/loans/in'], ['借出', 'assets/loans/out']]) {
    assert.equal(rules.loanRoute(kind), path);
    assert.deepEqual(rules.readLoanRoute(path), { kind, panel: 'list' });
    assert.deepEqual(rules.readLoanRoute(path + '/account/42'), { kind, panel: 'detail', accountId: 42 });
    assert.deepEqual(rules.readLoanRoute(path + '/archive'), { kind, panel: 'archive' });
    assert.deepEqual(rules.readLoanRoute(path + '/scope'), { kind, panel: 'scope' });
    assert.deepEqual(rules.readLoanRoute(path + '/sort'), { kind, panel: 'sort' });
    assert.equal(rules.readLoanRoute(path + '/account/0'), undefined);
  }
  for (const path of ['assets', 'assets/loans/go', 'assets/loans/out/', 'assets/loans/in/other'])
    assert.equal(rules.readLoanRoute(path), undefined);
});

test('each segment shows the matching scoped native accounts, even if hidden on assets', () => {
  assert.equal(typeof rules.loanAccounts, 'function');
  const borrowed = rules.loanAccounts(sample, 7, '借入', new Set([6, 8]));
  assert.deepEqual(borrowed, [sample[0], sample[2]]);
  assert.deepEqual(rules.loanAccounts(sample, 7, '借出', new Set([6, 8])), [sample[1]]);
  assert.deepEqual(rules.loanAccounts(sample, 8, '借出', new Set([6, 8])), []);
});

test('archived rows never appear in the active segment or under a different book or kind', () => {
  assert.equal(typeof rules.loanAccounts, 'function');
  const archived = new Set([4, 5, 6, 8]);
  assert.deepEqual(ids(rules.loanAccounts(sample, 7, '借入', archived, true)), [6]);
  assert.deepEqual(ids(rules.loanAccounts(sample, 7, '借入', archived)), [1, 3]);
  assert.deepEqual(ids(rules.loanAccounts(sample, 7, '借出', archived, true)), [8]);
  assert.deepEqual(ids(rules.loanAccounts(sample, 8, '借入', archived, true)), [4, 6]);
});

test('display scope only removes loan rows from assets, not their management data', () => {
  assert.equal(typeof rules.loanAccountOnHome, 'function');
  assert.deepEqual(sample.filter(a => rules.loanAccountOnHome(a, true)), sample);
  assert.deepEqual(ids(sample.filter(a => rules.loanAccountOnHome(a, false))), [7]);
  assert.deepEqual(ids(rules.loanAccounts(sample, 7, '借入', new Set())), [1, 3, 6]);
});

test('sorting changes only the active kind slots in existing accountOrder', () => {
  assert.equal(typeof rules.reorderLoanAccounts, 'function');
  const full = [2, 6, 1, 7, 8, 3];
  const subset = [1, 3];
  assert.deepEqual(rules.reorderLoanAccounts(full, subset, 0, 1), [2, 6, 3, 7, 8, 1]);
  assert.deepEqual(full, [2, 6, 1, 7, 8, 3]);
  assert.equal(rules.reorderLoanAccounts(full, subset, 0, -1), undefined);
  assert.equal(rules.reorderLoanAccounts(full, subset, 3, 1), undefined);
  assert.equal(rules.reorderLoanAccounts(full, subset, 1, 1), undefined);
});

test('the plus action passes the active kind to the native account form', () => {
  assert.equal(typeof rules.loanEditorSeed, 'function');
  assert.deepEqual(rules.loanEditorSeed('借入'), { kind: '借入', loan: true, fixedLoanKind: true });
  assert.deepEqual(rules.loanEditorSeed('借出'), { kind: '借出', loan: true, fixedLoanKind: true });
});

test('return restores position and entry only for the originating book and owner', () => {
  assert.equal(typeof rules.loanHomeReturn, 'function');
  const state = { loanHome: { owner: 19, book: 7, kind: '借入', scroll: 371 } };
  assert.deepEqual(rules.loanHomeReturn(state, 19, 7), { kind: '借入', scroll: 371 });
  for (const [owner, book] of [[20, 7], [19, 8], [19, 0]])
    assert.equal(rules.loanHomeReturn(state, owner, book), undefined);
  assert.equal(rules.loanHomeReturn(null, 19, 7), undefined);
  assert.equal(rules.loanHomeReturn({ loanHome: { ...state.loanHome, scroll: Infinity } }, 19, 7), undefined);
});
