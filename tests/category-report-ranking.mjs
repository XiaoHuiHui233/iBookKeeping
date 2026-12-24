// Category ranking via the same in-memory Reports mount used by personalization.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compileStyle, parse} from '@vue/compiler-sfc';

export async function assertAnnualCategoryRanking({chart, close, activate, ranks, control, ring, center, cls, part,
  descendants, settle, s, setFixture, chooseDeviceAppearance, deviceAppearance}) {
  const item = (path, amount, count, root = path) =>
    ({book:8, operation:'expense', metric:'expense', path, root, amount, count});
  const entries = [item('甲', 920, 2), item('甲/a', 1440, 3, '甲'), item('甲/b', 740, 4, '甲'),
    item('乙', 1110, 6), item('乙/a', 1000, 1, '乙'), item('丙', 1390, 2), item('丁', 1120, 1),
    item('戊', 830, 1), item('己', 560, 1), item('庚', 390, 1), item('辛', 290, 1), item('壬', 210, 1),
    item('红字', -37, 1), item('零', 0, 1)];
  const income = [{...item('补记', 700, 2), metric:'income', operation:'income'}];
  const response = ({currency, books, accounts, tags}, rows = [...entries, ...income]) => ({start:'2032-01-01', end:'2032-12-31',
    scope:{books, accounts, tags}, expense:rows.filter(r => r.metric === 'expense').reduce((n, r) => n+r.amount, 0),
    income:rows.filter(r => r.metric === 'income').reduce((n, r) => n+r.amount, 0), components:{}, days:[],
    matched:rows.length, currency, categoryTotals:rows});
  setFixture(response);
  const savedIcons = deviceAppearance.value.icons, savedCatalogs = s.catalogs;
  const category = (name, icon, parent = '') => ({name, icon:`legacy:${icon}`, parent, color:'#31517D'});
  s.catalogs = {8:{expense:{甲:category('甲', 'tag'), '甲/a':category('子甲', 'food', '甲'),
    '甲/b':category('子乙', 'tag', '甲'), 乙:category('乙', 'tag'), '乙/a':category('子丙', 'food', '乙')},
    income:{补记:category('补记', 'tag')}}};
  chooseDeviceAppearance('icons', '跟随饼图颜色');
  const report = chart();
  try {
    await settle();
    await activate(report.all().find(n => n.type === 'button' && n.text === '年'));
    const first = () => ranks(report)[0];
    const fill = row => parseFloat(descendants(row).find(cls('track')).children.find(n => n.type === 'i').props.style.width);
    const palette = ['#F26E6F','#F4974F','#F9C449','#3FB4DB','#6994F7','#6B72F6','#CF75F1','#F27FAB'];
    const color = row => row.props.style['--rank'];
    const rowWith = path => ranks(report).find(row => descendants(row).find(cls('rank-main'))
      .props['data-category-rank'] === JSON.stringify([8, 'expense', path]));
    const symbol = row => descendants(row).find(n => String(n.props.class).split(' ').includes('category-symbol'));
    const glyph = node => descendants(node).find(n => n.type === 'path').props.d;
    assert.equal(fill(first()), 31, 'first parent fills its global 31%, not the whole track');
    assert.match(part(first(), cls('ranklabel')), /31\.00%/);
    const footer = descendants(first()).find(cls('rank-under'));
    assert.deepEqual(footer.children.filter(n => n.type !== 'comment').map(n => n.props.class), ['track', 'rank-count']);
    assert.deepEqual(ranks(report).map(color), [...palette, palette[0], 'var(--muted)', 'var(--muted)']);
    assert.deepEqual(ring(report).props.style.background.match(/#[0-9a-f]{6}/gi), [...palette, palette[0]]);
    assert.equal(part(center(report), n => n.type === 'b'), '¥99.63');
    assert.equal(part(first(), cls('rank-count')), '9 笔');
    assert.equal(fill(rowWith('红字')), 0);
    assert.equal(fill(rowWith('零')), 0);
    assert.equal(symbol(rowWith('乙')).props.style.backgroundColor, palette[1]);
    assert.equal(part(symbol(rowWith('乙')), cls('child-badge')), '•••');
    const parentGlyph = glyph(symbol(rowWith('乙')));
    await activate(descendants(first()).find(cls('rank-expand')));
    assert.deepEqual(report.all().filter(cls('rank-detail-share')).map(n => part(n, cls('rank-detail-share'))),
      ['[3笔/46.45%]', '[2笔/29.68%]', '[4笔/23.87%]'], 'children and direct postings use the parent total');
    await activate(control(report));
    assert.equal(fill(first()), 14.4, 'first exact category fills its new share against the same total');
    assert.match(part(first(), cls('ranklabel')), /14\.40%/);
    assert.equal(part(center(report), n => n.type === 'b'), '¥99.63');
    assert.equal(part(rowWith('乙'), cls('rank-count')), '6 笔');
    assert.equal(color(rowWith('乙')), palette[3]);
    assert.equal(symbol(rowWith('乙')).props.style.backgroundColor, palette[3]);
    assert.equal(glyph(symbol(rowWith('乙'))), parentGlyph);
    assert.notEqual(glyph(symbol(first())), parentGlyph, 'exact row keeps its own glyph');
    assert.equal(symbol(rowWith('壬')).props.style.backgroundColor, palette[3], 'uncatalogued rank uses a standard glyph and its sector color');
    assert.ok(!report.all().some(cls('child-badge')), 'flat list never shows a parent indicator');
    chooseDeviceAppearance('icons', '跟随自定义配色');
    await settle();
    assert.equal(symbol(rowWith('乙')).props.style.backgroundColor, '#31517D');
    assert.equal(color(rowWith('乙')), palette[3]);
    await activate(center(report));
    assert.equal(fill(first()), 100);
    assert.equal(part(first(), cls('rank-count')), '2 笔');
    assert.equal(part(center(report), n => n.type === 'b'), '¥7.00');
    setFixture(params => response(params, [item('红字', -37, 1), item('零', 0, 1)]));
    await activate(report.all().find(n => n.type === 'button' && n.props['aria-label'] === '下期'));
    await activate(center(report));
    for (const row of ranks(report)) {
      assert.equal(fill(row), 0);
      assert.match(part(row, cls('ranklabel')), /0\.00%/);
    }
    assert.equal(ranks(report).length, 2);
  } finally {
    close();
    chooseDeviceAppearance('icons', savedIcons);
    s.catalogs = savedCatalogs;
  }
  const file = new URL('../ui/Reports.vue', import.meta.url);
  const {descriptor} = parse(readFileSync(file, 'utf8'));
  const style = descriptor.styles.find(s => s.scoped);
  const {code, errors} = compileStyle({source:style.content, filename:file.pathname, id:'data-v-rank-fixture', scoped:true});
  assert.equal(errors.length, 0);
  assert.match(code, /\.rank-main\[data-v-rank-fixture\][^{}]*\{[^}]*--symbol-size: 35px;[^}]*min-height: 64px/);
  assert.match(code, /\.rank-under\[data-v-rank-fixture\][^{}]*\{[^}]*display: flex/);
  assert.match(code, /\.track\[data-v-rank-fixture\][^{}]*\{[^}]*border-radius: 99px/);
  assert.match(code, /\.track i\[data-v-rank-fixture\][^{}]*\{[^}]*background: var\(--rank\)/);
  assert.match(code, /\.track\[data-v-rank-fixture\][^{}]*\{[^}]*flex: 0 1 195px;[^}]*light-dark\([^}]*height: 6px/);
  console.log('Annual category ranks: shared eight colors, hierarchy and direction, track shares, catalog icons, scoped compact layout.');
}
