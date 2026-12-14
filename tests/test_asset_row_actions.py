from copy import deepcopy
from typing import Any
import unittest

from ledger.asset_preferences import scoped_bootstrap, update
from ledger.service import initial


class AssetRowTests(unittest.TestCase):
    def setUp(self):
        self.state: dict[str, Any] = initial()
        self.state['books'] = [dict(id=1), dict(id=2)]
        self.state['accounts'] = [dict(id=i, currency='CNY', balance=0, visible=i not in (3, 4),
                                       assetBook=2 if i == 5 else 1) for i in range(1, 8)]
        self.state['settings'].update(assetBooks={
            '1': dict(accountOrder=[1, 3, 2, 4, 6], archivedAccounts=[6], folders={'样例': [7]}),
            '2': dict(accountOrder=[5]),
        })

    def organize(self, operation, **kwargs):
        return update(self.state, dict(book=1, changes=dict(organize=dict(operation=operation, **kwargs))))

    def order(self, ids, view='visible', group='资金账户'):
        self.organize('rowOrder', view=view, group=group, ids=ids)

    def test_orders_are_separate_by_book_list_and_group(self):
        original = deepcopy(self.state)
        self.order([2, 1])
        self.order([4, 3], view='hidden')
        self.order([7], group='样例')
        self.order([1, 2])
        original['settings']['assetBooks']['1']['rowOrder'] = {
            'visible': {'资金账户': [1, 2], '样例': [7]}, 'hidden': {'资金账户': [4, 3]}}
        self.assertEqual(self.state, original)
        other = scoped_bootstrap(self.state, 2)['settings']['assetBooks']
        self.assertEqual(other, {'2': {'accountOrder': [5]}})

    def test_invalid_order_does_not_mutate(self):
        original = deepcopy(self.state)
        for ids, view, group in [([1, 1], 'visible', '资金账户'), ([1, 5], 'visible', '资金账户'),
                                 ([1, 3], 'visible', '资金账户'), ([1, 6], 'visible', '资金账户'),
                                 ([True], 'visible', '资金账户'), ([], 'visible', '资金账户'),
                                 ([1, 7], 'visible', '资金账户'), ([1, 7], 'visible', '样例'),
                                 ([1], 'unknown', '资金账户'), ([1], 'visible', '未知分组')]:
            with self.subTest(ids=ids, view=view, group=group), self.assertRaises(ValueError):
                self.order(ids, view, group)
            self.assertEqual(self.state, original)

    def test_rows_in_an_unclassified_import_section_can_be_sorted(self):
        for a in self.state['accounts'][:2]:
            a['kind'] = '其他'
        self.order([2, 1], group='其他')
        self.assertEqual(self.state['settings']['assetBooks']['1']['rowOrder'], {'visible': {'其他': [2, 1]}})

    def test_hide_changes_only_visibility_and_checks_scope(self):
        original = deepcopy(self.state)
        for ident in (3, 5, 6):
            with self.assertRaises(ValueError):
                self.organize('hide', account=ident)
            self.assertEqual(self.state, original)
        self.organize('hide', account=1)
        original['accounts'][0]['visible'] = False
        self.assertEqual(self.state, original)
        self.organize('unhide', account=1)
        self.assertTrue(self.state['accounts'][0]['visible'])

    def test_visible_delete_reuses_existing_guards_and_cleans_order(self):
        self.order([2, 1])
        self.state['events'] = [dict(id=10, postings=[[1, 4]])]
        self.state['accountPresentationGroups'] = [[2, 7]]
        original = deepcopy(self.state)
        for ident, message in ((1, '已有流水'), (2, '合并账户组'), (3, '不在'), (5, '不属于'), (6, '不在')):
            with self.subTest(ident=ident), self.assertRaisesRegex(ValueError, message):
                self.organize('deleteVisible', account=ident)
            self.assertEqual(self.state, original)
        self.state['accountPresentationGroups'] = []
        self.organize('deleteVisible', account=2)
        expected = self.state['settings']['assetBooks']['1']
        self.assertEqual(expected['rowOrder'], {'visible': {'资金账户': [1]}})
        self.assertEqual(expected['accountOrder'], [1, 3, 4, 6])
        self.assertEqual(self.state['events'], original['events'])

    def test_archive_delete_uses_real_account_guard_and_requires_archive_membership(self):
        for ident, reason in [(1, '不在已归档'), (5, '不属于')]:
            original = deepcopy(self.state)
            with self.subTest(ident=ident), self.assertRaisesRegex(ValueError, reason):
                self.organize('deleteArchived', account=ident)
            self.assertEqual(self.state, original)
        for field, patch, reason in [
            ('events', [dict(id=12, postings=[[1, 0]], revisions=[dict(postings=[[6, -8]])])], '已有流水'),
            ('rules', [dict(params={'to': 6})], '计划或模板'),
            ('accountPresentationGroups', [[6, 1]], '合并账户组'),
        ]:
            old = self.state.get(field, None)
            self.state[field] = patch
            original = deepcopy(self.state)
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, reason):
                self.organize('deleteArchived', account=6)
            self.assertEqual(self.state, original)
            if old is None:
                self.state.pop(field)
            else:
                self.state[field] = old
        archived = self.state['accounts'][5]
        archived['source_id'] = 'fixture'
        original = deepcopy(self.state)
        with self.assertRaisesRegex(ValueError, '迁移历史'):
            self.organize('deleteArchived', account=6)
        self.assertEqual(self.state, original)
        archived.pop('source_id')
        self.organize('deleteArchived', account=6)
        self.assertNotIn(6, [a['id'] for a in self.state['accounts']])
        self.assertEqual(self.state['settings']['assetBooks']['1']['archivedAccounts'], [])


if __name__ == '__main__':
    unittest.main()
