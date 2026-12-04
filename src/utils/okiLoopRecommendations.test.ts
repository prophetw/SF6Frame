import { describe, expect, it } from 'vitest';
import ryu from '../data/characters/ryu.json';
import type { ComboGuide, FrameData, PracticeCombo } from '../types';
import { getOkiLoopRecommendations, getOkiMoveResources } from './okiLoopRecommendations';

const { moves } = ryu as FrameData;
const low = moves.find(move => move.input === '2LK')!;

describe('meterless oki recommendations', () => {
  it.each(['236PP', '[4]6PP', '214LP~6PP', 'OD 236P', '236236P', 'DI'])('detects meter in %s', input => {
    expect(getOkiMoveResources({ ...low, input }).length).toBeGreaterThan(0);
  });

  it.each(['2LK', '214[LP]', 'KK~LK'])('allows regular commands such as %s', input => {
    expect(getOkiMoveResources({ ...low, input })).toEqual([]);
  });

  it('recognizes the Denjin charge and OD cost of D.214PP', () => {
    const charged = moves.find(move => move.input === 'D.214PP')!;
    expect(getOkiMoveResources(charged)).toEqual(['denjin', 'drive']);
  });

  it.each(['DRC', '236PP', 'SA1', 'D.214HP', 'D.214PP'])('filters %s out of both hit confirms and punishes', action => {
    const combo = (input: string): PracticeCombo => ({ input, difficulty: '入门', when: '贴身命中' });
    const guide: ComboGuide = {
      sources: [],
      normal: [combo(`2LK → ${action} → 623HP`), combo('2LK → 2LP → 5LP → 623HP')],
      punish: [combo(`5MP → ${action} → 623HP`), combo('5MP → 5HP → 623HP')],
      rush: [combo('裸 DR → 5MP → 623HP')],
      pressure: [],
    };
    const { recommendations } = getOkiLoopRecommendations({
      characterId: 'ryu', moves, guide, position: 'midscreen', midscreenMode: 'meterless',
      currentKnockdown: null, wakeupFrame: 38,
      strikes: [{ move: low, setup: '前冲 → 2LK', driveRush: false, cornerOnly: false, hitFrame: 38, meatyBonus: 0, onBlock: -3 }],
      bait: { setup: '前冲 → 按住后防御', cornerOnly: false },
    });
    expect(recommendations.find(card => card.kind === 'checkMash')?.primary?.followUp?.continuation).toBe('2LP → 5LP → 623HP');
    expect(recommendations.find(card => card.kind === 'baitReversal')?.primary?.followUp?.combo?.input).toBe('5MP → 5HP → 623HP');
  });
});
