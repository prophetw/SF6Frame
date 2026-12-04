import { describe, expect, it } from 'vitest';
import { SF6_CHARACTERS } from '../src/types';
import data from '../src/data/combo-knockdowns.json';
import { readLabCombos, readLatestBattlePatch } from './combo-knockdown-sources';

const section = (contents: string) => `
  <section class="sourceGuideSection" id="basic">
    <header><h2>まず覚える基本コンボ</h2></header><article><div>${contents}</div></article>
  </section>`;
const source = 'https://sf6-lab.net/fighters/ryu/combo';

describe('连段击倒抓取', () => {
  it('保留分行连段和击倒帧区间，排除前冲后的帧数', () => {
    const html = section(`
      <p class="sourceRoute">屈中K
        ＞キャンセルラッシュ
        ＞屈強P
        ＞強波掌撃
        ＞中竜巻
        ┗約+27～28F
        ┗前ステ+8
      </p><p class="sourceRoute">立ち中P＞屈中P＞中竜巻
        ┗前ステ+4
      </p>`);
    expect(readLabCombos(html, source)).toEqual([{
      input: '2MK → DRC → 2HP → 強波掌撃 → 中竜巻',
      advantage: 27,
      maxAdvantage: 28,
      approximate: true,
      source: `${source}#basic`,
    }]);
  });

  it('跟随结构化连段的续段，排除打击被防后的优势', () => {
    const html = section(`
      <div class="sourceRouteCard">
        <div class="sourceRouteLine"><small>コンボ</small><span>立ち中P</span></div>
        <div class="sourceRouteLine"><small>補足</small><span>＞屈中P＞強昇龍拳</span></div>
        <div class="sourceRouteLine"><small>有利フレーム</small><span>＋37</span></div>
        <div class="sourceRouteLine"><small>起き攻め</small><span>ガードで+3F</span></div>
      </div>`);
    expect(readLabCombos(html, source)).toEqual([{
      input: '5MP → 2MP → 強昇龍拳', advantage: 37, source: `${source}#basic`,
    }]);
  });

  it('从对战更新链接取最新日期并拒绝无法确认的版本', () => {
    expect(readLatestBattlePatch(`
      <main>
        <a href="/en/topics/sf6/updates/2026-10-13/"><time datetime="2026-10-13"></time></a>
        <a href="/en/topics/sf6/updates/2027-01-26/"><time datetime="2027-01-26"></time></a>
      </main>`)).toBe('2027-01-26');
    expect(() => readLatestBattlePatch('<main>Unavailable</main>')).toThrow('无法确认');
  });

  it('为项目角色和 Yasmine 生成带来源的完整路线', () => {
    for (const id of [...SF6_CHARACTERS.map(character => character.id), 'yasmine']) {
      const character = data.characters[id as keyof typeof data.characters];
      expect(character?.routes.length).toBeGreaterThan(0);
      for (const route of character.routes) {
        expect(route.input).toContain(' → ');
        expect(route.advantage).toBeGreaterThan(0);
        expect(new URL(route.source).protocol).toBe('https:');
      }
    }
  });
});
