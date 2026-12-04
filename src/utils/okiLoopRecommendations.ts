import type { ComboGuide, Move, PracticeCombo } from '../types';
import { getOkiKnockdownPresets, type OkiKnockdownPreset } from './okiPressure';

const MIN_RECOMMENDED_BLOCK_ADVANTAGE = -3;

export type OkiLoopPosition = 'corner' | 'midscreen';
export type OkiLoopMidscreenMode = 'unrestricted' | 'meterless' | 'directDash';

// Grounded overheads identified in the frame-data notes or character practice routes.
const overheadInputs: Readonly<Record<string, readonly string[]>> = {
  aki: ['3MP'], akuma: ['6MP'], alex: ['6MP'], blanka: ['6MP'],
  'c-viper': ['6MP'], 'chun-li': ['3HP'], 'dee-jay': ['6MK'], elena: ['6MK'],
  guile: ['6MP'], honda: ['3HK'], ingrid: ['6MP'], jamie: ['6MK'], jp: ['6MK'],
  juri: ['6MK'], ken: ['KK~MK'], kimberly: ['4HK'], lily: ['3HP'],
  luke: ['6MP'], mai: ['6MP'], marisa: ['3HP'], mbison: ['6HP'], rashid: ['6HP'],
  ryu: ['6MP'], sagat: ['6MP'],
};

export function isOkiGroundOverhead(characterId: string, move: Move): boolean {
  return overheadInputs[characterId]?.includes(move.input) ?? false;
}

export function getOkiNormalThrow(moves: Move[]): Move | undefined {
  return moves.find(move => move.category === 'throw' && /^(?:5)?LPLK$/.test(move.input));
}

export interface OkiLoopTrade {
  frame: number;
  opponentInput?: string;
  estimate?: {
    advantage: number;
    causedHitstun: number;
    receivedHitstun: number;
    usesBlockstun: boolean;
  };
}

export interface OkiLoopStrike {
  move: Move;
  setup: string;
  driveRush: boolean;
  cornerOnly: boolean;
  hitFrame: number;
  meatyBonus: number;
  onBlock: number | null;
  trade?: OkiLoopTrade;
  throwSetup?: string;
}

export interface OkiLoopEnder {
  preset: OkiKnockdownPreset;
  variableFrames: boolean;
}

interface FollowUp {
  ender: OkiLoopEnder;
  combo?: PracticeCombo;
  continuation?: string;
  variableContact?: boolean;
}

interface Option {
  setup: string;
  followUps: FollowUp[];
  strike?: OkiLoopStrike;
}

export interface OkiLoopRecommendation {
  kind: 'strikeThrow' | 'checkMash' | 'baitReversal' | 'overhead';
  setup?: string;
  onBlock?: number;
  trade?: OkiLoopTrade;
  cornerOnly?: boolean;
  throwSetup?: string;
  throwEnder?: OkiLoopEnder;
  followUp?: FollowUp;
}

function normalizeInput(input: string): string {
  return input.toUpperCase().replace(/\s+/g, '');
}

function usesMeterNotation(input: string): boolean {
  // OD rows can share the regular move's name, so also check the recorded command.
  return /\b(?:DRC?|SA[123]|CA|DI)\b|绿冲|^OD/.test(input)
    || /^(?:[1-9])?(?:HPHK|MPMK)/.test(input)
    || /(?:^|~)(?:J\.)?(?:\d|\[|\])+(?:P{2,3}|K{2,3})(?=$|[~(\]])/.test(input)
    || /(?:^|~)(?:PPP|KKK)(?=$|~)/.test(input)
    || /^(?:J\.)?(?:214214|236236|646|720|360\+KK)/.test(input);
}

export function okiMoveUsesMeter(move: Move): boolean {
  return move.category === 'super' || /\b(?:OD|Overdrive|Drive Rush|Drive Impact|Drive Reversal)\b/i.test(move.name)
    || usesMeterNotation(normalizeInput(move.input));
}

function getGroundedEnder(move: Move): OkiLoopEnder | undefined {
  if (!move.knockdown || move.knockdown.type === 'none' || !/^(?:H?KD|Crumple)\s*\+/i.test(move.onHit)) return;
  const [preset] = getOkiKnockdownPresets(move);
  if (!preset || !Number.isInteger(preset.advantages[0]) || preset.advantages[0] <= 0) return;
  return {
    preset,
    variableFrames: /[~～/(]/.test(move.onHit) || Boolean(move.knockdown.alternativeAdvantages?.length)
      || (move.knockdown.backRiseAdvantage !== undefined && move.knockdown.backRiseAdvantage !== preset.advantages[0]),
  };
}

function getEnderKey(preset: OkiKnockdownPreset, advantage = preset.advantages[0]): string {
  return JSON.stringify([preset.name, preset.input, advantage]);
}

function getComboFollowUp(combo: PracticeCombo, enders: Map<string, OkiLoopEnder[]>): FollowUp | undefined {
  const last = normalizeInput(combo.input.split('→').pop() ?? '');
  const [ender, ambiguous] = enders.get(last) ?? [];
  if (ender && !ambiguous) return { combo, ender };
}

export function getOkiLoopRecommendations(params: {
  characterId: string;
  moves: Move[];
  guide: ComboGuide | null;
  strikes: OkiLoopStrike[];
  bait: { setup: string; cornerOnly: boolean };
  position: OkiLoopPosition;
  midscreenMode: OkiLoopMidscreenMode;
  currentKnockdown: OkiKnockdownPreset | null;
  wakeupFrame: number;
}): { fixedEnder?: OkiLoopEnder; recommendations: OkiLoopRecommendation[] } {
  const { characterId, moves, guide, strikes, bait, position, midscreenMode, currentKnockdown, wakeupFrame } = params;
  const meterless = position === 'midscreen' && midscreenMode !== 'unrestricted';
  const directDash = position === 'midscreen' && midscreenMode === 'directDash';
  const enders = new Map<string, OkiLoopEnder[]>();
  const endersByMove = new Map<Move, OkiLoopEnder>();
  for (const move of moves) {
    const ender = getGroundedEnder(move);
    if (!ender) continue;
    const input = normalizeInput(move.input);
    enders.set(input, [...(enders.get(input) ?? []), ender]);
    endersByMove.set(move, ender);
  }

  const followUpsByStarter = new Map<string, FollowUp[]>();
  const meterInputs = meterless ? new Set(moves.filter(okiMoveUsesMeter).map(move => normalizeInput(move.input))) : null;
  function comboAllowed(combo: PracticeCombo): boolean {
    if (position === 'midscreen' && combo.cornerOnly) return false;
    if (!meterInputs) return true;
    return combo.input.split('→').every(step => {
      const input = normalizeInput(step);
      return !meterInputs.has(input) && !usesMeterNotation(input);
    });
  }
  const normalCombos = (guide?.normal ?? []).flatMap(combo => [combo, ...(combo.oki?.alternateEnder ? [{
    ...combo,
    input: combo.oki.alternateEnder.input,
    when: combo.oki.alternateEnder.setup,
  }] : [])]);
  for (const combo of [...normalCombos, ...(guide?.rush ?? [])]) {
    if (!comboAllowed(combo)) continue;
    const steps = combo.input.split('→').map(step => step.trim());
    const [first, second] = steps.map(normalizeInput);
    const driveRush = first === '裸DR';
    const starter = driveRush ? second : first;
    const followUp = getComboFollowUp(combo, enders);
    if (!starter || !followUp) continue;
    followUp.continuation = steps.slice(driveRush ? 2 : 1).join(' → ') || undefined;
    const key = `${driveRush}:${starter}`;
    followUpsByStarter.set(key, [...(followUpsByStarter.get(key) ?? []), followUp]);
  }

  const strikeThrow: Option[] = [];
  const checkMash: Option[] = [];
  const overhead: Option[] = [];
  const overheadTrades: Option[] = [];
  for (const strike of strikes) {
    if (strike.onBlock === null || strike.onBlock < MIN_RECOMMENDED_BLOCK_ADVANTAGE) continue;

    const { move } = strike;
    const isOverhead = isOkiGroundOverhead(characterId, move);
    if (strike.trade && !isOverhead) continue;
    const input = normalizeInput(move.input);
    const followUps = [...(followUpsByStarter.get(`${strike.driveRush}:${input}`) ?? [])];
    const directEnder = endersByMove.get(move);
    if (directEnder) {
      const counterKnockdown = (move.onCounterHit ?? '').match(/^H?KD\s*\+(\d+)/i);
      followUps.push({
        ender: directEnder,
        variableContact: strike.meatyBonus > 0 || Boolean(counterKnockdown && Number(counterKnockdown[1]) !== directEnder.preset.advantages[0]),
      });
    }

    const option = { setup: strike.setup, strike, followUps };
    const commandNormal = directDash && (move.category === 'normal' || move.category === 'unique')
      && /^[1-9][LMH][PK]$/.test(input);
    if (isOverhead) {
      (strike.trade ? overheadTrades : overhead).push(option);
    } else if (/^[25][LMH][PK]$/.test(input) || commandNormal || followUps.length > 0) {
      checkMash.push(option);
      if (strike.throwSetup && strike.hitFrame === wakeupFrame && move.category === 'normal') strikeThrow.push(option);
    }
  }

  const punish = (guide?.punish ?? []).filter(combo => !/斗气反击|斗反/.test(combo.when) && comboAllowed(combo))
    .map(combo => getComboFollowUp(combo, enders)).filter(followUp => followUp !== undefined);
  const baitReversal: Option[] = [{ setup: bait.setup, followUps: punish }];
  const groups = { strikeThrow, checkMash, baitReversal, overhead: overhead.length ? overhead : overheadTrades };

  // Favor a route back to the current knockdown, then favor a shared alternative.
  const coverage = new Map<string, { ender: OkiLoopEnder; count: number }>();
  for (const options of Object.values(groups)) {
    const endersForKind = new Map(options.flatMap(option => option.followUps.map(({ ender }) => [getEnderKey(ender.preset), ender] as const)));
    for (const [key, ender] of endersForKind) {
      coverage.set(key, { ender, count: (coverage.get(key)?.count ?? 0) + 1 });
    }
  }
  const currentKey = currentKnockdown && getEnderKey(currentKnockdown, wakeupFrame - 1);
  const [fixed] = [...coverage].sort(([aKey, a], [bKey, b]) => Number(bKey === currentKey) - Number(aKey === currentKey)
    || b.count - a.count
    || Number(a.ender.variableFrames) - Number(b.ender.variableFrames));

  const normalThrow = getOkiNormalThrow(moves);

  function pick(kind: OkiLoopRecommendation['kind']): OkiLoopRecommendation {
    const ranked = groups[kind].map(option => {
      const followUp = option.followUps.find(({ ender }) => getEnderKey(ender.preset) === fixed?.[0]) ?? option.followUps[0];
      return { option, followUp };
    });
    ranked.sort((a, b) => {
      const aStrike = a.option.strike;
      const bStrike = b.option.strike;
      const aTradeAdvantage = aStrike?.trade?.estimate?.advantage ?? -Infinity;
      const bTradeAdvantage = bStrike?.trade?.estimate?.advantage ?? -Infinity;
      if (aTradeAdvantage !== bTradeAdvantage) return bTradeAdvantage - aTradeAdvantage;
      return Number(b.followUp?.ender === fixed?.[1].ender) - Number(a.followUp?.ender === fixed?.[1].ender)
        || Number(Boolean(b.followUp)) - Number(Boolean(a.followUp))
        || Number(Boolean(a.followUp?.combo?.input.includes('DRC'))) - Number(Boolean(b.followUp?.combo?.input.includes('DRC')))
        || Number(Boolean(aStrike?.driveRush)) - Number(Boolean(bStrike?.driveRush))
        || Number(Boolean(aStrike?.cornerOnly)) - Number(Boolean(bStrike?.cornerOnly))
        || (aStrike?.hitFrame ?? 0) - (bStrike?.hitFrame ?? 0)
        || (bStrike?.onBlock ?? -99) - (aStrike?.onBlock ?? -99);
    });
    const [best] = ranked;
    return {
      kind,
      setup: best?.option.setup,
      onBlock: best?.option.strike?.onBlock ?? undefined,
      trade: best?.option.strike?.trade,
      cornerOnly: kind === 'baitReversal' ? bait.cornerOnly : best?.option.strike?.cornerOnly,
      throwSetup: kind === 'strikeThrow' ? best?.option.strike?.throwSetup : undefined,
      throwEnder: kind === 'strikeThrow' && best && normalThrow ? endersByMove.get(normalThrow) : undefined,
      followUp: best?.followUp,
    };
  }

  return {
    fixedEnder: fixed?.[1].ender,
    recommendations: [pick('strikeThrow'), pick('checkMash'), pick('baitReversal'), pick('overhead')],
  };
}
