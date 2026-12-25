<script setup lang="ts">
import { ref } from 'vue';
import OkiLoopRoute from './OkiLoopRoute.vue';
import { getMoveDisplayName } from '../i18n';
import type { OkiLoopEnder, OkiLoopKind, OkiLoopMode, OkiLoopPosition, OkiLoopRecommendation } from '../utils/okiLoopRecommendations';
import type { OkiKnockdownPreset } from '../utils/okiPressure';

defineProps<{
  recommendations: OkiLoopRecommendation[];
  fixedEnder?: OkiLoopEnder;
  currentKnockdown: OkiKnockdownPreset | null;
  advantage: number;
  opponentStartup: number;
  invincibleStartup: number;
}>();

const position = defineModel<OkiLoopPosition>('position', { required: true });
const mode = defineModel<OkiLoopMode>('mode', { required: true });

defineEmits<{ selectKnockdown: [preset: OkiKnockdownPreset] }>();

const positionLabels = { corner: '版边压制', midscreen: '版中压制' } as const;
const modeLabels = { unrestricted: '不限资源', meterless: '不耗资源', directDash: '前冲直出' } as const;

const labels = {
  strikeThrow: { title: '打投二择', when: '贴身时，同一前置接打或投', empty: '暂无被防至少 -3F 的打投组合。' },
  checkMash: { title: '打乱动', when: '抢先截住起身普通技', empty: '暂无能截住抢招且被防至少 -3F 的路线。' },
  baitReversal: { title: '防凹', when: '挡住可格挡的起身无敌技再确反', empty: '当前状态来不及防御或退构挡住起身无敌技。' },
  overhead: { title: '打中段', when: '抓习惯起身蹲防的对手', empty: '暂无满足时机且被防至少 -3F 的中段。' },
};

function enderLabel({ preset }: OkiLoopEnder): string {
  return `${preset.input || getMoveDisplayName(preset)} +${preset.advantages[0]}F`;
}

const openedAlternatives = ref<Partial<Record<OkiLoopKind, boolean>>>({});

function toggleAlternatives(kind: OkiLoopKind, event: Event) {
  openedAlternatives.value[kind] = (event.currentTarget as HTMLDetailsElement).open;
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
      <div class="loop-mode-switch" role="group" :aria-label="position === 'corner' ? '版边打法' : '版中打法'">
        <button v-for="(label, key) in modeLabels" :key="key" type="button" :data-mode="key"
          :aria-pressed="mode === key" aria-controls="oki-loop-grid" @click="mode = key">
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

        <OkiLoopRoute
          v-if="card.primary"
          :kind="card.kind"
          :route="card.primary"
          :current-knockdown="currentKnockdown"
          :advantage="advantage"
          :opponent-startup="opponentStartup"
          :invincible-startup="invincibleStartup"
          @select-knockdown="$emit('selectKnockdown', $event)"
        />
        <p v-else-if="card.kind === 'baitReversal'" class="loop-description">{{ labels[card.kind].empty }}</p>
        <p v-else-if="mode === 'directDash'" class="loop-description">暂无帧数达标的前冲直出路线。</p>
        <p v-else-if="mode === 'meterless'" class="loop-description">暂无帧数达标的不耗资源路线。</p>
        <p v-else-if="position === 'corner'" class="loop-description">{{ labels[card.kind].empty }}</p>
        <p v-else class="loop-description">暂无时机和被防帧数都达标的追身路线。</p>
        <details v-if="card.alternatives.length" class="loop-alternatives"
          @toggle="toggleAlternatives(card.kind, $event)">
          <summary>备选路线（{{ card.alternatives.length }}）</summary>
          <ul v-if="openedAlternatives[card.kind]">
            <li v-for="route in card.alternatives" :key="JSON.stringify([route.setup, route.throwSetup])">
              <OkiLoopRoute
                :kind="card.kind"
                :route="route"
                expandable
                :current-knockdown="currentKnockdown"
                :advantage="advantage"
                :opponent-startup="opponentStartup"
                :invincible-startup="invincibleStartup"
                @select-knockdown="$emit('selectKnockdown', $event)"
              />
            </li>
          </ul>
        </details>
      </article>
    </div>
    <p class="loop-description loop-footnote">
      <template v-if="mode === 'directDash'">普通前冲或双前冲后立刻出招，不消耗斗气和超必杀槽。 </template>
      <template v-else-if="mode === 'meterless'">按不消耗斗气和超必杀槽筛选。 </template>
      <template v-if="position === 'midscreen'">版中候选按追身动作和帧数匹配，原地受身和后受身的命中距离待实测。</template>
      <template v-else>时机按帧数估算。训练时确认距离、受身方式、斗气和收尾后的击倒帧数。</template>
    </p>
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

.loop-position-switch, .loop-mode-switch {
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
.loop-description { color: var(--color-text-secondary); font-size: var(--font-size-sm); }
.loop-alternatives {
  border-top: 1px solid var(--color-border);
  margin-top: var(--space-xs);
  padding-top: var(--space-xs);
}
.loop-alternatives summary {
  color: var(--color-accent-hover);
  cursor: pointer;
  font-size: var(--font-size-sm);
}
.loop-alternatives ul {
  display: grid;
  gap: var(--space-sm);
  list-style: none;
  padding: 0;
  margin: var(--space-sm) 0 0;
}
.loop-alternatives li {
  min-width: 0;
  border-bottom: 1px solid var(--color-border);
  padding-bottom: var(--space-xs);
}
.loop-footnote { margin: var(--space-xs) 0 0; }

@media (max-width: 1050px) {
  .loop-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 550px) {
  .loop-grid { grid-template-columns: 1fr; }
}
</style>
