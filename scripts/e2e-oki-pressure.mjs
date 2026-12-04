import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const runId = `oki-pressure-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const artifactDir = path.join(root, '.e2e-artifacts', runId);
await mkdir(artifactDir, { recursive: true });
const report = {
  status: 'RUNNING', checks: [], screenshots: [],
  consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [], externalRequests: [],
};
let server;
let browser;
let page;

async function check(name, run) {
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}

async function clickCentered(selector) {
  await page.$eval(selector, node => node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  await page.click(selector);
}

async function fill(selector, value) {
  await clickCentered(selector);
  assert.equal(await page.$eval(selector, node => node === document.activeElement), true, `${selector} must have keyboard focus`);
  await page.keyboard.down('Control');
  await page.keyboard.press('A');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  if (String(value)) await page.keyboard.type(String(value));
  assert.equal(await page.$eval(selector, node => node.value), String(value), `${selector} must accept the requested input`);
  await page.keyboard.press('Tab');
}

async function overheadMetrics(wakeup, range, guard, trade = false) {
  await page.waitForFunction(({ wakeup, range, guard, trade }) => {
    const row = document.querySelector('.oki-results-table .result-row-auto');
    if (!row) return false;
    return row.querySelector('.combo-prefix')?.textContent.trim() === '绿冲'
      && row.querySelector('.move-input')?.textContent.trim() === '6MP'
      && row.querySelector('.oki-hit-window')?.textContent.trim() === '31~34F'
      && row.querySelector('.oki-wakeup-frame')?.textContent.trim() === wakeup
      && row.querySelector('.safe-pressure-range')?.textContent.trim() === range
      && row.querySelector('.di-guard-badge')?.textContent.trim() === guard
      && row.classList.contains('trade') === trade;
  }, {}, { wakeup, range, guard, trade });
}

async function screenshot(name, selector) {
  // Capture the document region without moving it underneath the sticky navigation.
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  const element = await page.$(selector);
  assert.ok(element);
  const bounds = await element.boundingBox();
  assert.ok(bounds);
  await page.screenshot({ path: path.join(artifactDir, name), clip: bounds, captureBeyondViewport: true });
  report.screenshots.push(name);
}

async function openLoopAlternative(card, setup) {
  const alternatives = `${card} .loop-alternatives`;
  if (!await page.$eval(alternatives, node => node.open)) await clickCentered(`${alternatives} > summary`);
  await page.waitForSelector(`${alternatives} ul`);
  const index = await page.$$eval(`${alternatives} li`, (items, expected) => items.findIndex(item =>
    item.querySelector('.loop-setup')?.textContent.trim() === expected), setup);
  assert.ok(index >= 0, `Missing alternative: ${setup}`);
  const route = `${alternatives} li:nth-child(${index + 1}) > details`;
  if (!await page.$eval(route, node => node.open)) await clickCentered(`${route} > summary`);
  return route;
}

try {
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const baseUrl = server.resolvedUrls.local[0];
  const origin = new URL(baseUrl).origin;
  report.url = `${baseUrl}#/oki`;
  browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  page.on('console', message => {
    if (message.type() === 'error') report.consoleErrors.push(message.text());
  });
  page.on('pageerror', error => report.pageErrors.push(String(error)));
  page.on('requestfailed', request => report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  page.on('response', response => {
    if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() });
  });
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) {
      void request.continue();
    } else {
      report.externalRequests.push(request.url());
      void request.abort();
    }
  });

  await check('local /oki loads Ryu and calculates the +28F overhead setup', async () => {
    const response = await page.goto(report.url, { waitUntil: 'networkidle0' });
    assert.equal(response.status(), 200);
    await page.select('select.character-select', 'ryu');
    await page.waitForSelector('.custom-kd-btn');
    await page.click('.custom-kd-btn');
    await fill('.custom-kd-input input', 28);
    await fill('.auto-match-search-input', '6MP');
    await overheadMetrics('29F', '29~34F', '可防');
  });

  await check('desktop columns align and distinguish DI from drive reversal', async () => {
    const layout = await page.evaluate(() => {
      const table = document.querySelector('.oki-results-table');
      const headers = Array.from(table.querySelector('.result-header').children);
      const cells = Array.from(table.querySelector('.result-row-auto').children);
      return {
        labels: headers.map(node => node.textContent.trim().replace(/[↓↑]/g, '').trim()),
        positionsMatch: headers.every((node, index) => Math.abs(node.getBoundingClientRect().x - cells[index].getBoundingClientRect().x) < 1),
        driveReversal: cells[6].textContent.trim(),
        driveImpact: cells[7].textContent.trim(),
        tooltip: cells[7].title,
        pageWidth: document.documentElement.scrollWidth,
        viewport: innerWidth,
      };
    });
    assert.deepEqual(layout.labels, ['组合', '打击时序', '起身帧', '适用起身范围', '容错', '空挥先动', '防斗反', '防 DI', '防 5F 无敌', '被防', '被击打康加2', '相杀']);
    assert.equal(layout.positionsMatch, true);
    assert.equal(layout.driveReversal, '不可防');
    assert.equal(layout.driveImpact, '可防');
    assert.match(layout.tooltip, /恢复 54F.*DI 生效 55F.*余量 1F/);
    assert.ok(layout.pageWidth <= layout.viewport);
  });

  await check('calculation rules collapse while current wakeup and startup remain visible', async () => {
    assert.equal(await page.$eval('.oki-calculation-notes', node => node.open), false);
    assert.match(await page.$eval('.oki-context-summary', node => node.textContent), /起身 29F.*对 4F 抢招/);
    await page.click('.oki-calculation-notes summary');
    await page.waitForFunction(() => document.querySelector('.oki-calculation-notes').open);
    assert.match(await page.$eval('.oki-calculation-notes', node => node.innerText), /空挥先动/);
    await page.click('.oki-calculation-notes summary');
    assert.equal(await page.$eval('.oki-calculation-notes', node => node.open), false);
  });

  await check('route memory groups existing custom and character knockdowns', async () => {
    await page.click('.oki-results-table .result-row-auto .result-combo');
    await page.waitForSelector('.oki-results-table .route-memory');
    const memory = await page.$eval('.oki-results-table .route-memory', node => ({
      text: node.textContent,
      current: node.querySelector('.current')?.textContent,
      groups: Array.from(node.querySelectorAll('.memory-advantage')).map(item => item.textContent.trim()),
    }));
    assert.match(memory.text, /\+28~\+33F/);
    assert.match(memory.text, /214HP\+绿冲/);
    assert.match(memory.text, /235HK623MP/);
    assert.match(memory.current, /\+28F/);
    assert.deepEqual(memory.groups, ['+28F 起身 29F', '+29F 起身 30F', '+32F 起身 33F']);
    await screenshot('desktop-overhead-details.png', '.oki-results-table');
  });

  await check('changing ordinary startup widens pressure without changing DI startup', async () => {
    await fill('.opponent-info input[type="number"]', 6);
    await overheadMetrics('29F', '27~34F', '可防');
    assert.match(await page.$eval('.di-guard-badge', node => node.title), /DI 生效 55F/);
    await fill('.opponent-info input[type="number"]', 4);
    await overheadMetrics('29F', '29~34F', '可防');
  });

  await check('DI boundary is independent from an ordinary startup trade', async () => {
    await fill('.custom-kd-input input', 27);
    await overheadMetrics('28F', '29~34F', '可防', true);
    assert.match(await page.$eval('.di-guard-badge', node => node.title), /恢复 54F.*DI 生效 54F.*余量 0F/);
    await fill('.opponent-info input[type="number"]', 5);
    await fill('.custom-kd-input input', 26);
    await overheadMetrics('27F', '28~34F', '不可直防', true);
    assert.match(await page.$eval('.di-guard-badge', node => node.title), /恢复 54F.*DI 生效 53F.*晚了 1F/);
    await fill('.opponent-info input[type="number"]', 4);
  });

  await check('1F startup has no safe pressure range and no memory recommendations', async () => {
    await fill('.custom-kd-input input', 30);
    await fill('.opponent-info input[type="number"]', 1);
    await overheadMetrics('31F', '-', '可防', true);
    const memory = await page.$eval('.oki-results-table .route-memory', node => node.textContent);
    assert.match(memory, /没有可复用的安全压制区间/);
    await fill('.opponent-info input[type="number"]', 4);
    await fill('.custom-kd-input input', 28);
    await overheadMetrics('29F', '29~34F', '可防');
  });

  await check('sorting and search still operate on the full result list', async () => {
    await fill('.auto-match-search-input', '');
    await page.click('.oki-results-table .result-header > span:nth-child(2)');
    await page.waitForFunction(() => document.querySelector('.oki-results-table .result-header > span:nth-child(2) .sort-indicator')?.textContent.trim() === '↑');
    const startups = await page.$$eval('.oki-results-table .oki-hit-window', nodes => nodes.map(node => parseInt(node.textContent, 10)));
    assert.ok(startups.length > 1);
    assert.ok(startups.every((value, index) => index === 0 || value >= startups[index - 1]));
    await fill('.auto-match-search-input', '6MP');
    await overheadMetrics('29F', '29~34F', '可防');
    assert.equal((await page.$$('.oki-results-table .result-row-auto')).length, 1);
  });

  await check('mobile exposes the same ranges, DI status and memory without page overflow', async () => {
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.waitForSelector('.mobile-result-card', { visible: true });
    const mobile = await page.$eval('.mobile-result-card', node => ({
      text: node.querySelector('.card-tags-row').textContent,
      memory: node.querySelector('.route-memory')?.textContent,
      bounds: { left: node.getBoundingClientRect().left, right: node.getBoundingClientRect().right },
      pageWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
    }));
    assert.match(mobile.text, /防 DI: 可防/);
    assert.match(mobile.text, /打击: 31~34F/);
    assert.match(mobile.text, /起身: 29F/);
    assert.match(mobile.text, /适用起身范围: 29~34F/);
    assert.match(mobile.memory, /\+28~\+33F/);
    assert.ok(mobile.pageWidth <= mobile.viewport);
    assert.ok(mobile.bounds.left >= 0 && mobile.bounds.right <= mobile.viewport);
    await screenshot('mobile-overhead-details.png', '.mobile-result-card');
  });

  await check('mobile timeline opens and closes with the new details intact', async () => {
    await page.click('.mobile-result-card .detail-toggle-btn');
    await page.waitForSelector('.mobile-result-card .mobile-timeline-wrapper .frame-block');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.click('.mobile-result-card .detail-toggle-btn');
    await page.waitForSelector('.mobile-result-card .mobile-timeline-wrapper', { hidden: true });
  });

  await check('mobile DI failure is visible and selecting a saved knockdown restores the safe setup', async () => {
    await fill('.opponent-info input[type="number"]', 5);
    await fill('.custom-kd-input input', 26);
    await overheadMetrics('27F', '28~34F', '不可直防', true);
    assert.match(await page.$eval('.mobile-result-card .di-guard-status', node => node.textContent), /不可直防/);
    await screenshot('mobile-di-boundary.png', '.mobile-result-card');
    const saved = await page.$$('.saved-moves-grid .knockdown-card');
    let selected = false;
    for (const card of saved) {
      if (await card.evaluate(node => node.querySelector('.move-name')?.textContent.trim() === '214HP+绿冲')) {
        await card.click();
        selected = true;
        break;
      }
    }
    assert.equal(selected, true);
    await fill('.opponent-info input[type="number"]', 4);
    await overheadMetrics('29F', '29~34F', '可防');
    assert.equal((await page.$$('.custom-kd-input')).length, 0);
    assert.match(await page.$eval('.mobile-result-card .route-memory .current', node => node.textContent), /\+28F/);
  });

  await check('whiff recovery lead occupies its own desktop column and mobile metric', async () => {
    await page.click('.custom-kd-btn');
    await fill('.custom-kd-input input', 23);
    await fill('.auto-match-search-input', '5LK');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.oki-results-table .result-row-auto')).some(row =>
      !row.querySelector('.combo-prefix') && row.querySelector('.move-input')?.textContent.trim() === '5LK'
      && row.querySelector('.oki-whiff-lead')?.textContent.trim() === '+5F'));
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    const whiff = await page.$$eval('.oki-results-table .result-row-auto', rows => {
      const row = rows.find(node => !node.querySelector('.combo-prefix') && node.querySelector('.move-input')?.textContent.trim() === '5LK');
      return { tag: row.querySelector('.tag-badge').textContent.trim(), lead: row.querySelector('.oki-whiff-lead').textContent.trim(),
        primary: row.querySelector('.oki-combo-primary').textContent, block: row.children[9].textContent.trim(), hit: row.children[10].textContent.trim() };
    });
    assert.deepEqual({ tag: whiff.tag, lead: whiff.lead, block: whiff.block, hit: whiff.hit }, { tag: '空挥', lead: '+5F', block: '-', hit: '-' });
    assert.doesNotMatch(whiff.primary, /\+5/);
    await screenshot('desktop-whiff-list.png', '.oki-results-table');
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    const cards = await page.$$('.mobile-result-card');
    let whiffCard;
    for (const card of cards) {
      if (await card.evaluate(node => !node.querySelector('.mob-prefix') && node.querySelector('.mob-move-input')?.textContent.trim() === '(5LK)')) {
        whiffCard = card;
        break;
      }
    }
    assert.ok(whiffCard);
    assert.match(await whiffCard.$eval('.oki-whiff-lead', node => node.textContent), /空挥先动: \+5F/);
    assert.equal(await page.$eval('.oki-calculation-notes', node => node.open), false);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot('mobile-whiff-card.png', '.mobile-result-card');
  });

  await check('invincible timing is independent and original pressure rows show unsafe status', async () => {
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await page.click('.oki-results-table .result-header > span:nth-child(10)');
    await fill('.custom-kd-input input', 28);
    await fill('.auto-match-search-input', '6MP');
    const badge = '.oki-results-table .result-row-auto .invincible-guard';
    await page.waitForFunction(() => document.querySelector('.oki-results-table .invincible-guard')?.textContent.trim() === '不安全');
    assert.match(await page.$eval(badge, node => node.title), /动作结束 53F.*无敌生效 34F.*最晚安全收招 33F/);
    await fill('.opponent-info input[type="number"]', 6);
    assert.match(await page.$eval(badge, node => node.title), /无敌生效 34F/);
    await fill('.opponent-info input[type="number"]', 4);
    await fill('.invincible-startup-input', 6);
    await overheadMetrics('29F', '29~34F', '可防');
    assert.match(await page.$eval(badge, node => node.title), /无敌生效 35F/);
    await fill('.invincible-startup-input', 5);
  });

  await check('green-rush jab obeys the strict boundary and bait-only rows have no contact rewards', async () => {
    await fill('.custom-kd-input input', 19);
    await fill('.auto-match-search-input', '5LP');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.oki-results-table .bait-only')).some(row =>
      row.querySelector('.combo-prefix')?.textContent.trim() === '绿冲'
      && row.querySelector('.move-input')?.textContent.trim() === '5LP'));
    const jab = await page.$$eval('.oki-results-table .bait-only', rows => {
      const row = rows.find(row => row.querySelector('.combo-prefix')?.textContent.trim() === '绿冲'
        && row.querySelector('.move-input')?.textContent.trim() === '5LP');
      return { label: row.querySelector('.invincible-guard').textContent.trim(),
        tooltip: row.querySelector('.invincible-guard').title, tag: row.querySelector('.bait-tag').textContent.trim(),
        block: row.children[9].textContent.trim(), hit: row.children[10].textContent.trim(), success: row.classList.contains('success') };
    });
    assert.deepEqual({ label: jab.label, tag: jab.tag, block: jab.block, hit: jab.hit, success: jab.success },
      { label: '极限 · 余 0F', tag: '骗招', block: '-', hit: '-', success: false });
    assert.match(jab.tooltip, /动作结束 24F.*无敌生效 25F/);
    await fill('.custom-kd-input input', 18);
    assert.equal(await page.evaluate(() => Array.from(document.querySelectorAll('.oki-results-table .result-row-auto')).some(row =>
      row.querySelector('.combo-prefix')?.textContent.trim() === '绿冲'
      && row.querySelector('.move-input')?.textContent.trim() === '5LP')), false);
    await fill('.invincible-startup-input', 6);
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.oki-results-table .bait-only')).some(row =>
      row.querySelector('.combo-prefix')?.textContent.trim() === '绿冲'
      && row.querySelector('.invincible-guard')?.textContent.trim() === '极限 · 余 0F'));
    await fill('.invincible-startup-input', 5);
    await fill('.custom-kd-input input', 19);
    await screenshot('desktop-invincible-boundary.png', '.oki-results-context');
  });

  await check('large knockdowns restrict new bait routes and default to five, with working expand/collapse', async () => {
    await fill('.custom-kd-input input', 60);
    await fill('.auto-match-search-input', '');
    await page.waitForSelector('.bait-expand-btn');
    assert.equal((await page.$$('.oki-results-table .bait-only')).length, 5);
    await page.click('.bait-expand-btn');
    const candidates = await page.$$eval('.oki-results-table .bait-only', rows => rows.map(row => ({
      tooltip: row.querySelector('.invincible-guard').title,
      label: row.querySelector('.invincible-guard').textContent.trim(),
      text: row.querySelector('.oki-combo-primary').textContent,
    })));
    assert.ok(candidates.length > 5);
    const margins = candidates.map(row => Number(row.label.match(/余 (\d+)F/)[1]));
    assert.ok(margins.every((value, index) => index === 0 || value <= margins[index - 1]));
    for (const candidate of candidates) {
      const total = Number(candidate.tooltip.match(/动作结束 (\d+)F/)[1]);
      assert.ok(total >= 58 && total <= 65, candidate.tooltip);
      assert.match(candidate.text, /绿冲/);
    }
    await page.click('.bait-expand-btn');
    assert.equal((await page.$$('.oki-results-table .bait-only')).length, 5);
  });

  await check('safe-only filtering combines with search and excludes unsafe or unknown rows', async () => {
    await fill('.custom-kd-input input', 28);
    await page.click('.safe-bait-filter input');
    const labels = await page.$$eval('.oki-results-table .result-row-auto .invincible-guard', nodes => nodes.map(node => node.textContent.trim()));
    assert.ok(labels.length > 0);
    assert.ok(labels.every(label => /^(安全|极限)/.test(label)));
    await fill('.auto-match-search-input', '6MP');
    assert.equal((await page.$$('.oki-results-table .result-row-auto')).length, 0);
    assert.match(await page.$eval('.empty-state', node => node.textContent), /没有符合当前筛选的安全骗招路线/);
    await fill('.auto-match-search-input', '5LK');
    assert.ok((await page.$$('.oki-results-table .bait-only')).length > 0);
  });

  await check('corner filter hides every corner-tagged route and restores them when unchecked', async () => {
    await page.click('.safe-bait-filter input');
    await fill('.custom-kd-input input', 28);
    await fill('.auto-match-search-input', 'Stand MP');
    const before = await page.$$eval('.oki-results-table .result-row-auto', rows => ({
      total: rows.length,
      corner: rows.filter(row => row.textContent.includes('版边(Corner)')).length,
    }));
    assert.ok(before.corner > 0, 'search must keep at least one corner-tagged route');
    await page.click('.corner-filter input');
    await page.waitForFunction(() => !Array.from(document.querySelectorAll('.oki-results-table .result-row-auto'))
      .some(row => row.textContent.includes('版边(Corner)')));
    const afterTotal = (await page.$$('.oki-results-table .result-row-auto')).length;
    assert.ok(afterTotal < before.total);
    if (afterTotal === 0) {
      assert.match(await page.$eval('.empty-state', node => node.textContent), /没有排除版边后仍成立的压制或骗招路线/);
    }
    await page.click('.corner-filter input');
    await page.waitForFunction(total => document.querySelectorAll('.oki-results-table .result-row-auto').length === total, {}, before.total);
    await screenshot('desktop-corner-filter.png', '.oki-results-context');
    // Restore the filter state expected by the following checks.
    await fill('.auto-match-search-input', '5LK');
    await page.click('.safe-bait-filter input');
  });

  await check('mobile exposes safe bait status, details and no contact rewards without overflow', async () => {
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.waitForSelector('.mobile-result-card.bait-only', { visible: true });
    const card = await page.$('.mobile-result-card.bait-only');
    assert.match(await card.$eval('.invincible-guard', node => node.textContent), /防 5F 无敌: 安全 · 余 4F/);
    assert.match(await card.$eval('.oki-combo-primary', node => node.textContent), /空挥/);
    assert.equal(await card.$eval('.oki-whiff-lead', node => node.textContent.trim()), '空挥先动: -1F');
    assert.equal(await card.$eval('.oki-whiff-lead', node => node.classList.contains('red')), true);
    assert.doesNotMatch(await card.$eval('.oki-combo-primary', node => node.textContent), /压制|相杀/);
    await card.click();
    assert.match(await card.$eval('.invincible-guard-detail', node => node.textContent), /动作结束 29F.*无敌生效 34F/);
    assert.match(await card.$eval('.oki-whiff-detail', node => node.textContent), /起身 29F − 恢复 30F = -1F/);
    assert.equal(await card.$('.advantage-blocks'), null);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot('mobile-safe-bait.png', '.mobile-result-card.bait-only');
  });

  await check('bait whiffs show positive, zero and negative lead in desktop and mobile', async () => {
    for (const { knockdown, lead, negative } of [
      { knockdown: 30, lead: '+1F', negative: false },
      { knockdown: 29, lead: '0F', negative: false },
      { knockdown: 28, lead: '-1F', negative: true },
    ]) {
      await fill('.custom-kd-input input', knockdown);
      await page.waitForFunction(lead => document.querySelector('.oki-results-table .bait-only .oki-whiff-lead')?.textContent.trim() === lead, {}, lead);
      for (const selector of ['.oki-results-table .bait-only', '.mobile-result-card.bait-only']) {
        const state = await page.$eval(selector, node => ({
          text: node.querySelector('.oki-whiff-lead').textContent.trim(),
          negative: node.querySelector('.oki-whiff-lead').matches('.frame-negative, .red'),
          whiff: node.querySelector('.oki-combo-primary').textContent.includes('空挥'),
          guard: node.querySelector('.invincible-guard').textContent,
          block: node.matches('.result-row-auto') ? node.children[9].textContent.trim() : null,
        }));
        assert.ok(state.text.endsWith(lead));
        assert.equal(state.negative, negative);
        assert.equal(state.whiff, true);
        assert.match(state.guard, /安全/);
        if (state.block !== null) assert.equal(state.block, '-');
      }
    }
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await screenshot('desktop-bait-whiff-lead.png', '.oki-results-table');
  });

  await check('33F wakeup screenshot routes all count as whiffs with signed frame advantage', async () => {
    await fill('.custom-kd-input input', 32);
    await fill('.auto-match-search-input', '');
    for (const expected of [
      { prefix: '绿冲', input: '5MP', lead: '-1F', margin: '余 4F' },
      { prefix: '绿冲', input: '2MP', lead: '-3F', margin: '余 2F' },
      { prefix: 'Stand LP + 绿冲', input: '5LP', lead: '-5F', margin: '余 0F' },
    ]) {
      for (const mobile of [false, true]) {
        const result = await page.$$eval(mobile ? '.mobile-result-card.bait-only' : '.oki-results-table .bait-only', (rows, { expected, mobile }) => {
          const row = rows.find(node => node.querySelector(mobile ? '.mob-prefix' : '.combo-prefix')?.textContent.trim() === expected.prefix
            && node.querySelector(mobile ? '.mob-move-input' : '.move-input')?.textContent.trim() === (mobile ? `(${expected.input})` : expected.input));
          return row ? {
            combo: row.querySelector('.oki-combo-primary').textContent,
            lead: row.querySelector('.oki-whiff-lead').textContent.trim(),
            negative: row.querySelector('.oki-whiff-lead').matches('.red, .frame-negative'),
            guard: row.querySelector('.invincible-guard').textContent.trim(),
          } : null;
        }, { expected, mobile });
        assert.ok(result, `${mobile ? 'mobile' : 'desktop'} ${expected.prefix} + ${expected.input}`);
        assert.match(result.combo, /空挥/);
        assert.match(result.combo, /骗招/);
        assert.ok(result.lead.endsWith(expected.lead), result.lead);
        assert.equal(result.negative, true);
        assert.ok(result.guard.includes(expected.margin), result.guard);
      }
    }
    await screenshot('desktop-33f-bait-whiffs.png', '.oki-results-table');
  });

  await check('Luke counter knockdown presets select the actual wakeup frame', async () => {
    await page.select('select.character-select', 'luke');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.knockdown-grid .move-name'))
      .some(node => node.textContent.trim() === '战壕破坏者'));
    await fill('.preset-search-input', '236');
    const cardSelector = '.knockdown-grid .knockdown-card';
    const readCards = () => page.$$eval(cardSelector, cards => cards.map(card => ({
      input: card.querySelector('.move-input').textContent.trim(),
      text: card.innerText,
    })));
    const wakeup = () => page.$eval('.oki-context-summary strong', node => node.textContent.trim());
    const presets = await readCards();
    for (const [input, bounds] of [['236LP', /32.*37/], ['236MP', /35.*41/], ['236HP', /38.*47/]]) {
      const card = presets.find(preset => preset.input === input);
      assert.ok(card, `${input} must appear in Luke's knockdown presets`);
      assert.match(card.text, /CH\/PC/);
      assert.match(card.text, bounds);
    }

    async function chooseCard(input, label) {
      const cards = await page.$$(cardSelector);
      const card = (await readCards()).findIndex(item => item.input === input && item.text.includes(label));
      assert.ok(card >= 0, `Missing ${input} ${label}`);
      await cards[card].click();
    }

    await chooseCard('236MP', 'CH/PC');
    assert.equal(await wakeup(), '36F');
    assert.deepEqual(await page.$$eval('.preset-frame-select option', options => options.map(option => Number(option.value))),
      [35, 36, 37, 38, 39, 40, 41]);
    await page.select('.preset-frame-select', '39');
    assert.equal(await wakeup(), '40F');
    await page.select('.preset-frame-select', '41');
    assert.equal(await wakeup(), '42F');
    assert.equal(await page.$eval('.oki-results-table .oki-wakeup-frame', node => node.textContent.trim()), '42F');
    await screenshot('luke-counter-knockdown.png', '.oki-section:has(.knockdown-grid)');

    await chooseCard('236PP', '+41F');
    assert.equal(await wakeup(), '42F');
    assert.equal(await page.$('.preset-frame-select'), null);

    await fill('.preset-search-input', '2HK');
    await chooseCard('2HK', 'PC');
    assert.equal(await wakeup(), '48F');
    await chooseCard('2HK', '+40F');
    assert.equal(await wakeup(), '41F');

    await fill('.preset-search-input', '5HK');
    await chooseCard('5HK', 'PC');
    assert.deepEqual(await page.$$eval('.preset-frame-select option', options => options.map(option => Number(option.value))),
      [49, 55]);
    await page.select('.preset-frame-select', '55');
    assert.equal(await wakeup(), '56F');

    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await fill('.preset-search-input', '236HP');
    await chooseCard('236HP', 'CH/PC');
    await page.select('.preset-frame-select', '47');
    assert.equal(await wakeup(), '48F');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.select('select.character-select', 'ryu');
    await page.waitForFunction(() => !document.querySelector('.results-section')
      && !document.querySelector('.preset-frame-select'));
  });

  await check('Ryu loop prioritizes the plus strike/throw and shows heavy Shoryuken follow-ups', async () => {
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${report.url}?character=ryu&move=623HP&advantage=37`);
    const panel = '.oki-loop-recommendations';
    await page.waitForFunction(panel => document.querySelector(`${panel} .loop-header strong`)?.textContent === '+37F', {}, panel);
    const state = await page.$eval(panel, node => ({
      fixed: node.querySelector('.loop-header p').textContent.trim(),
      aboveResults: node.nextElementSibling.matches('.results-header-row'),
      cards: Array.from(node.querySelectorAll('.loop-card'), card => ({ kind: card.dataset.kind, text: card.innerText })),
    }));
    assert.equal(state.aboveResults, true);
    assert.match(state.fixed, /优先收尾 623HP \+37F/);
    assert.deepEqual(state.cards.map(card => card.kind), ['strikeThrow', 'checkMash', 'baitReversal', 'overhead']);
    for (const card of state.cards.slice(1)) {
      assert.match(card.text, /623HP \+37F\s+复现击倒后重复本轮/);
    }
    assert.match(state.cards[0].text, /被防 \+2F[\s\S]*2MP → 214MK/);
    assert.match(state.cards[0].text, /投 LPLK/);
    assert.match(state.cards[0].text, /投中\s+LPLK \+17F/);
    assert.match(state.cards[1].text, /起身普通技\s*（4F）/);
    assert.match(state.cards[2].text, /按住后防御[\s\S]*挡住后确反/);
    assert.match(state.cards[3].text, /等 7F → 绿冲 → 6MP[\s\S]*2MP → 623HP/);
    await screenshot('desktop-loop-recommendations.png', panel);
  });

  await check('mobile recommendations recalculate after throw and confirmed combo knockdowns', async () => {
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    const strikeThrow = '.oki-loop-recommendations [data-kind="strikeThrow"]';
    await page.click(`${strikeThrow} .loop-throw-next button`);
    await page.waitForFunction(() => document.querySelector('.knockdown-card.active .move-input')?.textContent === 'LPLK'
      && document.querySelector('.oki-context-summary strong')?.textContent === '18F');
    assert.match(await page.$eval(strikeThrow, node => node.innerText), /LPLK \+17F\s+重复本轮/);
    assert.match(await page.$eval('[data-kind="overhead"]', node => node.innerText), /暂无可确认的击倒收尾/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot('mobile-loop-throw.png', strikeThrow);

    await page.click(`${strikeThrow} .loop-next:not(.loop-throw-next) button`);
    await page.waitForFunction(() => document.querySelector('.knockdown-card.active .move-input')?.textContent === '623HP'
      && document.querySelector('.oki-context-summary strong')?.textContent === '38F');
    assert.match(await page.$eval('[data-kind="checkMash"]', node => node.innerText), /623HP \+37F\s+复现击倒后重复本轮/);
    await page.click('.corner-filter input');
    assert.equal(await page.$$eval('.oki-loop-recommendations .loop-condition', nodes => nodes.some(node => node.textContent === '版边限定')), false);
  });

  await check('Jamie light finisher remains available alongside plus pressure', async () => {
    await page.goto(`${report.url}?character=jamie&move=623LK&advantage=42`);
    await page.waitForFunction(() => document.querySelector('.loop-header p')?.textContent.includes('优先收尾 623LK +42F'));
    const checkMash = '[data-kind="checkMash"]';
    assert.match(await page.$eval(`${checkMash} > .loop-route .loop-on-block`, node => node.innerText), /^被防 \+\d+F$/);
    const light = await openLoopAlternative(checkMash, '前冲x2 → 2LP');
    assert.match(await page.$eval(light, node => node.innerText), /命中续连\s+5LK~LK → 623LK/);
    await page.click(`${light} .loop-details summary`);
    assert.match(await page.$eval(`${light} .loop-details`, node => node.innerText), /后受身尚未经训练场验证/);
    await page.click(`${checkMash} .loop-alternatives > summary`);
    assert.match(await page.$eval('[data-kind="overhead"]', node => node.innerText), /6MK[\s\S]*暂无可确认的击倒收尾/);
  });

  await check('Luke light Flash Knuckle remains a hit confirm finisher without being recommended at -12F', async () => {
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${report.url}?character=luke&move=214LP&advantage=36`);
    await page.waitForFunction(() => document.querySelector('.knockdown-card.active .move-input')?.textContent === '214LP'
      && document.querySelector('.loop-header strong')?.textContent === '+36F');
    if (await page.$eval('.corner-filter input', node => node.checked)) await page.click('.corner-filter input');
    if (await page.$eval('.safe-bait-filter input', node => node.checked)) await page.click('.safe-bait-filter input');
    await fill('.auto-match-search-input', '214LP');
    const match = await page.$$eval('.oki-results-table .result-row-auto', rows => rows.find(row =>
      row.querySelector('.combo-prefix')?.textContent.includes('2LP×2') && row.querySelector('.oki-combo-primary .move-input')?.textContent.trim() === '214LP'
    )?.children[9]?.textContent.trim());
    assert.equal(match, '-12');

    const checkMash = '[data-kind="checkMash"]';
    assert.doesNotMatch(await page.$eval(`${checkMash} .loop-setup`, node => node.innerText), /→ 214LP$/);
    assert.match(await page.$eval(checkMash, node => node.innerText), /命中续连\s+2LP → 214LP/);
    const onBlock = await page.$eval(`${checkMash} .loop-on-block`, node => node.innerText);
    assert.match(onBlock, /^被防 [+-]?\d+F$/);
    assert.ok(Number(onBlock.match(/[+-]?\d+/)[0]) >= -3, onBlock);
    await screenshot('desktop-luke-safe-loop.png', '.oki-loop-recommendations');
  });

  await check('Luke position and midscreen modes keep their own route timings', async () => {
    const corner = '.loop-position-switch [data-position="corner"]';
    const midscreen = '.loop-position-switch [data-position="midscreen"]';
    const checkMash = '[data-kind="checkMash"]';
    assert.equal(await page.$eval(corner, node => node.getAttribute('aria-pressed')), 'true');
    const cornerSetup = await page.$eval(`${checkMash} .loop-setup`, node => node.innerText);
    const alternatives = `${checkMash} .loop-alternatives`;
    const cornerLow = await openLoopAlternative(checkMash, '5HK → 2LK');
    assert.match(await page.$eval(cornerLow, node => node.innerText), /版边限定/);
    await page.click(`${alternatives} > summary`);

    await page.click(midscreen);
    assert.equal(await page.$eval(midscreen, node => node.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.$eval(`${checkMash} .loop-setup`, node => node.innerText), '前冲 + 绿冲 → 2MP');
    assert.equal(await page.$eval(`${checkMash} .loop-on-block`, node => node.innerText), '被防 +6F');
    assert.match(await page.$eval(checkMash, node => node.innerText), /消耗斗气[\s\S]*命中续连\s+2LP → 214LP[\s\S]*重复本轮/);
    const directHeavy = await openLoopAlternative(checkMash, '前冲 → 6HP');
    assert.match(await page.$eval(directHeavy, node => node.innerText), /被防 -1F[\s\S]*HP（派生） → 214HP/);
    await page.click(`${alternatives} > summary`);
    assert.match(await page.$eval('[data-kind="baitReversal"] .loop-setup', node => node.innerText), /前冲x2 → 按住后防御/);
    assert.doesNotMatch(await page.$eval('.loop-grid', node => node.innerText), /版边限定|Stand HK/);
    assert.match(await page.$eval('.loop-footnote', node => node.innerText), /后受身的命中距离待实测/);
    await screenshot('desktop-luke-midscreen-loop.png', '.oki-loop-recommendations');

    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const free = '.loop-mode-switch [data-mode="meterless"]';
    await page.click(free);
    assert.equal(await page.$eval(free, node => node.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.$eval(`${checkMash} .loop-setup`, node => node.innerText), '前冲 → 前走 12F → 2MP');
    assert.equal(await page.$eval(`${checkMash} .loop-on-block`, node => node.innerText), '被防 +1F');
    const walkingLow = await openLoopAlternative(checkMash, '前冲 → 前走 13F → 2LK');
    assert.match(await page.$eval(walkingLow, node => node.innerText), /命中续连\s+2LP → 214LP[\s\S]*重复本轮/);
    assert.doesNotMatch(await page.$eval('.loop-grid', node => node.innerText), /绿冲|\bDRC?\b|\bSA[1-3]\b/);
    assert.match(await page.$eval('.loop-footnote', node => node.innerText), /不消耗斗气和超必杀槽/);
    await screenshot('mobile-luke-meterless-loop.png', checkMash);
    await clickCentered(`${alternatives} > summary`);

    const direct = '.loop-mode-switch [data-mode="directDash"]';
    await clickCentered(direct);
    assert.equal(await page.$eval(direct, node => node.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.$eval(`${checkMash} .loop-setup`, node => node.innerText), '前冲 → 6HP');
    assert.equal(await page.$eval(`${checkMash} .loop-on-block`, node => node.innerText), '被防 -1F');
    assert.match(await page.$eval(checkMash, node => node.innerText), /命中续连\s+HP（派生） → 214HP[\s\S]*214HP \+42F/);
    assert.doesNotMatch(await page.$eval('.loop-grid', node => node.innerText), /前走|等 \d+F|绿冲|\bDRC?\b/);
    assert.match(await page.$eval('[data-kind="strikeThrow"]', node => node.innerText), /暂无帧数达标的前冲直出路线/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot('mobile-luke-direct-dash-loop.png', checkMash);

    await clickCentered(free);
    assert.equal(await page.$eval(`${checkMash} .loop-setup`, node => node.innerText), '前冲 → 前走 12F → 2MP');
    await clickCentered('.loop-mode-switch [data-mode="unrestricted"]');
    assert.equal(await page.$eval(`${checkMash} .loop-setup`, node => node.innerText), '前冲 + 绿冲 → 2MP');
    await clickCentered(corner);
    assert.equal(await page.$eval('.loop-mode-switch', node => node.getAttribute('aria-label')), '版边打法');
    assert.equal(await page.$eval(`${checkMash} .loop-setup`, node => node.innerText), cornerSetup);
    assert.equal(await page.$eval('.loop-header p strong', node => node.innerText), '+36F');
  });

  await check('overhead recommendations fall back to same-frame trades and use hitstun for the frame delta', async () => {
    const overhead = '[data-kind="overhead"]';
    await page.click('.loop-position-switch [data-position="midscreen"]');
    await page.click('.loop-mode-switch [data-mode="directDash"]');
    assert.equal(await page.$eval(`${overhead} .loop-setup`, node => node.innerText), '前冲 → 6MP');
    assert.equal(await page.$eval(`${overhead} .loop-on-block`, node => node.innerText), '站防 -3F');
    assert.equal(await page.$eval(`${overhead} .loop-on-block .frame-negative`, node => node.innerText), '-3F');
    assert.match(await page.$eval(`${overhead} .loop-trade`, node => node.innerText), /第 40F 相杀.*4F 抢招[\s\S]*参考 · 对 Ryu 2LP 相杀后 \+10F/);

    const defenderSearch = '.opponent-info input[placeholder="选择或搜索对手招式..."]';
    await page.$eval(defenderSearch, node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.click(defenderSearch);
    await page.keyboard.type('5LP');
    const defenderOption = '.opponent-info .move-option';
    await page.waitForSelector(defenderOption, { visible: true });
    assert.equal(await page.$eval(`${defenderOption} .move-input`, node => node.innerText), '5LP');
    await page.click(defenderOption);
    assert.equal(await page.$eval(`${overhead} .loop-trade-advantage`, node => node.innerText), '对 5LP 相杀后 +11F');
    assert.equal(await page.$eval(`${overhead} .loop-trade-advantage .frame-positive`, node => node.innerText), '+11F');
    await page.click(`${overhead} .loop-trade summary`);
    assert.match(await page.$eval(`${overhead} .loop-trade`, node => node.innerText), /我方造成 27F − 对方造成\s+16F = \+11F/);
    await screenshot('mobile-luke-overhead-trade.png', overhead);

    await page.goto(`${report.url}?character=ryu`);
    await page.waitForSelector('.custom-kd-btn', { visible: true });
    await page.click('.custom-kd-btn');
    await fill('.custom-kd-input input', 27);
    await page.click('.loop-mode-switch [data-mode="unrestricted"]');
    assert.equal(await page.$eval(`${overhead} .loop-setup`, node => node.innerText), '绿冲 → 6MP');
    assert.match(await page.$eval(`${overhead} .loop-trade`, node => node.innerText), /第 31F 相杀/);
    assert.match(await page.$eval(`${overhead} .loop-conversion`, node => node.innerText), /打中蹲防后续连\s+2MP → 623HP/);

    await fill('.custom-kd-input input', 28);
    assert.equal(await page.$(`${overhead} .loop-trade`), null);
    assert.equal(await page.$eval(`${overhead} .loop-setup`, node => node.innerText), '绿冲 → 6MP');
  });

  await check('Ryu recommends the meterless 6HP loop and exposes Denjin as a resource-labeled alternative', async () => {
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${report.url}?character=ryu&move=623HP&advantage=37`);
    await page.waitForFunction(() => document.querySelector('.loop-header p strong')?.textContent === '+37F');
    const checkMash = '[data-kind="checkMash"]';
    const primary = `${checkMash} > .loop-route`;
    const alternatives = `${checkMash} .loop-alternatives`;
    assert.equal(await page.$eval(`${primary} .loop-setup`, node => node.innerText), '前冲 → 6HP');
    assert.equal(await page.$eval(`${primary} .loop-on-block`, node => node.innerText), '被防 +3F');
    assert.match(await page.$eval(primary, node => node.innerText), /2MP → 623HP[\s\S]*重复本轮/);
    assert.equal(await page.$(`${primary} .loop-resources`), null);
    assert.equal(await page.$eval(alternatives, node => node.open), false);
    const denjinRoute = await openLoopAlternative(checkMash, '前冲 → D.214PP');
    const denjin = await page.$eval(denjinRoute, node => node.innerText);
    assert.match(denjin, /被防 \+5F[\s\S]*需电刃蓄力[\s\S]*消耗斗气[\s\S]*D\.214PP \+87F/);
    await screenshot('desktop-ryu-oki-alternatives.png', checkMash);

    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.click('.loop-mode-switch [data-mode="meterless"]');
    assert.equal(await page.$eval(`${primary} .loop-setup`, node => node.innerText), '前冲 → 6HP');
    assert.doesNotMatch(await page.$eval('.loop-grid', node => node.innerText), /D\.214|需电刃蓄力|消耗斗气/);
  });

  await check('Ryu +35F recommends the plus-on-block Hashogeki before negative hit confirms', async () => {
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${report.url}?character=ryu&move=214LK&advantage=35`);
    await page.waitForFunction(() => document.querySelector('.knockdown-card.active .move-input')?.textContent === '214LK'
      && document.querySelector('.loop-header p strong')?.textContent === '+35F');
    await page.click('.loop-position-switch [data-position="midscreen"]');
    await page.click('.loop-mode-switch [data-mode="meterless"]');
    await fill('.auto-match-search-input', '214LP');
    const matchingRow = await page.$$eval('.oki-results-table .result-row-auto.success', rows => rows.find(row =>
      row.querySelector('.combo-prefix')?.textContent.trim() === '前冲'
      && row.querySelector('.oki-combo-primary .move-input')?.textContent.trim() === '214LP')?.children[9]?.textContent.trim());
    assert.equal(matchingRow, '+2');

    const checkMash = '[data-kind="checkMash"]';
    const primary = `${checkMash} > .loop-route`;
    assert.equal(await page.$eval(`${primary} .loop-setup`, node => node.innerText), '前冲 → 214LP');
    assert.equal(await page.$eval(`${primary} .loop-on-block`, node => node.innerText), '被防 +2F');
    const walking = await openLoopAlternative(checkMash, '前冲 → 前走 11F → 5MP');
    assert.match(await page.$eval(walking, node => node.innerText), /被防 -1F/);
    await screenshot('desktop-ryu-plus-pressure.png', '.oki-loop-recommendations');
  });

  await check('corner shares the three modes and remembers its selection independently', async () => {
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.goto(`${report.url}?character=luke&move=214LP&advantage=36`);
    await page.waitForFunction(() => document.querySelector('.knockdown-card.active .move-input')?.textContent === '214LP'
      && document.querySelector('.loop-header p strong')?.textContent === '+36F');
    const corner = '.loop-position-switch [data-position="corner"]';
    const midscreen = '.loop-position-switch [data-position="midscreen"]';
    const modes = '.loop-mode-switch';
    const unrestricted = `${modes} [data-mode="unrestricted"]`;
    const free = `${modes} [data-mode="meterless"]`;
    const direct = `${modes} [data-mode="directDash"]`;
    const checkMash = '[data-kind="checkMash"]';
    const setup = `${checkMash} > .loop-route .loop-setup`;

    await clickCentered(corner);
    assert.equal(await page.$eval(modes, node => node.getAttribute('aria-label')), '版边打法');
    assert.deepEqual(await page.$$eval(`${modes} button`, buttons => buttons.map(button => button.innerText)),
      ['不限资源', '不耗资源', '前冲直出']);
    assert.equal(await page.$eval(unrestricted, node => node.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.$eval(setup, node => node.innerText), '前冲 + 绿冲 → 2MP');

    await clickCentered(free);
    assert.equal(await page.$eval(free, node => node.getAttribute('aria-pressed')), 'true');
    const alternatives = `${checkMash} .loop-alternatives`;
    if (!await page.$eval(alternatives, node => node.open)) await clickCentered(`${alternatives} > summary`);
    await page.waitForSelector(`${alternatives} ul`);
    assert.equal((await page.$$('.loop-grid .loop-resources')).length, 0);
    assert.doesNotMatch(await page.$eval('.loop-grid', node => node.innerText), /绿冲|\bDRC?\b|\bSA[1-3]\b/);
    await clickCentered(`${alternatives} > summary`);

    await clickCentered(direct);
    assert.equal(await page.$eval(direct, node => node.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.$eval(setup, node => node.innerText), '前冲 → 6HP');
    const bait = '[data-kind="baitReversal"]';
    assert.match(await page.$eval(`${bait} .loop-setup`, node => node.innerText), /^前冲x2 → 按住后防御$/);
    assert.equal(await page.$eval(`${bait} .loop-bait-lead .frame-negative`, node => node.innerText), '-2F');
    await fill('.invincible-startup-input', 2);
    assert.equal(await page.$eval(`${bait} .loop-bait-margin`, node => node.innerText), '防 2F 无敌余量 0F（极限）');
    assert.equal(await page.$eval(`${bait} .loop-bait-margin .loop-frame-limit`, node => node.innerText), '0F');
    await fill('.invincible-startup-input', 5);
    assert.doesNotMatch(await page.$eval('.loop-grid', node => node.innerText), /前走|等 \d+F|绿冲|挥空/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot('mobile-luke-corner-modes.png', '.oki-loop-recommendations');

    await clickCentered(midscreen);
    assert.equal(await page.$eval(free, node => node.getAttribute('aria-pressed')), 'true');
    await clickCentered(unrestricted);
    await clickCentered(corner);
    assert.equal(await page.$eval(direct, node => node.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.$eval(setup, node => node.innerText), '前冲 → 6HP');
    await clickCentered(midscreen);
    assert.equal(await page.$eval(unrestricted, node => node.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.$eval(setup, node => node.innerText), '前冲 + 绿冲 → 2MP');
  });

  await check('Luke corner +28F displays separate, highlighted bait, overhead trade and guard values', async () => {
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${report.url}?character=luke&move=623LP&advantage=28`);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.knockdown-card.active .move-input')?.textContent === '623LP'
      && document.querySelector('.loop-header p strong')?.textContent === '+28F');
    await clickCentered('.loop-position-switch [data-position="corner"]');
    await clickCentered('.loop-mode-switch [data-mode="unrestricted"]');
    const bait = '[data-kind="baitReversal"] > .loop-route';
    const overhead = '[data-kind="overhead"] > .loop-route';
    assert.equal(await page.$eval(`${bait} .loop-setup`, node => node.innerText), '绿冲 → 2LP（挥空） → 按住后防御');
    assert.equal(await page.$eval(`${bait} .loop-bait-lead`, node => node.innerText), '收招先动 +2F');
    assert.equal(await page.$eval(`${bait} .loop-bait-lead .frame-positive`, node => node.innerText), '+2F');
    assert.equal(await page.$eval(`${bait} .loop-bait-margin`, node => node.innerText), '防 5F 无敌余量 +7F');
    assert.equal(await page.$eval(`${bait} .loop-bait-margin .frame-positive`, node => node.innerText), '+7F');
    assert.equal(await page.$eval(`${overhead} .loop-on-block`, node => node.innerText), '站防 +1F');
    assert.match(await page.$eval(`${overhead} .loop-trade`, node => node.innerText), /第 32F 相杀.*4F 抢招/);
    assert.equal(await page.$eval(`${overhead} .loop-trade-advantage .frame-positive`, node => node.innerText), '+10F');
    await screenshot('desktop-luke-frame-advantages.png', '.oki-loop-recommendations');
  });

  await check('full combo lookup uses the published knockdown for wakeup calculations', async () => {
    await page.select('select.character-select', 'ryu');
    await page.waitForSelector('.combo-knockdown-grid');
    await fill('.preset-search-input', '2mk+绿冲+2hp+214hp+214mk');
    const card = '.combo-knockdown-grid .knockdown-card';
    assert.equal((await page.$$(card)).length, 1);
    assert.equal(await page.$eval(`${card} .move-advantage`, node => node.textContent.trim()), '+27F');
    await clickCentered(card);
    await page.waitForFunction(() => document.querySelector('.oki-context-summary')?.textContent.includes('起身 28F'));
    await screenshot('ryu-combo-knockdown.png', '.oki-section:has(.combo-knockdown-grid)');
  });

  await check('combo data covers Yasmine without requiring a single-move frame file', async () => {
    await page.select('select.character-select', 'yasmine');
    await page.waitForSelector('.combo-knockdown-grid');
    const entries = await page.$$eval('.combo-knockdown-grid .knockdown-card', cards =>
      cards.map(card => ({ text: card.textContent, disabled: card.disabled })));
    assert.ok(entries.some(entry => /\+44F/.test(entry.text)));
    assert.ok(entries.every(entry => entry.disabled));
    assert.equal(await page.$('.custom-kd-btn'), null);
    assert.equal(await page.$('.oki-context-summary'), null);
  });

  await check('no visible UI errors, console errors or failed HTTP requests', async () => {
    const uiErrors = await page.$$eval('[role="alert"], .error-section, .toast-error', nodes => nodes
      .filter(node => node.getClientRects().length).map(node => node.textContent.trim()));
    assert.deepEqual(uiErrors, []);
    for (const key of ['consoleErrors', 'pageErrors', 'failedRequests', 'httpErrors', 'externalRequests']) {
      assert.deepEqual(report[key], [], key);
    }
  });
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.error = error.stack ?? String(error);
  if (page) report.state = await page.evaluate(() => ({
    inputs: Array.from(document.querySelectorAll('.custom-kd-input input, .opponent-info input, .auto-match-search-input')).map(node => ({ value: node.value, placeholder: node.placeholder })),
    rows: Array.from(document.querySelectorAll('.oki-results-table .result-row-auto')).map(node => ({ classes: node.className, text: node.textContent })),
  })).catch(() => null);
  if (page) await page.screenshot({ path: path.join(artifactDir, 'failure.png'), fullPage: true }).catch(() => {});
  console.error(report.error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
  await writeFile(path.join(artifactDir, 'result.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, artifactDir }));
}
