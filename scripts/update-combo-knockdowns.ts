import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { load } from 'cheerio';
import { SF6_CHARACTERS, type ComboKnockdownData, type ComboKnockdownRoute } from '../src/types';
import {
  LAB_URL, PATCH_HISTORY_URL, REVIEWED_PATCH, YEAR_FOUR_PATCH, readArjunCombos,
  readGroundedRoutes, readLabCombos, readLabRoster, readLabVersion, readLatestBattlePatch, readVerifiedRoutes,
} from './combo-knockdown-sources';

const output = fileURLToPath(new URL('../src/data/combo-knockdowns.json', import.meta.url));
const verifiedSources: Record<string, string> = {
  arjun: 'https://sf6-genten.com/article/arjun-combo-starter-list-tec',
  cammy: 'https://sf6-genten.com/character/cammy/category/combo',
  mai: 'https://sf6-genten.com/character/mai',
  ryu: 'https://sf6-genten.com/character/ryu/category/okizeme-setplay',
};
const groundedSources = new Set(['blanka', 'guile', 'ingrid', 'jp', 'juri', 'manon']);

const pages = new Map<string, Promise<string>>();
function fetchPage(url: string): Promise<string> {
  const pending = pages.get(url);
  if (pending) return pending;
  const response = (async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!result.ok) throw new Error(`HTTP ${result.status}`);
        return await result.text();
      } catch (error) {
        if (attempt === 1) throw new Error(`${url}: ${String(error)}`, { cause: error });
      }
    }
  })();
  pages.set(url, response);
  return response;
}

function deduplicate(routes: ComboKnockdownRoute[], characterId: string) {
  const result = new Map<string, ComboKnockdownRoute>();
  for (const route of routes) {
    // The October Bison fix touches high juggles out of OD scissors and Backfist.
    // Year 4 launch measurements for those juggles need a post-patch source.
    if (characterId === 'mbison' && /ODダブルニープレス/.test(route.input)) continue;
    if (characterId === 'dee-jay' && route.input.endsWith('強ソバット')) continue;
    const key = `${route.input}|${route.condition ?? ''}`;
    const previous = result.get(key);
    if (previous && (previous.advantage !== route.advantage || previous.maxAdvantage !== route.maxAdvantage)) {
      throw new Error(`${route.input} 的来源给出了不同击倒帧`);
    }
    if (!previous || previous.approximate && !route.approximate) result.set(key, route);
  }
  return [...result.values()];
}

async function readCharacter(id: string, slug: string, battlePatch: string) {
  const url = new URL(`fighters/${slug}/combo`, LAB_URL).href;
  const html = await fetchPage(url);
  const sourceDate = readLabVersion(html);
  const character = SF6_CHARACTERS.find(item => item.id === id);
  const $ = load(html);
  const nameJp = character?.nameJp ?? $('h1').first().text().trim().split(/\s/)[0];
  const name = character?.name ?? slug[0].toUpperCase() + slug.slice(1);
  let routes: ComboKnockdownRoute[] = [];
  if (sourceDate && (sourceDate >= battlePatch || sourceDate >= YEAR_FOUR_PATCH && battlePatch <= REVIEWED_PATCH)) {
    routes = readLabCombos(html, url);
  }
  // These additional sources were checked against the October battle changes.
  // On a newer patch only guides identifying that patch or a later one can take over.
  if (battlePatch <= REVIEWED_PATCH) {
    const verifiedSource = verifiedSources[id];
    if (verifiedSource) {
      const article = await fetchPage(verifiedSource);
      const verified = id === 'arjun' ? readArjunCombos(article, verifiedSource) : readVerifiedRoutes(id, article, verifiedSource);
      routes = [...verified, ...routes];
    }
    if (groundedSources.has(id)) {
      const frameSource = `https://shoryu.site/character/${id}`;
      routes.push(...readGroundedRoutes(id, html, url, await fetchPage(frameSource), frameSource));
    }
  }
  routes = deduplicate(routes, id);
  if (!routes.length) {
    throw new Error(`没有适用于 ${battlePatch} 的完整连段击倒数据（攻略版本 ${sourceDate ?? '未标明'}）`);
  }
  return { name, nameJp, routes };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some(arg => arg !== '--check')) {
    throw new Error('用法: pnpm data:combo-knockdowns [--check]');
  }
  const [rosterHtml, historyHtml] = await Promise.all([fetchPage(LAB_URL), fetchPage(PATCH_HISTORY_URL)]);
  const roster = readLabRoster(rosterHtml);
  const battlePatch = readLatestBattlePatch(historyHtml);
  const previous = await readFile(output, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  const previousData = previous ? JSON.parse(previous) as ComboKnockdownData : undefined;
  if (previousData && previousData.battlePatch > battlePatch) {
    throw new Error(`来源补丁 ${battlePatch} 早于已保存的 ${previousData.battlePatch}，保留上次数据`);
  }
  const expectedIds = new Set([...SF6_CHARACTERS.map(character => character.id), 'yasmine',
    ...Object.keys(previousData?.characters ?? {})]);
  const missing = [...expectedIds].filter(id => !roster.some(entry => entry.id === id));
  if (missing.length) throw new Error(`来源名册缺少 ${missing.join(', ')}`);

  const characters: ComboKnockdownData['characters'] = {};
  const failures: string[] = [];
  for (let index = 0; index < roster.length; index += 4) {
    const batch = roster.slice(index, index + 4);
    const results = await Promise.allSettled(batch.map(({ id, slug }) => readCharacter(id, slug, battlePatch)));
    for (const [offset, result] of results.entries()) {
      const { id } = batch[offset];
      if (result.status === 'fulfilled') characters[id] = result.value;
      else failures.push(`${id}: ${String(result.reason)}`);
    }
  }
  if (failures.length) throw new Error(`连段击倒数据更新中止，保留上次数据\n${failures.join('\n')}`);

  const data: ComboKnockdownData = {
    battlePatch,
    battlePatchSource: new URL(`updates/${battlePatch}/`, PATCH_HISTORY_URL).href,
    characters,
  };
  const contents = JSON.stringify(data, null, 2) + '\n';
  console.log(Object.entries(characters).map(([id, { routes }]) => `${id}=${routes.length}`).join('  '));
  const count = Object.values(characters).reduce((sum, character) => sum + character.routes.length, 0);
  console.log(`${battlePatch} · ${Object.keys(characters).length} 名角色 · ${count} 条连段击倒数据`);
  if (contents === previous) {
    console.log('数据已是最新');
  } else if (args.includes('--check')) {
    console.log('来源校验通过，有可更新数据');
  } else {
    await mkdir(dirname(output), { recursive: true });
    const temporary = `${output}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, contents, { flag: 'wx' });
      await rename(temporary, output);
    } finally {
      await rm(temporary, { force: true });
    }
    console.log('已更新 src/data/combo-knockdowns.json');
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
