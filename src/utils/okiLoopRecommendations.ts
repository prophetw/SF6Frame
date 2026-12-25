import type { ComboGuide, Move, PracticeCombo } from '../types';
import { isAlexStanceFollowUpInput, isAlexStanceThrowMove } from './alexStanceOki';
import { parseActiveWindowFrames } from './frameTotals';
import { getOkiKnockdownPresets, type OkiKnockdownPreset } from './okiPressure';

const MIN_RECOMMENDED_BLOCK_ADVANTAGE = -3;

export type OkiLoopPosition = 'corner' | 'midscreen';
export type OkiLoopMode = 'unrestricted' | 'meterless' | 'directDash';
export type OkiLoopKind = 'strikeThrow' | 'checkMash' | 'baitReversal' | 'overhead';
export type OkiLoopResource = 'drive' | 'super' | 'denjin';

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
  referenceCharacter?: string;
  estimate?: {
    advantage: number;
    causedHitstun: number;
    receivedHitstun: number;
    usesBlockstun: boolean;
  };
}

interface BaitTiming {
  wakeupLead: number;
  guardMargin: number;
}

export interface OkiLoopStrike {
  move: Move;
  setup: string;
  prefixInput?: string;
  driveRush: boolean;
  cornerOnly: boolean;
  manualTiming?: boolean;
  hitFrame: number;
  meatyBonus: number;
  onBlock: number | null;
  trade?: OkiLoopTrade;
  throwSetup?: string;
  throwMove?: Move;
}

export interface OkiLoopEnder {
  preset: OkiKnockdownPreset;
  variableFrames: boolean;
}

interface FollowUp {
  ender: OkiLoopEnder;
  resources: OkiLoopResource[];
  combo?: PracticeCombo;
  continuation?: string;
  variableContact?: boolean;
}

interface Option {
  setup: string;
  resources: OkiLoopResource[];
  followUps: FollowUp[];
  strike?: OkiLoopStrike;
}

export interface OkiLoopRoute {
  setup: string;
  resources: OkiLoopResource[];
  onBlock?: number;
  trade?: OkiLoopTrade;
  baitTiming?: BaitTiming;
  cornerOnly?: boolean;
  throwSetup?: string;
  throwEnder?: OkiLoopEnder;
  followUp?: FollowUp;
}

export interface OkiLoopRecommendation {
  kind: OkiLoopKind;
  primary?: OkiLoopRoute;
  alternatives: OkiLoopRoute[];
}

function normalizeInput(input: string): string {
  return input.toUpperCase().replace(/\s+/g, '');
}

function getInputResources(input: string): OkiLoopResource[] {
  const resources: OkiLoopResource[] = [];
  const denjin = /^(?:D\.|DENJIN)/.test(input);
  const command = input.replace(/^(?:D\.|DENJIN)/, '');
  if (denjin) resources.push('denjin');
  if (/\b(?:SA[123]|CA)\b/.test(command) || /^(?:J\.)?(?:214214|236236|646|720|360\+KK)/.test(command)) {
    resources.push('super');
  }
  // OD rows can share the regular move's name, so also check the recorded command.
  // Exclude meterless 2PP stances (e.g. Alex Prowler Stance, A.K.I. Sinister Slide, Blanka Coward Crouch).
  const withoutMeterlessStance = command.replace(/^2PP(?=$|~)/, '');
  if (!resources.includes('super') && (/\b(?:DRC?|DI)\b|绿冲|^OD/.test(command)
    || /^(?:[1-9])?(?:HPHK|MPMK)/.test(command)
    || /(?:^|~)(?:J\.)?(?:\d|\[|\])+(?:P{2,3}|K{2,3})(?=$|[~(\]])/.test(withoutMeterlessStance)
    || /(?:^|~)(?:PPP|KKK)(?=$|~)/.test(withoutMeterlessStance))) {
    resources.push('drive');
  }
  return resources;
}

export function getOkiMoveResources(move: Move): OkiLoopResource[] {
  const resources = new Set(getInputResources(normalizeInput(move.input)));
  if (move.category === 'super') resources.add('super');
  else if (/\b(?:OD|Overdrive|Drive Rush|Drive Impact|Drive Reversal)\b/i.test(move.name)) resources.add('drive');
  return [...resources];
}

function compareResources(a: OkiLoopResource[], b: OkiLoopResource[]): number {
  return Number(a.includes('denjin')) - Number(b.includes('denjin')) || a.length - b.length;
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

export function getOkiLoopRecommendations(params: {
  characterId: string;
  moves: Move[];
  guide: ComboGuide | null;
  strikes: OkiLoopStrike[];
  baits: {
    setup: string;
    cornerOnly: boolean;
    timing?: BaitTiming;
    action?: Pick<OkiLoopStrike, 'move' | 'driveRush' | 'prefixInput'>;
  }[];
  position: OkiLoopPosition;
  mode: OkiLoopMode;
  currentKnockdown: OkiKnockdownPreset | null;
  wakeupFrame: number;
  throwMove?: Move;
  allowStandingGuardBait?: boolean;
}): { fixedEnder?: OkiLoopEnder; recommendations: OkiLoopRecommendation[] } {
  const {
    characterId, moves, guide, strikes, baits, position, mode, currentKnockdown, wakeupFrame,
    throwMove, allowStandingGuardBait = true,
  } = params;
  const meterless = mode !== 'unrestricted';
  const enders = new Map<string, OkiLoopEnder[]>();
  const endersByMove = new Map<Move, OkiLoopEnder>();
  const resourceInputs = new Map<string, Set<OkiLoopResource>>();
  for (const move of moves) {
    const input = normalizeInput(move.input);
    const resources = getOkiMoveResources(move);
    if (resources.length) resourceInputs.set(input, new Set([...(resourceInputs.get(input) ?? []), ...resources]));
    const ender = getGroundedEnder(move);
    if (!ender) continue;
    enders.set(input, [...(enders.get(input) ?? []), ender]);
    endersByMove.set(move, ender);
  }

  function resourcesForInput(input: string): OkiLoopResource[] {
    const command = normalizeInput(input);
    return [...new Set([...getInputResources(command), ...(resourceInputs.get(command) ?? [])])];
  }

  function setupResources(action: Pick<OkiLoopStrike, 'move' | 'driveRush' | 'prefixInput'>): OkiLoopResource[] {
    const resources = new Set(getOkiMoveResources(action.move));
    if (action.driveRush) resources.add('drive');
    for (const input of action.prefixInput?.split(' + ') ?? []) {
      for (const resource of resourcesForInput(input)) resources.add(resource);
    }
    return [...resources];
  }

  const followUpsByStarter = new Map<string, FollowUp[]>();
  function getComboFollowUp(combo: PracticeCombo): FollowUp | undefined {
    if (position === 'midscreen' && combo.cornerOnly) return;
    const steps = combo.input.split('→');
    const [ender, ambiguous] = enders.get(normalizeInput(steps[steps.length - 1] ?? '')) ?? [];
    if (!ender || ambiguous) return;
    const resources = [...new Set(steps.flatMap(resourcesForInput))];
    if (!meterless || !resources.length) return { combo, ender, resources };
  }
  const normalCombos = (guide?.normal ?? []).flatMap(combo => [combo, ...(combo.oki?.alternateEnder ? [{
    ...combo,
    input: combo.oki.alternateEnder.input,
    when: combo.oki.alternateEnder.setup,
  }] : [])]);
  for (const combo of [...normalCombos, ...(guide?.rush ?? [])]) {
    const followUp = getComboFollowUp(combo);
    if (!followUp) continue;
    const steps = combo.input.split('→').map(step => step.trim());
    const [first, second] = steps.map(normalizeInput);
    const driveRush = first === '裸DR';
    const starter = driveRush ? second : first;
    if (!starter) continue;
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
    const resources = setupResources(strike);
    if (meterless && resources.length) continue;
    const input = normalizeInput(move.input);
    const followUps = [...(followUpsByStarter.get(`${strike.driveRush}:${input}`) ?? [])];
    const directEnder = endersByMove.get(move) ?? getGroundedEnder(move);
    if (directEnder) {
      const counterKnockdown = (move.onCounterHit ?? '').match(/^H?KD\s*\+(\d+)/i);
      followUps.push({
        ender: directEnder,
        resources: [],
        variableContact: strike.meatyBonus > 0 || Boolean(counterKnockdown && Number(counterKnockdown[1]) !== directEnder.preset.advantages[0]),
      });
    }

    const option = { setup: strike.setup, strike, followUps, resources };
    const commandNormal = (move.category === 'normal' || move.category === 'unique')
      && /^[1-9][LMH][PK]$/.test(input);
    const stanceStrike = characterId === 'alex'
      && isAlexStanceFollowUpInput(move.input)
      && !isAlexStanceThrowMove(move)
      && (parseActiveWindowFrames(move.active) ?? 0) > 0;
    const plusSpecial = move.category === 'special' && strike.onBlock > 0
      && (parseActiveWindowFrames(move.active) ?? 0) > 0;
    if (isOverhead) {
      (strike.trade ? overheadTrades : overhead).push(option);
    } else if (commandNormal || plusSpecial || (stanceStrike && strike.onBlock >= -1) || followUps.length > 0) {
      checkMash.push(option);
      if (strike.throwSetup && strike.hitFrame === wakeupFrame && (move.category === 'normal' || stanceStrike)) {
        strikeThrow.push(option);
      }
    }
  }

  const punish = (guide?.punish ?? []).filter(combo => !/斗气反击|斗反/.test(combo.when))
    .map(getComboFollowUp).filter(followUp => followUp !== undefined);
  const matchedBait = baits.map(candidate => ({
    ...candidate,
    resources: candidate.action ? setupResources(candidate.action) : [],
  })).find(candidate => !meterless || candidate.resources.length === 0);
  const bait = matchedBait ?? (allowStandingGuardBait
    ? { setup: '按住后防御', cornerOnly: false, timing: undefined, resources: [] }
    : undefined);
  const baitReversal: Option[] = bait ? [{ setup: bait.setup, followUps: punish, resources: bait.resources }] : [];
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

  const normalThrow = throwMove ?? getOkiNormalThrow(moves);
  const normalThrowEnder = normalThrow ? (endersByMove.get(normalThrow) ?? getGroundedEnder(normalThrow)) : undefined;

  function pick(kind: OkiLoopKind): OkiLoopRecommendation {
    const options = kind === 'overhead' && overhead.length ? [...overhead, ...overheadTrades] : groups[kind];
    const ranked = options.map(option => {
      const [best] = option.followUps.map(followUp => ({
        followUp,
        resources: [...new Set([...option.resources, ...followUp.resources])],
      })).sort((a, b) => compareResources(a.resources, b.resources)
        || Number(b.followUp.ender === fixed?.[1].ender) - Number(a.followUp.ender === fixed?.[1].ender));
      return { option, followUp: best?.followUp, resources: best?.resources ?? option.resources };
    });
    ranked.sort((a, b) => {
      const aStrike = a.option.strike;
      const bStrike = b.option.strike;
      if (Boolean(aStrike?.trade) !== Boolean(bStrike?.trade)) return aStrike?.trade ? 1 : -1;
      const plusOrder = Number((bStrike?.onBlock ?? 0) > 0) - Number((aStrike?.onBlock ?? 0) > 0);
      if (plusOrder) return plusOrder;
      const denjinOrder = Number(a.resources.includes('denjin')) - Number(b.resources.includes('denjin'));
      if (denjinOrder) return denjinOrder;
      const aTrade = aStrike?.trade;
      const bTrade = bStrike?.trade;
      const aTradeAdvantage = (aTrade?.referenceCharacter ? undefined : aTrade?.estimate?.advantage) ?? -Infinity;
      const bTradeAdvantage = (bTrade?.referenceCharacter ? undefined : bTrade?.estimate?.advantage) ?? -Infinity;
      if (aTradeAdvantage !== bTradeAdvantage) return bTradeAdvantage - aTradeAdvantage;
      return Number(Boolean(b.followUp)) - Number(Boolean(a.followUp))
        || a.resources.length - b.resources.length
        || Number(b.followUp?.ender === fixed?.[1].ender) - Number(a.followUp?.ender === fixed?.[1].ender)
        || Number(Boolean(aStrike?.manualTiming)) - Number(Boolean(bStrike?.manualTiming))
        || Number(Boolean(aStrike?.driveRush)) - Number(Boolean(bStrike?.driveRush))
        || Number(Boolean(aStrike?.cornerOnly)) - Number(Boolean(bStrike?.cornerOnly))
        || (aStrike?.hitFrame ?? 0) - (bStrike?.hitFrame ?? 0)
        || (bStrike?.onBlock ?? -99) - (aStrike?.onBlock ?? -99);
    });
    const seen = new Set<string>();
    const routes: OkiLoopRoute[] = [];
    for (const { option, followUp, resources } of ranked) {
      const strike = option.strike;
      const throwSetup = kind === 'strikeThrow' ? strike?.throwSetup : undefined;
      const key = JSON.stringify([option.setup, throwSetup]);
      if (seen.has(key)) continue;
      seen.add(key);
      const strikeThrowMove = strike?.throwMove ?? normalThrow;
      const strikeThrowEnder = strikeThrowMove
        ? (endersByMove.get(strikeThrowMove) ?? getGroundedEnder(strikeThrowMove))
        : normalThrowEnder;
      routes.push({
        setup: option.setup,
        resources,
        onBlock: strike?.onBlock ?? undefined,
        trade: strike?.trade,
        baitTiming: kind === 'baitReversal' ? bait?.timing : undefined,
        cornerOnly: kind === 'baitReversal' ? bait?.cornerOnly : strike?.cornerOnly,
        throwSetup,
        throwEnder: throwSetup ? strikeThrowEnder : undefined,
        followUp,
      });
    }
    const [primary, ...alternatives] = routes;
    return { kind, primary, alternatives };
  }

  return {
    fixedEnder: fixed?.[1].ender,
    recommendations: [pick('strikeThrow'), pick('checkMash'), pick('baitReversal'), pick('overhead')],
  };
}
