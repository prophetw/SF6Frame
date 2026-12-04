<script setup lang="ts">
import { getMoveDisplayName } from '../i18n';
import type { OkiLoopEnder, OkiLoopKind, OkiLoopResource, OkiLoopRoute } from '../utils/okiLoopRecommendations';
import type { OkiKnockdownPreset } from '../utils/okiPressure';

const props = defineProps<{
  route: OkiLoopRoute;
  kind: OkiLoopKind;
  currentKnockdown: OkiKnockdownPreset | null;
  advantage: number;
  opponentStartup: number;
  invincibleStartup: number;
  expandable?: boolean;
}>();

defineEmits<{ selectKnockdown: [preset: OkiKnockdownPreset] }>();

const resourceLabels: Record<OkiLoopResource, string> = {
  drive: '消耗斗气',
  super: '消耗超必杀槽',
  denjin: '需电刃蓄力',
};

function enderLabel({ preset }: OkiLoopEnder): string {
  return `${preset.input || getMoveDisplayName(preset)} +${preset.advantages[0]}F`;
}

function repeatsKnockdown({ preset }: OkiLoopEnder): boolean {
  return props.currentKnockdown?.input === preset.input && props.currentKnockdown.name === preset.name
    && props.advantage === preset.advantages[0];
}

function formatAdvantage(advantage: number): string {
  return `${advantage > 0 ? '+' : ''}${advantage}F`;
}

function frameClass(value: number): string {
  if (value > 0) return 'frame-positive';
  return value < 0 ? 'frame-negative' : 'frame-neutral';
}

function followUpLabel(): string {
  if (props.kind === 'baitReversal') return '挡住后确反';
  if (props.route.trade) return props.route.followUp?.combo ? '打中蹲防后续连' : '打中蹲防后击倒';
  return props.route.followUp?.combo ? '命中续连' : '打中直接击倒';
}
</script>

<template>
  <component :is="expandable ? 'details' : 'div'" class="loop-route">
    <component :is="expandable ? 'summary' : 'div'" class="loop-route-overview">
      <span class="loop-setup">
        <template v-if="route.throwSetup">打　</template>{{ route.setup }}
      </span>
      <span v-if="route.throwSetup" class="loop-setup">{{ route.throwSetup }}</span>
      <span v-if="route.onBlock !== undefined" class="loop-description loop-on-block">
        {{ kind === 'overhead' ? '站防' : '被防' }} <strong class="loop-frame-value" :class="frameClass(route.onBlock)">{{ formatAdvantage(route.onBlock) }}</strong>
      </span>
      <template v-if="route.baitTiming">
        <span class="loop-description loop-bait-lead" title="收招后的首个可行动帧与对手起身的帧差">
          收招先动 <strong class="loop-frame-value" :class="frameClass(route.baitTiming.wakeupLead)">{{ formatAdvantage(route.baitTiming.wakeupLead) }}</strong>
        </span>
        <span class="loop-description loop-bait-margin" title="收招后还能延迟多少帧拉防">
          防 {{ invincibleStartup }}F 无敌余量
          <strong class="loop-frame-value" :class="route.baitTiming.guardMargin === 0 ? 'loop-frame-limit' : frameClass(route.baitTiming.guardMargin)">{{ formatAdvantage(route.baitTiming.guardMargin) }}</strong><template v-if="route.baitTiming.guardMargin === 0">（极限）</template>
        </span>
      </template>
      <span v-if="route.resources.length" class="loop-condition loop-resources">
        {{ route.resources.map(resource => resourceLabels[resource]).join(' · ') }}
      </span>
      <span v-if="expandable && route.trade" class="loop-condition loop-trade-preview">相杀</span>
      <span v-if="route.cornerOnly" class="loop-condition">版边限定</span>
    </component>
    <div v-if="route.trade" class="loop-trade">
      <p class="loop-condition">第 {{ route.trade.frame }}F 相杀 · 对 {{ opponentStartup }}F 抢招</p>
      <template v-if="route.trade.estimate">
        <p class="loop-description loop-trade-advantage">
          <template v-if="route.trade.referenceCharacter">参考 · </template>对 {{ route.trade.referenceCharacter ? `${route.trade.referenceCharacter} ` : '' }}{{ route.trade.opponentInput }} 相杀后
          <strong class="loop-frame-value" :class="frameClass(route.trade.estimate.advantage)">{{ formatAdvantage(route.trade.estimate.advantage) }}</strong>
        </p>
        <details class="loop-details">
          <summary>相杀帧差</summary>
          <p>双方命中硬直各加 2F 算打康。我方造成 {{ route.trade.estimate.causedHitstun }}F − 对方造成
            {{ route.trade.estimate.receivedHitstun }}F = {{ formatAdvantage(route.trade.estimate.advantage) }}。</p>
          <p v-if="route.trade.estimate.usesBlockstun">缺少命中硬直的一方用防御硬直估算。</p>
        </details>
      </template>
      <p v-else class="loop-description">
        <strong class="loop-frame-limit">相杀后帧差待确认。</strong>
        {{ route.trade.opponentInput ? '招式硬直数据不足。' : '请选择对应发生帧的对手招式。' }}
      </p>
    </div>
    <template v-if="route.followUp">
      <p class="loop-conversion">
        <span>{{ followUpLabel() }}</span>
        <strong v-if="route.followUp.combo">{{ route.followUp.continuation ?? route.followUp.combo.input }}</strong>
      </p>
      <p class="loop-next">
        <strong>{{ enderLabel(route.followUp.ender) }}</strong>
        <span v-if="repeatsKnockdown(route.followUp.ender)">复现击倒后重复本轮</span>
        <button v-else type="button" @click="$emit('selectKnockdown', route.followUp.ender.preset)">切到此击倒</button>
      </p>
      <p v-if="route.followUp.ender.variableFrames || route.followUp.variableContact" class="loop-condition">击倒帧数随命中条件变化</p>
      <details v-if="route.followUp.combo" class="loop-details">
        <summary>连段条件</summary>
        <p>{{ route.followUp.combo.when }}</p>
        <a v-if="route.followUp.combo.source" :href="route.followUp.combo.source.url" target="_blank" rel="noopener noreferrer">
          {{ route.followUp.combo.source.label }}
        </a>
      </details>
    </template>
    <p v-else class="loop-description">暂无可确认的击倒收尾。</p>
    <p v-if="route.throwEnder" class="loop-next loop-throw-next">
      <span>投中</span>
      <strong>{{ enderLabel(route.throwEnder) }}</strong>
      <span v-if="repeatsKnockdown(route.throwEnder)">重复本轮</span>
      <button v-else type="button" @click="$emit('selectKnockdown', route.throwEnder.preset)">切到投击倒</button>
    </p>
  </component>
</template>

<style scoped>
.loop-route { display: grid; gap: var(--space-xs); }
.loop-route p { margin: 0; }
.loop-route-overview > span { display: block; }
.loop-route-overview > span + span { margin-top: var(--space-xs); }
summary.loop-route-overview { cursor: pointer; }
summary.loop-route-overview > span:first-child { display: inline; }
details.loop-route[open] > summary { margin-bottom: var(--space-xs); }
details.loop-route[open] .loop-trade-preview { display: none; }
.loop-description, .loop-condition, .loop-details { color: var(--color-text-secondary); font-size: var(--font-size-sm); }
.loop-condition { color: var(--color-warning); }
.loop-frame-value { font-variant-numeric: tabular-nums; font-weight: 700; white-space: nowrap; }
.loop-frame-limit { color: var(--color-warning); }
.loop-setup { font-weight: 600; }
.loop-conversion { display: grid; font-size: var(--font-size-sm); }
.loop-conversion span { color: var(--color-text-secondary); }
.loop-next { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--space-xs) var(--space-sm); font-size: var(--font-size-sm); }
.loop-next strong { color: var(--color-positive); }
.loop-next button { padding: 0; border: 0; background: none; color: var(--color-accent-hover); font: inherit; text-decoration: underline; cursor: pointer; }
.loop-details summary { cursor: pointer; width: fit-content; }
.loop-throw-next { padding-top: var(--space-xs); border-top: 1px solid var(--color-border); }
</style>
