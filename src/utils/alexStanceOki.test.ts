import { describe, expect, it } from 'vitest';
import alexData from '../data/characters/alex.json';
import type { FrameData } from '../types';
import {
  ALEX_PROWLER_DASH_FRAMES,
  ALEX_PROWLER_ENTRY_FRAMES,
  ALEX_PROWLER_EXIT_FRAMES,
  buildAlexStancePrefixes,
  doesAlexStanceMoveStayInStance,
  getAlexStanceEntryGuide,
  getAlexStanceFollowUpMoves,
  getAlexStanceNormalThrow,
  resolveAlexDashCancelOptions,
} from './alexStanceOki';
import { getOkiKnockdownPresets } from './okiPressure';
import { getOkiLoopRecommendations, getOkiMoveResources } from './okiLoopRecommendations';

const alex = alexData as FrameData;

describe('Alex Prowler Stance knockdown presets and entry guide', () => {
  it('extracts all Prowler Stance cancel knockdown presets from alex.json', () => {
    const presets = alex.moves.flatMap(getOkiKnockdownPresets);
    const stancePresets = presets.filter(preset => preset.inStance);

    expect(stancePresets.map(p => [p.input, p.advantages[0]])).toEqual([
      ['5[HK] → 2PP', 42],
      ['2HK → 2PP', 24],
      ['2HK → 2PP', 39],
      ['5MP~HP → 2PP', 24],
      ['2LK~2HK → 2PP', 17],
      ['2PP~HK', 29],
      ['2PP~HK~HK', 25],
      ['236MP → 2PP', 46],
      ['236PP → 2PP', 37],
    ]);

    // PC Flying Suplex exits stance and should not be marked inStance.
    const pcSweep = presets.find(p => p.input === '2PP~HK' && p.advantages[0] === 18);
    expect(pcSweep).toBeDefined();
    expect(pcSweep?.inStance).toBeUndefined();
  });

  it('builds a sorted "怎么进构" entry guide covering cancel and stay routes', () => {
    const guide = getAlexStanceEntryGuide(alex.moves);
    expect(guide[0]).toMatchObject({
      presetInput: '236MP → 2PP',
      baseFrames: '+39F',
      stanceFrames: 46,
      category: 'cancel',
    });
    expect(guide.some(item => item.presetInput === '2PP~HK' && item.category === 'stay')).toBe(true);
    expect(guide.some(item => item.presetInput === '2HK → 2PP' && item.stanceFrames === 39 && item.command === '2HK (PC) 命中按 2PP')).toBe(true);
  });
});

describe('Alex Prowler Stance follow-ups and dash cancels', () => {
  const stanceMoves = getAlexStanceFollowUpMoves(alex.moves);

  it('expands 2PP~6P into LP/MP/HP and normalizes in-stance throw startups', () => {
    const elbowLp = stanceMoves.find(m => m.input === '2PP~6LP');
    const elbowMp = stanceMoves.find(m => m.input === '2PP~6MP');
    const elbowHp = stanceMoves.find(m => m.input === '2PP~6HP');
    expect([elbowLp?.startup, elbowMp?.startup, elbowHp?.startup]).toEqual(['12', '15', '18']);

    const chargedLariat = stanceMoves.find(m => m.input === '2PP~[HP]');
    expect(chargedLariat?.name).toBe('2PP~[HP]');
    expect(chargedLariat?.startup).toBe('21');

    const stanceThrow = getAlexStanceNormalThrow(alex.moves);
    expect(stanceThrow?.input).toBe('2PP~LPLK');
    expect(stanceThrow?.startup).toBe('5');

    const stanceCmdThrow = stanceMoves.find(m => m.input === '2PP~2LPLK');
    expect(stanceCmdThrow?.startup).toBe('21');
    expect(stanceCmdThrow?.recovery).toBe('32');
  });

  it('marks only 2PP~LP and 2PP~HK as staying in stance after recovery', () => {
    expect(doesAlexStanceMoveStayInStance({ input: '2PP~LP' })).toBe(true);
    expect(doesAlexStanceMoveStayInStance({ input: '2PP~HK' })).toBe(true);
    expect(doesAlexStanceMoveStayInStance({ input: '2PP~HP' })).toBe(false);
    expect(doesAlexStanceMoveStayInStance({ input: '2PP~[HP]' })).toBe(false);
    expect(doesAlexStanceMoveStayInStance({ input: '2PP~6HP' })).toBe(false);
  });

  it('resolves exact 2PP~6 cancel frames with 20F earliest cancel and manual delay labeling', () => {
    // 236MP → 2PP (+46F): wakeup = 47F, window = 47..49F vs 4F reversal
    // Earliest buffered cancel is 20F (41..43F whiffs early); 25F (+5F delay) hits 46..48F; 28F (+8F delay) hits 49..51F.
    const on46ChargedHp = resolveAlexDashCancelOptions({
      move: { input: '2PP~[HP]' },
      baseFrames: 0,
      startup: 21,
      activeDisplayStartOffset: 0,
      activeDisplayLength: 3,
      oppWindowStart: 47,
      oppWindowEnd: 49,
    });
    expect(on46ChargedHp).toEqual([
      { dashFrames: 20, labelSuffix: '(最速20F取消)', notationSuffix: '(最速20F取消)', manualTiming: false },
      { dashFrames: 25, labelSuffix: '(延迟+5F·第25F取消)', notationSuffix: '(延迟+5F·第25F取消)', manualTiming: true },
      { dashFrames: ALEX_PROWLER_DASH_FRAMES, labelSuffix: '(跑满28F·晚按+8F)', notationSuffix: '(跑满28F·晚按+8F)', manualTiming: true },
    ]);

    // 236MP → 2PP (+46F): 2PP~6 earliest cancel 18F -> 2PP~MK (30F) = 48~49F (zero manual delay!)
    const on46Stampede = resolveAlexDashCancelOptions({
      move: { input: '2PP~MK' },
      baseFrames: 0,
      startup: 30,
      activeDisplayStartOffset: 0,
      activeDisplayLength: 2,
      oppWindowStart: 47,
      oppWindowEnd: 49,
    });
    expect(on46Stampede[0]).toMatchObject({ dashFrames: 18, manualTiming: false });

    // 5[HK] → 2PP (+42F): wakeup = 43F -> 2PP~6 earliest buffered cancel 20F + 2PP~[HP] (21F) = 41~43F (hits 43F on 3rd active frame!)
    const on42ChargedHp = resolveAlexDashCancelOptions({
      move: { input: '2PP~[HP]' },
      baseFrames: 0,
      startup: 21,
      activeDisplayStartOffset: 0,
      activeDisplayLength: 3,
      oppWindowStart: 43,
      oppWindowEnd: 45,
    });
    expect(on42ChargedHp[0]).toMatchObject({ dashFrames: 20, manualTiming: false });
  });

  it('generates in-stance prefixes including 2PP~6 and 2PP~8 exit, and raw 2PP prefixes outside stance', () => {
    const inStancePrefixes = buildAlexStancePrefixes({
      inStance: true,
      knockdownAdv: 46,
      forwardDash: alex.stats.forwardDash,
      stanceMoves,
      normalFrameKills: [],
    });
    expect(inStancePrefixes.some(p => p.input === '2PP~6' && p.frames === ALEX_PROWLER_DASH_FRAMES && p.resultMode === 'stance')).toBe(true);
    expect(inStancePrefixes.some(p => p.input === '2PP~8' && p.frames === ALEX_PROWLER_EXIT_FRAMES && p.resultMode === 'normal')).toBe(true);
    expect(inStancePrefixes.some(p => p.input === '2PP~LP' && p.frames === 15 && p.resultMode === 'stance')).toBe(true);

    const rawEntryPrefixes = buildAlexStancePrefixes({
      inStance: false,
      knockdownAdv: 39,
      forwardDash: alex.stats.forwardDash,
      stanceMoves,
      normalFrameKills: [],
    });
    expect(rawEntryPrefixes.some(p => p.input === '2PP' && p.frames === ALEX_PROWLER_ENTRY_FRAMES && p.resultMode === 'stance')).toBe(true);
  });
});

describe('Alex Prowler Stance Oki loop recommendations and meterless detection', () => {
  it('treats 2PP stance inputs as meterless while keeping 236PP / 63214PP as Drive-consuming', () => {
    const stanceMoves = getAlexStanceFollowUpMoves(alex.moves);
    for (const input of ['2PP~LP', '2PP~HP', '2PP~[HP]', '2PP~6HP', '2PP~MK', '2PP~LPLK']) {
      const move = stanceMoves.find(m => m.input === input)!;
      expect(getOkiMoveResources(move)).toEqual([]);
    }
    const odChop = alex.moves.find(m => m.input === '236PP')!;
    const odBomb = alex.moves.find(m => m.input === '63214PP')!;
    expect(getOkiMoveResources(odChop)).toEqual(['drive']);
    expect(getOkiMoveResources(odBomb)).toEqual(['drive']);
  });

  it('recommends meterless stance check-mash and respects inability to block without 2PP~8', () => {
    const stanceMoves = getAlexStanceFollowUpMoves(alex.moves);
    const elbowHp = stanceMoves.find(m => m.input === '2PP~6HP')!;
    const chargedHp = stanceMoves.find(m => m.input === '2PP~[HP]')!;
    const stanceThrow = getAlexStanceNormalThrow(alex.moves)!;

    const { recommendations } = getOkiLoopRecommendations({
      characterId: 'alex',
      moves: alex.moves,
      guide: null,
      position: 'midscreen',
      mode: 'meterless',
      currentKnockdown: null,
      wakeupFrame: 47,
      throwMove: stanceThrow,
      allowStandingGuardBait: false,
      strikes: [
        {
          move: chargedHp,
          setup: '2PP~6 → 2PP~[HP]',
          prefixInput: '2PP~6',
          driveRush: false,
          cornerOnly: false,
          hitFrame: 49,
          meatyBonus: 0,
          onBlock: 5,
        },
        {
          move: elbowHp,
          setup: '2PP~6 → 2PP~6HP',
          prefixInput: '2PP~6',
          driveRush: false,
          cornerOnly: false,
          hitFrame: 47,
          meatyBonus: 1,
          onBlock: 0,
        },
      ],
      baits: [],
    });

    expect(recommendations.find(c => c.kind === 'checkMash')?.primary?.setup).toBe('2PP~6 → 2PP~[HP]');
    expect(recommendations.find(c => c.kind === 'checkMash')?.primary?.resources).toEqual([]);
    expect(recommendations.find(c => c.kind === 'baitReversal')?.primary).toBeUndefined();
  });

  it('resolves direct knockdown enders on cloned stance moves and per-route throw enders', () => {
    const stanceMoves = getAlexStanceFollowUpMoves(alex.moves);
    const stampede = stanceMoves.find(m => m.input === '2PP~MK')!;
    const stanceJab = stanceMoves.find(m => m.input === '2PP~LP')!;
    const normal4mk = alex.moves.find(m => m.input === '4MK')!;
    const normalThrow = alex.moves.find(m => m.input === 'LPLK')!;
    const stanceThrow = getAlexStanceNormalThrow(alex.moves)!;

    const { recommendations } = getOkiLoopRecommendations({
      characterId: 'alex',
      moves: alex.moves,
      guide: null,
      position: 'corner',
      mode: 'meterless',
      currentKnockdown: null,
      wakeupFrame: 47,
      throwMove: stanceThrow,
      allowStandingGuardBait: false,
      strikes: [
        {
          move: stampede,
          setup: '2PP~6(第18F取消) → 2PP~MK',
          prefixInput: '2PP~6',
          driveRush: false,
          cornerOnly: false,
          hitFrame: 48,
          meatyBonus: 0,
          onBlock: 2,
        },
        {
          move: normal4mk,
          setup: '2PP~8 + 5LP → 4MK',
          prefixInput: '5LP',
          driveRush: false,
          cornerOnly: true,
          hitFrame: 47,
          meatyBonus: 1,
          onBlock: 3,
          throwSetup: '2PP~8 + 5LP → 等 2F → 投 LPLK',
          throwMove: normalThrow,
        },
        {
          move: stanceJab,
          setup: '2PP~6 + 2PP~LP → 2PP~LP',
          prefixInput: '2PP~6 + 2PP~LP',
          driveRush: false,
          cornerOnly: true,
          hitFrame: 47,
          meatyBonus: 0,
          onBlock: 1,
          throwSetup: '2PP~6 + 2PP~LP → 投 2PP~LPLK',
          throwMove: stanceThrow,
        },
      ],
      baits: [],
    });

    const checkMash = recommendations.find(c => c.kind === 'checkMash');
    const stampedeRoute = [checkMash?.primary, ...(checkMash?.alternatives ?? [])]
      .find(r => r?.setup === '2PP~6(第18F取消) → 2PP~MK');
    expect(stampedeRoute?.followUp?.ender.preset.input).toBe('2PP~MK');
    expect(stampedeRoute?.followUp?.ender.preset.advantages[0]).toBe(28);

    const strikeThrow = recommendations.find(c => c.kind === 'strikeThrow');
    const allStrikeThrow = [strikeThrow?.primary, ...(strikeThrow?.alternatives ?? [])];
    expect(allStrikeThrow.find(r => r?.setup === '2PP~8 + 5LP → 4MK')?.throwEnder?.preset.input).toBe('LPLK');
    expect(allStrikeThrow.find(r => r?.setup === '2PP~6 + 2PP~LP → 2PP~LP')?.throwEnder?.preset.input).toBe('2PP~LPLK');
  });
});
