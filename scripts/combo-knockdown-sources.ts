import { load } from 'cheerio';
import type { ComboKnockdownRoute } from '../src/types';

export const LAB_URL = 'https://sf6-lab.net/';
export const PATCH_HISTORY_URL = 'https://update-tracker.org/en/topics/sf6/';
export const YEAR_FOUR_PATCH = '2026-08-03';
export const REVIEWED_PATCH = '2026-10-13';

const labIds: Record<string, string> = {
  chunli: 'chun-li', deejay: 'dee-jay', ehonda: 'honda', cviper: 'c-viper',
  gouki_akuma: 'akuma', vega_mbison: 'mbison',
};

export function readLabRoster(html: string) {
  const $ = load(html);
  const slugs = new Set<string>();
  for (const link of $('a[href^="/fighters/"]')) {
    const match = $(link).attr('href')?.match(/^\/fighters\/([\w-]+)\/?$/);
    if (match) slugs.add(match[1]);
  }
  return [...slugs].map(slug => ({ id: labIds[slug] ?? slug, slug }));
}

export function readLatestBattlePatch(html: string): string {
  const $ = load(html);
  const patches = $('main a[href*="/updates/"] time[datetime]').map((_, el) => $(el).attr('datetime')).get()
    .filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date));
  const latest = patches.sort().at(-1);
  if (!latest || latest < REVIEWED_PATCH) throw new Error('无法确认最新对战补丁');
  return latest;
}

export function normalizeCombo(input: string): string {
  const buttons: Record<string, string> = { 弱: 'L', 中: 'M', 強: 'H', 大: 'H', 小: 'L' };
  const directions: Record<string, string> = {
    '立ち': '5', '立': '5', '屈': '2', 'しゃがみ': '2', 'ジャンプ': 'j.', J: 'j.',
    '後ろ': '4', '←+': '4', '↓+': '2', '→+': '6',
  };
  return input.normalize('NFKC').replace(/[〜～]/g, '~')
    .replace(/([←↓→])\s*\+\s*/g, '$1+')
    .replace(/(キャンセル(?:ドライブ)?ラッシュ|キャンセルDR|\bCDR\b|Cラッシュ)/g, 'DRC')
    .replace(/生(?:ドライブ)?ラッシュ|パリィラッシュ/g, '裸DR')
    .replace(/\b(DRC|DR)\s+(?=[1-9][弱中強大小][PK])/g, '$1 → ')
    .replace(/立ち中P[ーｰ‐-]大(?:強)?P/g, '5MP~HP')
    .replace(/(しゃがみ|ジャンプ|立ち|後ろ|[←↓→]\+|[立屈J1-9])([弱中強大小])([PK])/g,
      (_, dir, strength, button) => (directions[dir] ?? dir) + buttons[strength] + button)
    .replace(/([弱中強大小])([PK])/g, (_, strength, button) => '5' + buttons[strength] + button)
    .replace(/パニ(?:ッシュ)?カン(?:ター)?/g, ' PC')
    .replace(/(?:\s*\n\s*)+/g, ' ')
    .replace(/\s*(?:>|→(?!\+))\s*/g, ' → ')
    .replace(/\s+/g, ' ').trim();
}

function isFullCombo(input: string): boolean {
  const steps = input.split(' → ');
  return steps.length >= 2
    && /^(?:[1-9][LMH][PK]|j\.|DRC?\b|裸DR|DI|SA[123]|垂直|前ジャンプ|飛び)/i.test(steps[0])
    && steps.every(step => step && !/^(?:[+\-]\d|約|残り|投げor|打撃or|起き攻め)/.test(step))
    && !/(?:空振り|シミー|フレーム消費|詐欺飛び|\.\.\.|…|\bKO\b)/.test(input)
    && !/(?:前ステ|設置|バクステ|前歩き)$/.test(steps.at(-1) ?? '');
}

const enderAliases: Record<string, string> = {
  強鞭: '強蛇頭鞭', ODダブラリ: 'ODダブルラリアット',
  強ジャック: '強ジャックナイフ', 中ライノ: '中ライノホーン', 弱スピン: '弱スピンサイズ',
  強ライジング: '強ライジングタックル', 弱ディマ派生: '弱ディマカイルス → 6P派生',
  中ディマ派生: '中ディマカイルス → 6P派生', 百貫: '強百貫', 中バーン: '中バーンナックル',
};

function readAdvantage(note: string, direct = false, input = ''): Pick<ComboKnockdownRoute, 'advantage' | 'approximate' | 'maxAdvantage'> | undefined {
  const value = note.normalize('NFKC').trim().replace(/^[・┗]\s*/, '')
    .replace(/のダウン状況になるルートあり$|になる代表ルート$/, '')
    .replace(/後は(?:当たり方|状況)により/, '後:');
  const suffix = '(約)?\\s*\\+(\\d{1,3})F?(?:\\s*[~〜～]\\s*\\+?(\\d{1,3})F?)?\\s*(前後|付近)?';
  // Only accept a standalone value or text that explicitly describes the ender.
  const prefix = '(?:締め後|締め|〆後|ダウン有利|ダウン後|有利フレーム|有利F|硬直差|現在は|現行版|実戦ルートで|最後は)';
  const plain = value.match(new RegExp(`^(?:${prefix}\\s*[:：]?\\s*)?${suffix}(?:起き攻めへ)?$`));
  const named = input && value.match(/^([^+:\s]{2,24}?)\s*(?=約?\+|:)(?::\s*)?(.+)$/);
  let labeled: RegExpMatchArray | null = null;
  if (named) {
    const name = named[1].replace(/(?:地上|空中)?ヒット(?:後)?$|(?:締め|〆)?後$|(?:締め|〆)$/, '');
    const canonical = enderAliases[name] ?? name;
    const last = input.split(' → ').at(-1) ?? '';
    if (canonical.length >= 2 && (input.endsWith(canonical)
      || last.replace(/サイコ|ヨガ|武神/g, '').includes(canonical)
      || last.includes(canonical))) {
      labeled = named[2].match(new RegExp(`^${suffix}(?:起き攻めへ)?$`));
    }
  }
  const contact = direct || /空中ヒットで/.test(value)
    ? value.match(new RegExp(`^(?:地上ヒット|空中ヒット)(?:で)?\\s*${suffix}$`))
    : undefined;
  const match = plain ?? labeled ?? contact;
  if (!match) return;
  const advantage = Number(match[2]);
  const maxAdvantage = match[3] ? Number(match[3]) : undefined;
  if (advantage <= 0 || (maxAdvantage !== undefined && maxAdvantage <= advantage)) return;
  return {
    advantage,
    ...(maxAdvantage !== undefined ? { maxAdvantage } : {}),
    ...(match[1] || match[4] ? { approximate: true } : {}),
  };
}

export function readLabCombos(html: string, url: string): ComboKnockdownRoute[] {
  const $ = load(html);
  const routes: ComboKnockdownRoute[] = [];
  const sections = $('.sourceGuideSection').filter((_, section) =>
    /基本|追加で覚えたいコンボ|締め別.*有利/.test($(section).children('header').find('h2').text()));

  for (const section of sections) {
    const source = new URL(`#${$(section).attr('id')}`, url).href;
    for (const article of $(section).find('article')) {
      function add(raw: string, note: string, direct = false, context = '') {
        const input = normalizeCombo(raw);
        const result = readAdvantage(note, direct, input);
        if (!result || !isFullCombo(input)) return;
        const scene = $(article).children('h3').text();
        const conditions: string[] = [];
        if (/端背負い/.test(scene)) conditions.push('背靠版边');
        else if (/画面端|^端|端D|壁やられ|壁ドン/.test(scene + raw + context)) conditions.push('版边');
        if (/空中ヒット/.test(note)) conditions.push('空中命中');
        if (/地上ヒット/.test(note)) conditions.push('地面命中');
        if (/バヤニ時/.test(scene)) conditions.push('Bayani 状态');
        const level = context.normalize('NFKC').match(/Lv\s*(\d+)(以上)?/i);
        if (level && url.includes('/jamie/')) conditions.push(`酒量${level[2] ? '≥' : ' '}${level[1]}`);
        const [starter, ...followUp] = input.split(' → ');
        const starters = starter.split(/\s+(?:\/|or)\s+/).map(part => part.trim());
        const inputs = starters.every(part => /^[1-9][LMH][PK]$/.test(part))
          ? starters.map(part => [part, ...followUp].join(' → '))
          : [input];
        for (const routeInput of inputs) {
          routes.push({ input: routeInput, ...result, ...(conditions.length ? { condition: conditions.join('，') } : {}), source });
        }
      }

      for (const card of $(article).find('.sourceRouteCard')) {
        let raw = '';
        for (const line of $(card).children('.sourceRouteLine')) {
          const label = $(line).children('small').text().trim();
          const value = $(line).children('span').text().trim();
          if (label === 'コンボ') raw = value;
          else if (label === '補足' && /^[＞>→]/.test(value)) {
            const afterArrow = value.slice(1).trim();
            if (readAdvantage(afterArrow)) add(raw, afterArrow);
            else raw += value;
          }
          else if (label === '有利フレーム' || label === '補足') {
            for (const note of value.split('\n')) add(raw, note, label === '有利フレーム');
          }
        }
      }
      for (const block of $(article).find('p.sourceRoute')) {
        const lines = $(block).text().trim().split('\n').map(line => line.trim()).filter(Boolean);
        const firstRouteLine = lines.findIndex(line => /[＞>→]/.test(line) && !/^[┗・]/.test(line));
        if (firstRouteLine < 0) continue;
        let start = firstRouteLine;
        if (/^[＞>→]/.test(lines[start]) && start > 0) start--;
        const follows = lines.slice(start + 1);
        const nextLabel = follows.findIndex(line => /^[┗・]/.test(line));
        const end = nextLabel < 0 ? lines.length : start + 1 + nextLabel;
        const raw = lines.slice(start, end).join(' ');
        const input = normalizeCombo(raw);
        const next = $(block).next('p');
        const nextText = next.text().trim();
        const detail = !next.hasClass('sourceRoute') || /^[┗・]/.test(nextText) ? nextText.split('\n') : [];
        const notes = [...lines.slice(end), ...detail];
        const note = notes.find(line => readAdvantage(line, false, input));
        const context = lines.slice(0, start).join(' ');
        if (note) add(raw, note, false, context);
        else if (detail.some(line => /ハードダウン/.test(line))) {
          const hardKnockdown = detail.find(line => /ヒット後\s*\+\d+F/.test(line.normalize('NFKC')));
          if (hardKnockdown) add(raw, hardKnockdown.replace('ヒット後', 'ダウン後'), false, context);
        }
      }
    }
  }
  return routes;
}

export function readLabVersion(html: string): string | undefined {
  const $ = load(html);
  const versionSections = $('.sourceGuideSection').filter((_, el) =>
    /現行|対象|重要変更/.test($(el).children('header').find('h2').text()));
  const dates = versionSections.map((_, el) => {
    const text = $(el).text().normalize('NFKC');
    return [...text.matchAll(/(20\d{2})(?:年|[-/.])(\d{1,2})(?:月|[-/.])(\d{1,2})(?:日|\b)/g)]
      .map(([, year, month, day]) => `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`);
  }).get();
  if (dates.length) return dates.sort().at(-1);
  // Some guides name Year 4 without repeating the first balance update's date.
  if ($('title').text().includes('Year4')) return YEAR_FOUR_PATCH;
}

export function readArjunCombos(html: string, source: string): ComboKnockdownRoute[] {
  const $ = load(html);
  return $('table').filter((_, table) =>
    $(table).find('th').map((_, th) => $(th).text()).get().join('|') === '#|レシピ|ダメージ・状況')
    .find('tbody tr').map((_, row) => {
      const [, recipe = '', result = ''] = $(row).children('td').map((_, el) => $(el).text().normalize('NFKC')).get();
      const match = result.match(/^\d+\/\+(\d{2})F(?:。|$)/);
      if (!match || /へキャンセル|から継続|各種/.test(recipe)) return null;
      const input = normalizeCombo(recipe.replace(/^ドライブラッシュ\s+/, '裸DR → ')
        .replace(' > ドライブラッシュ > ', ' > 裸DR > '));
      if (!isFullCombo(input)) return null;
      return {
        input, advantage: Number(match[1]), source,
        ...(result.includes('画面端用') ? { condition: '版边' } : {}),
      };
    }).get();
}

export function readVerifiedRoutes(id: string, html: string, source: string): ComboKnockdownRoute[] {
  const $ = load(html);
  const selectors = {
    ryu: {
      input: '2MK → DRC → 2HP → 214HP → 214MK',
      condition: '无电刃，重波掌击浮空后用中龙卷追击',
      match: /↓\+中K > →→ > ↓\+強P > 強 波掌撃 > 中 竜巻旋風脚.+空中で当たったときは \+(\d+)F/,
    },
    cammy: {
      input: '2LK → 2LP → 2LP → 236MK',
      condition: '中螺旋箭地面命中',
      match: /↓\+弱K > ↓\+弱P > ↓\+弱P > ↓↘→\+中K。.+中 スパイラルアローで締めると \+(\d+)F/,
    },
    mai: {
      input: '5LK~LK~LK → j.214P',
      condition: '无焰强化，飞燕连脚取消后接鼯鼠之舞',
      match: /^飛燕連脚 > ムササビの舞\(\+(\d+)F\)から詐欺飛び/,
    },
  } as const;
  const recipe = selectors[id as keyof typeof selectors];
  if (!recipe) return [];
  const values = new Set($('li').map((_, el) =>
    $(el).text().normalize('NFKC').replace(/\s+/g, ' ').trim().match(recipe.match)?.[1]).get());
  if (values.size !== 1) throw new Error(`${id} 的连段数值无法定位或出现冲突`);
  const routes: ComboKnockdownRoute[] = [{ input: recipe.input, condition: recipe.condition, advantage: Number([...values][0]), source }];
  if (id === 'mai') {
    const variant = $('li').map((_, el) => $(el).text().normalize('NFKC')
      .match(/^飛燕連脚 > ムササビの舞\(\+\d+F\)から詐欺飛び.+焔ストックがある強化版のムササビの舞で締めると \+(\d+)F/)?.[1]).get();
    if (variant.length) routes.push({
      input: recipe.input, advantage: Number(variant[0]), condition: '消耗一格焰强化鼯鼠之舞', source,
    });
    const comboTable = $('table').filter((_, el) =>
      $(el).find('th').map((_, th) => $(th).text()).get().join('|') === 'レシピ|ダメージ|コンボ後|焔');
    for (const row of comboTable.find('tbody tr')) {
      const [raw = '', , frames = '', flame] = $(row).children('td').map((_, el) => $(el).text()).get();
      const match = frames.match(/^\+(\d+)F$/);
      if (!match || flame !== '[焔なし]' || !raw.startsWith('しゃがみ中K')) continue;
      const input = normalizeCombo(raw.replace(/（→ SA3）$/, '').replace('星孔雀（1段目）', '4HK(1)')
        .replace(' → ドライブラッシュ → ', ' → DRC → ').replace('強 龍炎舞', '214HP')
        .replace('弱 必殺忍蜂', '236LK').replace('飛燕連脚 → ムササビの舞', '5LK~LK~LK → j.214P'));
      if (isFullCombo(input)) routes.push({ input, advantage: Number(match[1]), condition: '无焰强化', source });
    }
    const low = $('table').filter((_, el) =>
      $(el).find('th').map((_, th) => $(th).text()).get().join('|') === '有利フレーム|締め技')
      .find('tbody tr').map((_, row) => {
        const [frames, input] = $(row).children('td').map((_, el) => $(el).text()).get();
        return input === 'しゃがみ中K → 弱 必殺忍蜂' ? frames.match(/^\+(\d+)F$/)?.[1] : undefined;
      }).get();
    if (new Set(low).size === 1) routes.push({
      input: '2MK → 236LK', advantage: Number(low[0]), condition: '无焰强化，地面命中', source,
    });
  }
  return routes;
}

// These recipes have a documented grounded ender. Read both references so a changed
// recipe or ambiguous frame entry cannot silently generate a new value.
const groundRecipes: Record<string, { sourceEnder: string; input: string; starts: string[] }> = {
  blanka: { sourceEnder: '強電撃', input: '214P', starts: ['5LK → 2LP', '4MK → 5MK'] },
  guile: { sourceEnder: '強サマー', input: '[2]8HK', starts: ['2LK → 2LP', '5MP → 2MP', '2MP'] },
  ingrid: { sourceEnder: '中サンライズ', input: '236MK', starts: ['2LK → 5LP → 5LK', '5MP → 5MK', '2MP → 5LK'] },
  jp: { sourceEnder: '弱ストリボーグ', input: '236LP', starts: ['2MP → 5LK'] },
  juri: { sourceEnder: '中風破刃', input: '214MK', starts: ['5MP → 2MP', '2MK → DRC → 5MP → 2MP', 'j.HP → 5MP → 2MP'] },
  manon: { sourceEnder: '中ランヴェルセ', input: '236MP', starts: ['5MP → DRC → 2MP → 4HP', '5MK → DRC → 2MP → 4HP', 'DR → 2MP → 4HP'] },
};

export function readGroundedRoutes(id: string, labHtml: string, labUrl: string, frameHtml: string, frameUrl: string): ComboKnockdownRoute[] {
  const recipe = groundRecipes[id];
  if (!recipe) return [];
  const $ = load(frameHtml);
  const onHit = $('article').filter((_, article) =>
    $(article).find('header > div').first().text().trim() === recipe.input)
    .find('dt').filter((_, term) => $(term).text() === 'On hit').next('dd').text().trim();
  const value = onHit.match(/^H?KD \+(\d+)$/);
  if (!value) throw new Error(`找不到 ${id} ${recipe.input} 无歧义的地面击倒帧`);

  const lab = load(labHtml);
  const result: ComboKnockdownRoute[] = [];
  for (const start of recipe.starts) {
    const match = lab('.sourceGuideSection .sourceRoute').filter((_, el) =>
      normalizeCombo(lab(el).text()) === `${start} → ${recipe.sourceEnder}`).first();
    if (!match.length) continue;
    result.push({
      input: `${start} → ${recipe.input}`,
      advantage: Number(value[1]),
      condition: id === 'manon' ? '中曼舞成功接打击投' : '收尾首帧打中地面目标，完整命中',
      source: frameUrl,
      routeSource: new URL(`#${match.closest('.sourceGuideSection').attr('id')}`, labUrl).href,
    });
  }
  return result;
}
