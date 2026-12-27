// 実行:node tests/e2e.cjs(Playwright と Chromium が必要)
// スマホ幅の画面で、実際に押して確かめる。引数にフォルダを渡すと画面を画像で残す
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const shots = process.argv[2];

(async () => {
  const page_ = fs.readFileSync(path.join(__dirname, '../index.html'));
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page_); }).listen(0);
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  const open = async (options, at = '2026-01-10T09:00:00') => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], acceptDownloads: true, ...options });
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date(at) });
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    page.on('request', r => r.url().startsWith('http') && r.url() !== url && errors.push('外部通信: ' + r.url()));
    await page.goto(url);
    return page;
  };
  const stored = p => p.evaluate(() => JSON.parse(localStorage.getItem('eigo-cards:data')).cards);
  const tap = async (p, name) => { await p.getByRole('button', { name, exact: true }).tap(); await p.clock.runFor(400); };
  const tab = (p, name) => p.locator('nav').getByText(name, { exact: true }).tap();
  const check = async (p, name) => {
    const r = await p.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll('button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 47.5).map(b => b.textContent),
    }));
    assert.ok(r.over <= 0, `${name}: 横にはみ出し ${r.over}px`);
    assert.deepEqual(r.small, [], `${name}: 小さいボタン`);
    if (shots) await p.screenshot({ path: path.join(shots, name + '.png'), fullPage: true });
  };
  const due = p => p.locator('#due').textContent();
  const step = async (name, fn) => { await fn(); assert.deepEqual(errors, []); console.log('OK ' + name); };

  const p = await open();
  await step('初期カード3枚がホームに出る', async () => {
    assert.equal(await due(p), '3');
    await check(p, 'home');
  });
  await step('出題:両方の向き、わかった、まだ、二度押し防止', async () => {
    await p.getByLabel('意味→英語').tap();
    await tap(p, '始める');
    assert.equal(await p.locator('.front').getAttribute('lang'), 'ja');
    assert.equal(await p.locator('.answer').count(), 0);
    await p.getByRole('button', { name: '答えを見る' }).tap();
    await p.getByRole('button', { name: 'わかった' }).tap(); // 直後なので無視される
    assert.equal(await p.locator('.answer').textContent(), 'make sense');
    await p.clock.runFor(400);
    await check(p, 'quiz');
    await tap(p, 'わかった');
    await tap(p, '答えを見る');
    await tap(p, 'まだ');
    await tap(p, 'やめる');
    assert.equal(await due(p), '1');
    await p.getByLabel('英語→意味').tap();
    await tap(p, '始める');
    assert.equal(await p.locator('.front').textContent(), 'specific');
    await tap(p, '答えを見る');
    await tap(p, 'わかった');
    await check(p, 'done');
    await tap(p, 'ホームへ');
    assert.equal(await due(p), '0');
    assert.deepEqual((await stored(p)).map(c => [c.stage, c.due]), [[1, '2026-01-11'], [0, '2026-01-11'], [1, '2026-01-11']]);
  });
  await step('翌日に開くと復習カードが出る', async () => {
    await p.clock.setFixedTime(new Date('2026-01-11T00:01:00'));
    await p.reload();
    assert.equal(await due(p), '3');
    await p.clock.setFixedTime(new Date('2026-01-10T09:00:00'));
    await p.reload();
  });
  await step('貼り付け:確認画面で直して保存。重複は入らない。HTMLは動かない', async () => {
    await tab(p, '追加');
    await p.locator('#paste').fill([
      '> **look up**:「調べる」。辞書で', 'figure out\uFF1A「わかる」', '**Make Sense**:「なるほど」', '**go over**: 見直す',
      '**Look up**:「見上げる」', 'ただの文', '**<img src=x onerror=alert(1)>**:「<b>太字</b>」',
    ].join('\n'));
    await check(p, 'add');
    await tap(p, '読み取る');
    assert.equal((await stored(p)).length, 3); // まだ保存されていない
    const panel = p.locator('.panel[data-item]');
    assert.equal(await panel.count(), 6);
    assert.match(await panel.nth(2).textContent(), /登録済み/);
    assert.match(await panel.nth(4).textContent(), /上のカードと同じ英語/);
    assert.match(await p.locator('.unread').textContent(), /ただの文/);
    await check(p, 'confirm');
    await tap(p, '4枚を保存する'); // 意味が空なので止まる
    assert.equal((await stored(p)).length, 3);
    await panel.nth(3).getByLabel('意味').fill('見直す、復習する');
    await panel.nth(1).getByLabel('英語').fill('figure it out');
    await tap(p, '4枚を保存する');
    const all = await stored(p);
    assert.deepEqual(all.slice(3).map(c => c.en), ['look up', 'figure it out', 'go over', '<img src=x onerror=alert(1)>']);
    await p.reload();
    assert.equal(await due(p), '4');
  });
  let dialogs = [];
  p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await step('一覧、編集(重複は断る)、削除、端末の「戻る」', async () => {
    await tab(p, '一覧');
    await check(p, 'list');
    await p.locator('.rows button').first().tap();
    await tap(p, 'このカードを削除');
    assert.equal(dialogs.length, 1);
    assert.equal((await stored(p)).length, 6);
    await p.locator('.rows button').first().tap();
    await p.getByLabel('英語').fill('GO WITH');
    await tap(p, '保存する');
    assert.equal((await stored(p))[5].en, 'go over');
    await p.getByLabel('英語').fill('go through');
    await check(p, 'edit');
    await tap(p, '保存する');
    assert.equal((await stored(p))[5].en, 'go through');
    await p.locator('.rows button').first().tap();
    await p.goBack();
    assert.match(await p.locator('h1').textContent(), /一覧/);
    await p.goBack();
    assert.equal(await p.locator('#due').count(), 1);
  });
  await step('バックアップ:書き出し、違うファイル、別の端末での復元', async () => {
    // 共有画面は自動操作できないので、ここではダウンロードの経路を試す
    await p.evaluate(() => { navigator.canShare = () => false; });
    await tab(p, 'バックアップ');
    await check(p, 'backup');
    const [dl] = await Promise.all([p.waitForEvent('download'), tap(p, '書き出す')]);
    assert.equal(dl.suggestedFilename(), 'eigo-cards-2026-01-10.json');
    const file = await dl.path(), before = await stored(p);
    const q = await open();
    const said = [];
    q.on('dialog', d => { said.push(d.message()); d.accept(); });
    await tab(q, 'バックアップ');
    await q.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
    await q.waitForFunction(() => true);
    assert.equal((await stored(q)).length, 3);
    await q.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: fs.readFileSync(file) });
    await q.getByRole('button', { name: '入れ替える' }).waitFor();
    assert.equal(said.length, 1);
    await check(q, 'restore');
    await tap(q, '入れ替える');
    assert.deepEqual(await stored(q), before);
    await q.context().close();
  });
  await step('12枚のときは10枚で区切り、続けられる', async () => {
    const q = await open();
    await tab(q, '追加');
    await q.locator('#paste').fill(Array.from({ length: 9 }, (_, i) => `word ${'abcdefghi'[i]}:「意味」`).join('\n'));
    await tap(q, '読み取る');
    await tap(q, '9枚を保存する');
    assert.equal(await due(q), '12');
    await tap(q, '始める');
    for (let i = 0; i < 10; i++) { await tap(q, '答えを見る'); await tap(q, 'わかった'); }
    assert.match(await q.locator('#app').textContent(), /あと2枚/);
    await tap(q, '続ける');
    assert.match(await q.locator('.quiz-top').textContent(), /1 \/ 2/);
    await q.context().close();
  });
  await step('ダークモード、幅320pxの小さい画面', async () => {
    const q = await open({ colorScheme: 'dark', viewport: { width: 320, height: 568 } });
    await check(q, 'dark-home');
    await tap(q, '始める'); await tap(q, '答えを見る');
    await check(q, 'dark-quiz');
    await tap(q, 'やめる');
    for (const [t, n] of [['追加', 'add'], ['一覧', 'list'], ['バックアップ', 'backup']]) { await tab(q, t); await check(q, 'dark-' + n); }
    await q.context().close();
  });
  await browser.close();
  server.close();
})().catch(e => { console.error('NG', e); process.exit(1); });
