<script setup lang="ts">
import { getMoveDisplayName } from '../i18n';
import type { OkiLoopEnder, OkiLoopMidscreenMode, OkiLoopPosition, OkiLoopRecommendation } from '../utils/okiLoopRecommendations';
import type { OkiKnockdownPreset } from '../utils/okiPressure';

const props = defineProps<{
  recommendations: OkiLoopRecommendation[];
  fixedEnder?: OkiLoopEnder;
  currentKnockdown: OkiKnockdownPreset | null;
  advantage: number;
  opponentStartup: number;
  invincibleStartup: number;
}>();

const position = defineModel<OkiLoopPosition>('position', { required: true });
const midscreenMode = defineModel<OkiLoopMidscreenMode>('midscreenMode', { required: true });

defineEmits<{ selectKnockdown: [preset: OkiKnockdownPreset] }>();

const positionLabels = { corner: '版边压制', midscreen: '版中压制' } as const;
const midscreenModeLabels = { unrestricted: '不限资源', meterless: '不耗资源', directDash: '前冲直出' } as const;

const labels = {
  strikeThrow: { title: '打投二择', when: '贴身时，同一前置接打或投', empty: '暂无被防至少 -3F 的打投组合。' },
  checkMash: { title: '打乱动', when: '抢先截住起身普通技', empty: '暂无能截住抢招且被防至少 -3F 的路线。' },
  baitReversal: { title: '防凹', when: '挡住可格挡的起身无敌技再确反', empty: '' },
  overhead: { title: '打中段', when: '抓习惯起身蹲防的对手', empty: '暂无满足时机且被防至少 -3F 的中段。' },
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

function followUpLabel(card: OkiLoopRecommendation): string {
  if (card.kind === 'baitReversal') return '挡住后确反';
  if (card.trade) return card.followUp?.combo ? '打中蹲防后续连' : '打中蹲防后击倒';
  return card.followUp?.combo ? '命中续连' : '打中直接击倒';
}
</script>

<template>
  <section class="oki-loop-recommendations" aria-labelledby="oki-loop-title">
    <header class="loop-header">
      <h3 id="oki-loop-title">循环压起身 · 自动推荐</h3>
      <p>
        {{ currentKnockdown ? getMoveDisplayName(currentKnockdown) : '自定义击倒' }}
        <strong>+{{ advantage }}F</strong>
        <template v-if="fixedEnder"> · 优先收尾 <strong>{{ enderLabel(fixedEnder) }}</strong></template>
      </p>
    </header>

    <div class="loop-controls">
      <div class="loop-position-switch" role="group" aria-label="压制位置">
        <button v-for="(label, key) in positionLabels" :key="key" type="button" :data-position="key"
          :aria-pressed="position === key" aria-controls="oki-loop-grid" @click="position = key">
          {{ label }}
        </button>
      </div>
      <div v-if="position === 'midscreen'" class="loop-midscreen-switch" role="group" aria-label="版中打法">
        <button v-for="(label, key) in midscreenModeLabels" :key="key" type="button" :data-mode="key"
          :aria-pressed="midscreenMode === key" aria-controls="oki-loop-grid" @click="midscreenMode = key">
          {{ label }}
        </button>
      </div>
    </div>

    <div id="oki-loop-grid" class="loop-grid">
      <article v-for="card in recommendations" :key="card.kind" :data-kind="card.kind" class="loop-card">
        <h4>{{ labels[card.kind].title }}</h4>
        <p class="loop-description">
          {{ labels[card.kind].when }}
          <template v-if="card.kind === 'checkMash'">（{{ opponentStartup }}F）</template>
          <template v-else-if="card.kind === 'baitReversal'">（{{ invincibleStartup }}F）</template>
        </p>

        <template v-if="card.setup">
          <p class="loop-setup">
            <template v-if="card.throwSetup">打　</template>{{ card.setup }}
          </p>
          <p v-if="card.throwSetup" class="loop-setup">{{ card.throwSetup }}</p>
          <p v-if="card.onBlock !== undefined" class="loop-description loop-on-block">
            {{ card.kind === 'overhead' ? '站防' : '被防' }} {{ formatAdvantage(card.onBlock) }}
          </p>
          <div v-if="card.trade" class="loop-trade">
            <p class="loop-condition">第 {{ card.trade.frame }}F 相杀 · 对 {{ opponentStartup }}F 抢招</p>
            <template v-if="card.trade.estimate">
              <p class="loop-description">
                对 {{ card.trade.opponentInput }} 相杀后 {{ formatAdvantage(card.trade.estimate.advantage) }}
              </p>
              <details class="loop-details">
                <summary>相杀帧差</summary>
                <p>双方命中硬直各加 2F 算打康。我方造成 {{ card.trade.estimate.causedHitstun }}F − 对方造成
                  {{ card.trade.estimate.receivedHitstun }}F = {{ formatAdvantage(card.trade.estimate.advantage) }}。</p>
                <p v-if="card.trade.estimate.usesBlockstun">缺少命中硬直的一方用防御硬直估算。</p>
              </details>
            </template>
            <p v-else class="loop-description">
              {{ card.trade.opponentInput ? '招式硬直数据不足，帧差待确认。' : '选择对应发生帧的对手招式后计算帧差。' }}
            </p>
          </div>
          <p v-if="card.cornerOnly" class="loop-condition">版边限定</p>
          <template v-if="card.followUp">
            <p class="loop-conversion">
              <span>{{ followUpLabel(card) }}</span>
              <strong v-if="card.followUp.combo">{{ card.followUp.continuation ?? card.followUp.combo.input }}</strong>
            </p>
            <p class="loop-next">
              <strong>{{ enderLabel(card.followUp.ender) }}</strong>
              <span v-if="repeatsKnockdown(card.followUp.ender)">复现击倒后重复本轮</span>
              <button v-else type="button" @click="$emit('selectKnockdown', card.followUp.ender.preset)">切到此击倒</button>
            </p>
            <p v-if="card.followUp.ender.variableFrames || card.followUp.variableContact" class="loop-condition">击倒帧数随命中条件变化</p>
            <details v-if="card.followUp.combo" class="loop-details">
              <summary>连段条件</summary>
              <p>{{ card.followUp.combo.when }}</p>
              <a v-if="card.followUp.combo.source" :href="card.followUp.combo.source.url" target="_blank" rel="noopener noreferrer">
                {{ card.followUp.combo.source.label }}
              </a>
            </details>
          </template>
          <p v-else class="loop-description">暂无可确认的击倒收尾。</p>
          <p v-if="card.throwEnder" class="loop-next loop-throw-next">
            <span>投中</span>
            <strong>{{ enderLabel(card.throwEnder) }}</strong>
            <span v-if="repeatsKnockdown(card.throwEnder)">重复本轮</span>
            <button v-else type="button" @click="$emit('selectKnockdown', card.throwEnder.preset)">切到投击倒</button>
          </p>
        </template>
        <p v-else-if="position === 'corner'" class="loop-description">{{ labels[card.kind].empty }}</p>
        <p v-else-if="midscreenMode === 'directDash'" class="loop-description">暂无帧数达标的前冲直出路线。</p>
        <p v-else-if="midscreenMode === 'meterless'" class="loop-description">暂无帧数达标的不耗资源追身路线。</p>
        <p v-else class="loop-description">暂无时机和被防帧数都达标的追身路线。</p>
      </article>
    </div>
    <p v-if="position === 'midscreen'" class="loop-description loop-footnote">
      <template v-if="midscreenMode === 'directDash'">普通前冲或双前冲后立刻出招，不消耗斗气和超必杀槽。 </template>
      <template v-else-if="midscreenMode === 'meterless'">按不消耗斗气和超必杀槽筛选。 </template>
      版中候选按追身动作和帧数匹配，原地受身和后受身的命中距离待实测。
    </p>
    <p v-else class="loop-description loop-footnote">时机按帧数估算。训练时确认距离、受身方式、斗气和收尾后的击倒帧数。</p>
  </section>
</template>

<style scoped>
.oki-loop-recommendations {
  margin: var(--space-lg) 0 var(--space-md);
}

.loop-header { margin-bottom: var(--space-sm); }
.loop-header h3 { margin: 0 0 var(--space-xs); font-size: 1.1rem; }
.loop-header p { margin: 0; color: var(--color-text-secondary); }
.loop-header strong { color: var(--color-text-primary); }

.loop-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs) var(--space-md);
  margin-bottom: var(--space-sm);
}

.loop-position-switch, .loop-midscreen-switch {
  display: flex;
  gap: var(--space-xs);
}

.loop-controls button {
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-card);
  color: var(--color-text-primary);
  font: inherit;
  cursor: pointer;
}

.loop-controls button[aria-pressed="true"] {
  border-color: var(--color-accent);
  background: var(--color-accent-light);
}

.loop-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-sm);
}

.loop-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  min-width: 0;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-card);
  overflow-wrap: anywhere;
}

.loop-card h4 { margin: 0; }
.loop-card p { margin: 0; }
.loop-description, .loop-condition, .loop-details { color: var(--color-text-secondary); font-size: var(--font-size-sm); }
.loop-condition { color: var(--color-warning); }
.loop-setup { font-weight: 600; }
.loop-conversion { display: grid; font-size: var(--font-size-sm); }
.loop-conversion span { color: var(--color-text-secondary); }
.loop-next { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--space-xs) var(--space-sm); font-size: var(--font-size-sm); }
.loop-next strong { color: var(--color-positive); }
.loop-next button { padding: 0; border: 0; background: none; color: var(--color-accent-hover); font: inherit; text-decoration: underline; cursor: pointer; }
.loop-details summary { cursor: pointer; width: fit-content; }
.loop-throw-next { padding-top: var(--space-xs); border-top: 1px solid var(--color-border); }
.loop-footnote { margin: var(--space-xs) 0 0; }

@media (max-width: 1050px) {
  .loop-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 550px) {
  .loop-grid { grid-template-columns: 1fr; }
}
</style>
