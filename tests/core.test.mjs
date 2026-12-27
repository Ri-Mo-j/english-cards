// 実行:node --test tests/core.test.mjs
// index.html の <script id="core"> をそのまま取り出してテストする
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const Core = new Function(/<script id="core">([\s\S]*?)<\/script>/.exec(html)[1] + '\nreturn Core;')();
const DAY = '2026-01-10';
const one = text => { const r = Core.parse(text); assert.equal(r.items.length, 1, text); return r.items[0]; };
const want = { en: 'make sense', ja: 'なるほど、筋が通る', note: '相づちの定番' };

test('貼り付け:指定された形と表記ゆれ', () => {
  for (const t of [
    '**make sense**:「なるほど、筋が通る」。相づちの定番',
    '> **make sense**:「なるほど、筋が通る」。相づちの定番',
    '>> **make sense** : 「なるほど、筋が通る」 相づちの定番',
    '>**make sense**:「なるほど、筋が通る」。相づちの定番',
    'make sense:「なるほど、筋が通る」。相づちの定番',
    '> make sense: 「なるほど、筋が通る」。相づちの定番',
    '- **make sense**:「なるほど、筋が通る」。相づちの定番',
    '* **make sense**:「なるほど、筋が通る」。相づちの定番',
    '1. **make sense**:「なるほど、筋が通る」。相づちの定番',
    '**make sense:**「なるほど、筋が通る」。相づちの定番',
    '**make sense**「なるほど、筋が通る」。相づちの定番',
    '__make sense__:「なるほど、筋が通る」。相づちの定番',
    '**make sense**:「なるほど」「筋が通る」。相づちの定番',
    '**make sense**:**「なるほど、筋が通る」**。相づちの定番',
  ]) {
    assert.deepEqual(one(t), want, t);
    // 記号を全角(\uFF1A=コロン、\uFF1E=大なり)に替えても同じ結果になる
    assert.deepEqual(one(t.replaceAll(':', '\uFF1A')), want, t);
    assert.deepEqual(one(t.replaceAll('>', '\uFF1E')), want, t);
  }
});

test('貼り付け:解説なし、入れ子の「」、解説の中の「」とコロン', () => {
  assert.deepEqual(one('**specific**:「具体的な」'), { en: 'specific', ja: '具体的な', note: '' });
  assert.equal(one('**so**:「「だから」の意味」。例').ja, '「だから」の意味');
  assert.deepEqual(one('go with:「合う」。例: 「これにする」と言うとき'), { en: 'go with', ja: '合う', note: '例: 「これにする」と言うとき' });
  assert.deepEqual(one("**I'm in**(アイム・イン):「参加する」。口語"), { en: "I'm in", ja: '参加する', note: '(アイム・イン) 口語' });
});

test('貼り付け:複数行。読めない行は捨てずに知らせる', () => {
  const r = Core.parse('今日の表現です\r\n\r\n> **go with**:「合う」\r\n---\r\n>\r\nspecific:「具体的な」\n**ポイント**:「大事」');
  assert.deepEqual(r.items.map(i => i.en), ['go with', 'specific']);
  assert.deepEqual(r.unread, ['今日の表現です', '**ポイント**:「大事」']);
});

test('貼り付け:「」がない太字の行は、意味を空にして確認へ回す', () => {
  assert.deepEqual(one('**make sense**:なるほど'), { en: 'make sense', ja: '', note: 'なるほど' });
  assert.deepEqual(Core.parse('').items, []);
});

test('復習日:「わかった」は1、3、7、14、30日後。その後は30日のまま', () => {
  let c = Core.starterCards(DAY)[0], day = DAY;
  for (const n of [1, 3, 7, 14, 30, 30]) {
    c = Core.grade(c, true, day);
    assert.equal(c.due, Core.addDays(day, n));
    day = c.due;
  }
});

test('復習日:「まだ」は翌日になり、間隔は1日からやり直す', () => {
  let c = { ...Core.starterCards(DAY)[0], stage: 4 };
  c = Core.grade(c, false, DAY);
  assert.deepEqual([c.due, c.stage], ['2026-01-11', 0]);
  assert.equal(Core.grade(c, true, c.due).due, '2026-01-12');
});

test('復習日:月末、年末、うるう年、遅れて復習した日が基準', () => {
  assert.equal(Core.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(Core.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(Core.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(Core.addDays('2026-03-07', 3), '2026-03-10'); // 米国の夏時間をまたぐ
  const late = { ...Core.starterCards('2026-01-01')[0], stage: 1 };
  assert.equal(Core.grade(late, true, DAY).due, '2026-01-13');
  assert.equal(Core.today(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
  assert.equal(Core.today(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('出題:期限が来たものだけ、古い順に最大10枚。向きは答えるたびに入れ替わる', () => {
  const cards = Array.from({ length: 14 }, (_, i) => ({ id: String(i), en: 'w' + i, ja: 'x', note: '', stage: 0, reps: 0, due: Core.addDays(DAY, i - 12) }));
  assert.equal(Core.dueCards(cards, DAY).length, 13);
  const s = Core.session(cards.slice().reverse(), DAY);
  assert.deepEqual(s.map(c => c.id), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
  assert.deepEqual([0, 1, 2].map(reps => Core.direction('mix', { reps })), ['en', 'ja', 'en']);
  assert.equal(Core.direction('ja', { reps: 0 }), 'ja');
});

test('重複:登録済み、同じ貼り付けの中、表記ゆれを除く', () => {
  const cards = Core.starterCards(DAY);
  const items = ['Make  Sense', 'MAKE SENSE.', 'look up', 'Look up', "don't", 'don’t', 'go'].map(en => ({ en, ja: '意味', note: '', use: true }));
  assert.deepEqual(Core.review(items, cards), ['registered', 'registered', 'ok', 'repeated', 'ok', 'repeated', 'ok']);
  const next = Core.addItems(cards, items, DAY);
  assert.deepEqual(next.slice(3).map(c => c.en), ['look up', "don't", 'go']);
  assert.equal(Core.addItems(next, items, DAY).length, next.length);
  assert.equal(new Set(next.map(c => c.id)).size, next.length);
});

test('重複:編集では自分自身を除いて判定する', () => {
  const cards = Core.starterCards(DAY);
  assert.equal(Core.isTaken(cards, 'Make sense', cards[0].id), false);
  assert.equal(Core.isTaken(cards, 'go with', cards[0].id), true);
});

test('バックアップ:書き出して読み込むと、復習の記録も含めて元に戻る', () => {
  const cards = Core.starterCards(DAY).map((c, i) => ({ ...c, stage: i, reps: i * 2, due: Core.addDays(DAY, i) }));
  const r = Core.fromBackup('\uFEFF' + Core.toBackup(cards), '2030-01-01');
  assert.deepEqual(r, { cards, skipped: 0 });
});

test('バックアップ:違うファイルは断り、壊れたカードだけ除く', () => {
  for (const t of ['', '{', 'null', '[]', '{"cards":[]}', '{"app":"eigo-cards","version":1,"cards":[]}', '{"app":"eigo-cards","version":2,"cards":[]}'])
    assert.throws(() => Core.fromBackup(t, DAY), Error, t);
  const cards = [null, { en: 'a' }, { en: 'go', ja: '行く', stage: 99, due: '2026-02-31' }, { en: 'GO', ja: '行く' }];
  const r = Core.fromBackup(JSON.stringify({ app: 'eigo-cards', version: 1, cards }), DAY);
  assert.equal(r.skipped, 3);
  assert.deepEqual([r.cards[0].stage, r.cards[0].due], [5, DAY]);
});

test('バックアップ:足すときは今のカードと記録を変えない', () => {
  const now = Core.starterCards(DAY).map(c => ({ ...c, stage: 3 }));
  const file = [{ ...now[0], stage: 0 }, { ...now[1], en: 'new one' }];
  const r = Core.mergeCards(now, file);
  assert.deepEqual(r.slice(0, 3), now);
  assert.equal(r.length, 4);
  assert.equal(new Set(r.map(c => c.id)).size, 4);
});

test('初期カードは3枚', () => {
  assert.deepEqual(Core.starterCards(DAY).map(c => c.en), ['make sense', 'go with', 'specific']);
});
