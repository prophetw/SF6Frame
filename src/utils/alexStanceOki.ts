import type { Move } from '../types';
import { calculateMoveTotalFrames } from './frameTotals';

export const ALEX_PROWLER_ENTRY_FRAMES = 18;
export const ALEX_PROWLER_EXIT_FROM_RAW_FRAMES = 17;
export const ALEX_PROWLER_EXIT_FRAMES = 25;
export const ALEX_PROWLER_DASH_FRAMES = 28;
export const ALEX_PROWLER_DASH_CANCEL_MIN_FRAMES = 21;
export const ALEX_PROWLER_DASH_CANCEL_MK_MIN_FRAMES = 18;
export const ALEX_PROWLER_BACKDASH_FRAMES = 31;

export interface AlexStanceKnockdownVariant {
  name: string;
  nameZh: string;
  input: string;
  advantages: [number, ...number[]];
  inStance: true;
  stanceEntry: string;
  notes?: string;
}

export interface AlexStancePrefix {
  name: string;
  frames: number;
  input?: string;
  notation?: string;
  isCorner?: boolean;
  isForwardDash?: boolean;
  hasApproach?: boolean;
  /** Which stance Alex ends up in after executing this prefix. */
  resultMode: 'stance' | 'normal';
  /** Extra label tag(s) for UI display. */
  tags?: string[];
  /** When set, this prefix is a 2PP~6 dash that can also cancel early into stance follow-ups. */
  dashCancelBaseFrames?: number;
  dashCancelBaseLabel?: string;
  dashCancelBaseNotation?: string;
  dashCancelBaseInput?: string;
  /** Chain cancel metadata for 2PP~LP×2 / 2PP~LP×3 inside stance. */
  isChainCancel?: boolean;
  chainCancelSteps?: number;
  chainCancelOffset?: number;
  chainCancelMoveTotalFrames?: number;
  chainCancelMoveInputs?: string[];
  chainCancelStepFrames?: number[];
  chainCancelSequence?: string;
}

export interface AlexStanceEntryGuideItem {
  presetInput: string;
  presetName: string;
  title: string;
  command: string;
  baseFrames: string;
  stanceFrames: number;
  detail: string;
  category: 'cancel' | 'stay';
}

const ALEX_STANCE_MOVE_LABELS: Readonly<Record<string, { name: string; nameZh: string }>> = {
  '2PP~LP': { name: '2PP~LP', nameZh: '构轻拳 (掌刺)' },
  '2PP~MP': { name: '2PP~MP', nameZh: '构中拳' },
  '2PP~HP': { name: '2PP~HP', nameZh: '构重拳 (套索臂)' },
  '2PP~[HP]': { name: '2PP~[HP]', nameZh: '构蓄力重拳 (霸体套索)' },
  '2PP~MK': { name: '2PP~MK', nameZh: '构中脚 (空中踩踏)' },
  '2PP~HK': { name: '2PP~HK', nameZh: '构重脚 (构扫腿)' },
  '2PP~LPLK': { name: '2PP~LPLK', nameZh: '构站投' },
  '2PP~2LPLK': { name: '2PP~2LPLK', nameZh: '构指令投 (对站姿)' },
};

const ALEX_STANCE_STAY_INPUTS = new Set(['2PP~LP', '2PP~HK', '2PP~HK~HK']);
const ALEX_STANCE_ADVANCING_INPUTS = new Set([
  '2PP~6P', '2PP~6LP', '2PP~6MP', '2PP~6HP', '2PP~MK', '2PP~HP', '2PP~[HP]',
]);
const ALEX_STANCE_THROW_INPUTS = new Set(['2PP~LPLK', '2PP~2LPLK']);

export function isAlexStanceFollowUpInput(input: string | undefined): boolean {
  if (!input) return false;
  return input.startsWith('2PP~');
}

export function doesAlexStanceMoveStayInStance(move: Pick<Move, 'input'>): boolean {
  return ALEX_STANCE_STAY_INPUTS.has(move.input);
}

export function isAlexStanceAdvancingMove(move: Pick<Move, 'input'>): boolean {
  return ALEX_STANCE_ADVANCING_INPUTS.has(move.input);
}

export function isAlexStanceThrowMove(move: Pick<Move, 'input'>): boolean {
  return ALEX_STANCE_THROW_INPUTS.has(move.input);
}

export function isAlexStanceBaseKnockdown(move: Pick<Move, 'input'>): boolean {
  return move.input === '2PP~HK' || move.input === '2PP~HK~HK';
}

function getReadableMoveLabel(move: Pick<Move, 'name' | 'input'>): string {
  // Scraper leaves bracketed charge inputs like 5[HK] with move.name === "5".
  if (!move.name || move.name === '5' || move.name === '2PP~') return move.input;
  return move.name;
}

/**
 * Parses Alex's Prowler Stance cancel knockdown advantages recorded in alex.json notes,
 * e.g. "Prowler Stance cancel: KD +46 oH" or "Prowler Stance cancel: KD +24 (normal hit) / HKD +39 (PC)".
 */
export function getAlexStanceKnockdownVariants(move: Move): AlexStanceKnockdownVariant[] {
  if (!move.notes) return [];
  const cancelMatch = move.notes.match(/Prowler Stance cancel:\s*([^;]+)/i);
  if (!cancelMatch?.[1]) return [];

  const clause = cancelMatch[1].trim();
  const baseLabel = getReadableMoveLabel(move);
  const hitOnly = Boolean(move.cancels?.some(c => c === 'PS*')) || /on hit only/i.test(move.notes);
  const variableAir = /varies|variable/i.test(clause);
  const hitConditionText = hitOnly ? '仅命中可按 2PP 取消进构' : '命中后按 2PP 取消进构';
  const baseAdv = move.knockdown?.advantage;
  const variants: AlexStanceKnockdownVariant[] = [];

  // Match all KD/HKD +N segments inside the Prowler Stance cancel clause.
  const kdMatches = Array.from(clause.matchAll(/(HKD|KD)\s*\+(\d+)(?:\s*\(([^)]+)\))?/gi));
  for (const match of kdMatches) {
    const kdType = (match[1] ?? 'KD').toUpperCase();
    const frames = Number(match[2]);
    if (!Number.isSafeInteger(frames) || frames <= 0) continue;

    const qualifier = (match[3] ?? '').trim();
    const isPc = /\bPC\b/i.test(qualifier);
    const suffix = isPc ? (kdType === 'HKD' ? ' (PC · HKD 进构)' : ' (PC 进构)') : ' (进构)';
    const pcBaseMatch = isPc ? move.onPunishCounter?.match(/(?:HKD|KD)\s*\+(\d+)/i) : null;
    const compareBase = isPc ? (pcBaseMatch ? Number(pcBaseMatch[1]) : undefined) : baseAdv;
    const compareText = compareBase ? `（原 +${compareBase}F → +${frames}F）` : `（进构 +${frames}F）`;
    const airNote = variableAir ? '；空中命中帧数可变' : '';

    variants.push({
      name: `${baseLabel} → 2PP${suffix}`,
      nameZh: `${baseLabel} → 2PP${suffix}`,
      input: `${move.input} → 2PP`,
      advantages: [frames],
      inStance: true,
      stanceEntry: `${move.input} ${isPc ? '确反康' : ''}${hitConditionText}${compareText}${airNote}`,
      notes: move.notes,
    });
  }

  return variants;
}

/**
 * Returns Alex's grounded attack/throw follow-ups from Prowler Stance with normalized
 * in-stance startup frames and expanded Slashing Elbow (LP/MP/HP) strengths.
 */
export function getAlexStanceFollowUpMoves(moves: Move[]): Move[] {
  const result: Move[] = [];

  for (const move of moves) {
    if (!isAlexStanceFollowUpInput(move.input)) continue;
    // Skip non-attack movement/exit/hop entries and 2nd-hit TC sequel.
    if (
      move.input === '2PP~8' ||
      move.input === '2PP~6' ||
      move.input === '2PP~4' ||
      move.input === '2PP~LK' ||
      move.input === '2PP~HK~HK'
    ) {
      continue;
    }

    if (move.input === '2PP~6P') {
      const startups = String(move.startup).split('/').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n) && n > 0);
      const strengths = [
        { suffix: 'LP', label: '轻突进肘', startup: startups[0] ?? 12 },
        { suffix: 'MP', label: '中突进肘', startup: startups[1] ?? 15 },
        { suffix: 'HP', label: '重突进肘', startup: startups[2] ?? 18 },
      ];
      for (const s of strengths) {
        const total = (s.startup - 1) + 4 + 18;
        result.push({
          ...move,
          name: `2PP~6${s.suffix}`,
          nameZh: `构${s.label}`,
          input: `2PP~6${s.suffix}`,
          startup: String(s.startup),
          raw: move.raw ? { ...move.raw, startup: s.startup, total } : undefined,
        });
      }
      continue;
    }

    if (move.input === '2PP~LPLK') {
      const label = ALEX_STANCE_MOVE_LABELS['2PP~LPLK']!;
      // alex.json records "18+5" (18F raw 2PP + 5F throw); inside stance startup is 5F.
      result.push({
        ...move,
        name: label.name,
        nameZh: label.nameZh,
        startup: '5',
        raw: move.raw ? { ...move.raw, startup: 5, total: 30 } : undefined,
      });
      continue;
    }

    if (move.input === '2PP~2LPLK') {
      const label = ALEX_STANCE_MOVE_LABELS['2PP~2LPLK']!;
      // alex.json records "18+21" (18F raw 2PP + 21F command grab) and recovery "3+29 land".
      result.push({
        ...move,
        name: label.name,
        nameZh: label.nameZh,
        startup: '21',
        recovery: '32',
        raw: move.raw ? { ...move.raw, startup: 21, recovery: 32, total: 55 } : undefined,
      });
      continue;
    }

    const label = ALEX_STANCE_MOVE_LABELS[move.input];
    result.push({
      ...move,
      name: label?.name ?? getReadableMoveLabel(move),
      nameZh: label?.nameZh ?? move.nameZh,
    });
  }

  return result;
}

export function getAlexStanceNormalThrow(moves: Move[]): Move | undefined {
  return getAlexStanceFollowUpMoves(moves).find(move => move.input === '2PP~LPLK');
}

export function getAlexDashCancelMinFrames(move: Pick<Move, 'input'>): number {
  return move.input === '2PP~MK'
    ? ALEX_PROWLER_DASH_CANCEL_MK_MIN_FRAMES
    : ALEX_PROWLER_DASH_CANCEL_MIN_FRAMES;
}

/**
 * Resolves practical 2PP~6 dash cancel frame timings for a specific stance follow-up.
 * Always includes full 28F dash (no manual cancel timing), and optionally adds the
 * earliest cancel or optimal wakeup-aligned cancel inside [minCancel, 27].
 */
export function resolveAlexDashCancelOptions(params: {
  move: Pick<Move, 'input'>;
  baseFrames: number;
  startup: number;
  activeDisplayStartOffset: number;
  activeDisplayLength: number;
  oppWindowStart: number;
  oppWindowEnd: number;
}): { dashFrames: number; labelSuffix: string; notationSuffix: string; manualTiming: boolean }[] {
  const {
    move,
    baseFrames,
    startup,
    activeDisplayStartOffset,
    activeDisplayLength,
    oppWindowStart,
    oppWindowEnd,
  } = params;

  const minCancel = getAlexDashCancelMinFrames(move);
  const options: { dashFrames: number; labelSuffix: string; notationSuffix: string; manualTiming: boolean }[] = [
    { dashFrames: ALEX_PROWLER_DASH_FRAMES, labelSuffix: '', notationSuffix: '', manualTiming: false },
  ];

  // Try earliest bufferable cancel first (e.g. 21F for 2PP~[HP] on +42F, 18F for 2PP~MK on +46F).
  const minActiveStart = baseFrames + minCancel + startup + activeDisplayStartOffset;
  const minActiveEnd = minActiveStart + activeDisplayLength - 1;
  const minMatches = minActiveEnd >= oppWindowStart && minActiveStart <= oppWindowEnd + 1;

  // Prefer a meaty cancel (hitting wakeup on 2nd active frame if active >= 2) or exact wakeup frame 1.
  const meatyTarget = oppWindowStart - baseFrames - startup - activeDisplayStartOffset - (activeDisplayLength >= 2 ? 1 : 0);
  const exactTarget = oppWindowStart - baseFrames - startup - activeDisplayStartOffset;

  const chosenEarly = new Set<number>();

  if (minMatches) {
    chosenEarly.add(minCancel);
    options.push({
      dashFrames: minCancel,
      labelSuffix: `(第${minCancel}F取消)`,
      notationSuffix: `(第${minCancel}F取消)`,
      manualTiming: false,
    });
  }

  const optimal = meatyTarget >= minCancel && meatyTarget < ALEX_PROWLER_DASH_FRAMES
    ? meatyTarget
    : exactTarget >= minCancel && exactTarget < ALEX_PROWLER_DASH_FRAMES
      ? exactTarget
      : null;

  if (optimal !== null && !chosenEarly.has(optimal)) {
    // Only add a manual mid-dash cancel if full 28F does not already hit frame 1 of wakeup cleanly.
    const fullStart = baseFrames + ALEX_PROWLER_DASH_FRAMES + startup + activeDisplayStartOffset;
    const fullEnd = fullStart + activeDisplayLength - 1;
    const fullHitsWakeupFrame1 = fullStart <= oppWindowStart && fullEnd >= oppWindowStart;
    if (!fullHitsWakeupFrame1) {
      chosenEarly.add(optimal);
      options.push({
        dashFrames: optimal,
        labelSuffix: `(第${optimal}F取消)`,
        notationSuffix: `(第${optimal}F取消)`,
        manualTiming: true,
      });
    }
  }

  return options;
}

/**
 * Builds prefixes for Alex when ALREADY in Prowler Stance (inStance = true) or
 * raw 2PP stance-entry prefixes when in regular stance (inStance = false).
 */
export function buildAlexStancePrefixes(params: {
  inStance: boolean;
  knockdownAdv: number;
  forwardDash: number;
  stanceMoves: Move[];
  normalFrameKills: Move[];
}): AlexStancePrefix[] {
  const { inStance, knockdownAdv, forwardDash, stanceMoves, normalFrameKills } = params;
  if (knockdownAdv <= 0) return [];

  const prefixes: AlexStancePrefix[] = [];
  const palmJab = stanceMoves.find(m => m.input === '2PP~LP');
  const palmTotal = palmJab ? (calculateMoveTotalFrames(palmJab) ?? 15) : 15;
  // 2PP~LP: S4, A3, R9, Chain cancelable -> chain offset = active(3) + recovery(9) - 1 = 11F
  const palmChainOffset = 11;
  const stanceSweep = stanceMoves.find(m => m.input === '2PP~HK');
  const stanceSweepTotal = stanceSweep ? (calculateMoveTotalFrames(stanceSweep) ?? 43) : 43;

  if (inStance) {
    // 1. Direct from stance (0F)
    prefixes.push({
      name: '',
      notation: '',
      frames: 0,
      isCorner: false,
      resultMode: 'stance',
      tags: ['构模式'],
    });

    // 2. Stance Forward Dash 2PP~6 (28F full + dynamic early cancel 18/21~27F)
    prefixes.push({
      name: '构前垫步(2PP~6)',
      notation: '2PP~6',
      input: '2PP~6',
      frames: ALEX_PROWLER_DASH_FRAMES,
      isCorner: false,
      hasApproach: true,
      resultMode: 'stance',
      tags: ['构模式'],
      dashCancelBaseFrames: 0,
      dashCancelBaseLabel: '构前垫步(2PP~6)',
      dashCancelBaseNotation: '2PP~6',
      dashCancelBaseInput: '2PP~6',
    });

    if (ALEX_PROWLER_DASH_FRAMES * 2 < knockdownAdv) {
      prefixes.push({
        name: '构前垫步x2(2PP~6×2)',
        notation: '2PP~6×2',
        input: '2PP~6',
        frames: ALEX_PROWLER_DASH_FRAMES * 2,
        isCorner: false,
        hasApproach: true,
        resultMode: 'stance',
        tags: ['构模式'],
      });
    }

    // 3. Stance Back Dash 2PP~4 (31F)
    if (ALEX_PROWLER_BACKDASH_FRAMES < knockdownAdv) {
      prefixes.push({
        name: '构后垫步(2PP~4)',
        notation: '2PP~4',
        input: '2PP~4',
        frames: ALEX_PROWLER_BACKDASH_FRAMES,
        isCorner: true,
        resultMode: 'stance',
        tags: ['构模式'],
      });
    }

    // 4. Stance Palm Jab (2PP~LP) frame kills (stays in stance)
    if (palmTotal < knockdownAdv) {
      prefixes.push({
        name: '2PP~LP',
        notation: '2PP~LP',
        input: '2PP~LP',
        frames: palmTotal,
        isCorner: true,
        resultMode: 'stance',
        tags: ['构模式'],
      });

      if (ALEX_PROWLER_DASH_FRAMES + palmTotal < knockdownAdv) {
        prefixes.push({
          name: '构前垫步(2PP~6) + 2PP~LP',
          notation: '2PP~6 + 2PP~LP',
          input: '2PP~6 + 2PP~LP',
          frames: ALEX_PROWLER_DASH_FRAMES + palmTotal,
          isCorner: true,
          hasApproach: true,
          resultMode: 'stance',
          tags: ['构模式'],
        });
      }

      for (let steps = 2; steps <= 3; steps++) {
        const chainFrames = palmTotal + (steps - 1) * palmChainOffset;
        if (chainFrames >= knockdownAdv) continue;
        const seqLabel = `2PP~LP×${steps} (Chain Cancel)`;
        const notation = `2PP~LP×${steps}（连锁取消）`;
        prefixes.push({
          name: seqLabel,
          notation,
          input: '2PP~LP',
          frames: chainFrames,
          isCorner: true,
          resultMode: 'stance',
          tags: ['构模式'],
          isChainCancel: true,
          chainCancelSteps: steps,
          chainCancelOffset: palmChainOffset,
          chainCancelMoveTotalFrames: palmTotal,
          chainCancelMoveInputs: Array(steps).fill('2PP~LP') as string[],
          chainCancelStepFrames: [palmTotal, ...Array(steps - 1).fill(palmChainOffset)] as number[],
          chainCancelSequence: seqLabel,
        });
      }
    }

    // 5. Stance Sweep (2PP~HK, 43F) frame kill (stays in stance)
    if (stanceSweepTotal < knockdownAdv) {
      prefixes.push({
        name: '2PP~HK',
        notation: '2PP~HK',
        input: '2PP~HK',
        frames: stanceSweepTotal,
        isCorner: true,
        resultMode: 'stance',
        tags: ['构模式'],
      });
    }

    // 6. Stance Exit (2PP~8, 25F) -> transitions back to normal stance!
    if (ALEX_PROWLER_EXIT_FRAMES <= knockdownAdv) {
      prefixes.push({
        name: '退构(2PP~8)',
        notation: '2PP~8',
        input: '2PP~8',
        frames: ALEX_PROWLER_EXIT_FRAMES,
        isCorner: false,
        resultMode: 'normal',
        tags: ['退构'],
      });

      if (ALEX_PROWLER_EXIT_FRAMES + forwardDash < knockdownAdv) {
        prefixes.push({
          name: '退构(2PP~8) + 前冲',
          notation: '2PP~8 + 前冲',
          input: '2PP~8',
          frames: ALEX_PROWLER_EXIT_FRAMES + forwardDash,
          isCorner: false,
          isForwardDash: true,
          hasApproach: true,
          resultMode: 'normal',
          tags: ['退构'],
        });
      }

      for (const kill of normalFrameKills) {
        const killTotal = calculateMoveTotalFrames(kill) ?? 0;
        if (killTotal <= 0) continue;
        const exitKillFrames = ALEX_PROWLER_EXIT_FRAMES + killTotal;
        if (exitKillFrames < knockdownAdv) {
          prefixes.push({
            name: `退构(2PP~8) + ${kill.name}`,
            notation: `2PP~8 + ${kill.input || kill.name}`,
            input: kill.input,
            frames: exitKillFrames,
            isCorner: true,
            resultMode: 'normal',
            tags: ['退构'],
          });
        }
      }
    }

    return prefixes;
  }

  // Not yet in stance: raw 2PP (18F) entry routes from regular knockdown!
  if (ALEX_PROWLER_ENTRY_FRAMES < knockdownAdv) {
    prefixes.push({
      name: '进构(2PP)',
      notation: '2PP',
      input: '2PP',
      frames: ALEX_PROWLER_ENTRY_FRAMES,
      isCorner: false,
      resultMode: 'stance',
      tags: ['裸进构'],
    });

    if (forwardDash + ALEX_PROWLER_ENTRY_FRAMES < knockdownAdv) {
      prefixes.push({
        name: '前冲 + 进构(2PP)',
        notation: '前冲 + 2PP',
        input: '2PP',
        frames: forwardDash + ALEX_PROWLER_ENTRY_FRAMES,
        isCorner: false,
        isForwardDash: true,
        hasApproach: true,
        resultMode: 'stance',
        tags: ['裸进构'],
      });
    }

    if (ALEX_PROWLER_ENTRY_FRAMES + palmTotal < knockdownAdv) {
      prefixes.push({
        name: '进构(2PP) + 2PP~LP',
        notation: '2PP + 2PP~LP',
        input: '2PP + 2PP~LP',
        frames: ALEX_PROWLER_ENTRY_FRAMES + palmTotal,
        isCorner: true,
        resultMode: 'stance',
        tags: ['裸进构'],
      });
    }

    if (ALEX_PROWLER_ENTRY_FRAMES + ALEX_PROWLER_DASH_CANCEL_MK_MIN_FRAMES < knockdownAdv) {
      prefixes.push({
        name: '进构(2PP) + 构前垫步(2PP~6)',
        notation: '2PP + 2PP~6',
        input: '2PP + 2PP~6',
        frames: ALEX_PROWLER_ENTRY_FRAMES + ALEX_PROWLER_DASH_FRAMES,
        isCorner: false,
        hasApproach: true,
        resultMode: 'stance',
        tags: ['裸进构'],
        dashCancelBaseFrames: ALEX_PROWLER_ENTRY_FRAMES,
        dashCancelBaseLabel: '进构(2PP) + 构前垫步(2PP~6)',
        dashCancelBaseNotation: '2PP + 2PP~6',
        dashCancelBaseInput: '2PP + 2PP~6',
      });
    }
  }

  return prefixes;
}

/**
 * Generates structured "怎么进构" (How to enter Prowler Stance) guide entries from alex.json.
 */
export function getAlexStanceEntryGuide(moves: Move[]): AlexStanceEntryGuideItem[] {
  const items: AlexStanceEntryGuideItem[] = [];

  for (const move of moves) {
    const variants = getAlexStanceKnockdownVariants(move);
    for (const variant of variants) {
      const isPc = /\(PC\b/.test(variant.name);
      const pcBase = isPc ? move.onPunishCounter?.match(/(?:HKD|KD)\s*\+(\d+)/i)?.[1] : undefined;
      const baseNum = isPc ? pcBase : move.knockdown?.advantage;
      const baseFrames = baseNum ? `+${baseNum}F` : '-';
      const hitOnly = Boolean(move.cancels?.some(c => c === 'PS*'));
      items.push({
        presetInput: variant.input,
        presetName: variant.name,
        title: `${getReadableMoveLabel(move)}${isPc ? ' (确反康)' : ''}`,
        command: `${move.input}${isPc ? ' (PC)' : ''} 命中按 2PP`,
        baseFrames,
        stanceFrames: variant.advantages[0],
        detail: hitOnly ? '仅命中可取消进构（被防不可）' : '命中后取消进构，省去 18F 裸进构起手',
        category: 'cancel',
      });
    }

    if (isAlexStanceBaseKnockdown(move) && move.knockdown?.advantage) {
      items.push({
        presetInput: move.input,
        presetName: move.name,
        title: move.input === '2PP~HK' ? '构扫腿 (2PP~HK)' : '构双扫腿 (2PP~HK~HK)',
        command: `${move.input} 普通命中`,
        baseFrames: `+${move.knockdown.advantage}F`,
        stanceFrames: move.knockdown.advantage,
        detail: '普通命中收招后留在构内（PC 转 Flying Suplex 会退构）',
        category: 'stay',
      });
    }
  }

  return items.sort((a, b) => b.stanceFrames - a.stanceFrames);
}
