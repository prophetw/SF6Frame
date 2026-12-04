<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getMoveDisplayName } from '../i18n';
import type { Move } from '../types';
import { formatOkiKnockdownAdvantages, type OkiKnockdownPreset } from '../utils/okiPressure';

const props = defineProps<{
  sources: { move: Move; presets: OkiKnockdownPreset[] }[];
  selected: OkiKnockdownPreset | null;
  selectedAdvantage: number;
  useCustom: boolean;
}>();
const customAdvantage = defineModel<number>('customAdvantage', { required: true });
const emit = defineEmits<{
  select: [preset: OkiKnockdownPreset, advantage: number];
  useCustom: [];
}>();

const isOpen = ref(false);
const query = ref('');
const toggleButton = ref<HTMLButtonElement | null>(null);

const categories = {
  normal: '普通技与派生',
  special: '必杀技',
  throw: '投技与系统技',
  super: '超必杀技',
} as const;
type Category = keyof typeof categories;
const variantLabels: Record<string, string> = {
  hold: '蓄力',
  perfect: '完美',
  block: '防御',
  recovery: '起身',
};
const variantSuffix = /\s*\(([^()]*)\)$/;

interface PresetRow {
  input: string;
  name: string;
  options: { preset: OkiKnockdownPreset; label: string }[];
}

const groups = computed(() => {
  const rowsByCategory = new Map<Category, Map<string, PresetRow>>();
  for (const { move, presets } of props.sources) {
    const category = move.category === 'unique' ? 'normal' : move.category;
    const rows = rowsByCategory.get(category) ?? new Map<string, PresetRow>();
    rowsByCategory.set(category, rows);
    const input = move.input.replace(/^pf\./i, '');
    const displayName = getMoveDisplayName(move);
    const sourceVariant = move.name.match(variantSuffix)?.[1];
    const localizedVariant = displayName.match(variantSuffix)?.[1];
    const variant = variantLabels[sourceVariant?.toLowerCase() ?? ''] ?? localizedVariant ?? sourceVariant;
    const name = displayName.replace(variantSuffix, '');
    const row = rows.get(input) ?? { input, name, options: [] };
    rows.set(input, row);
    for (const preset of presets) {
      const label = [row.name !== name ? displayName : variant, preset.condition].filter(Boolean).join(' · ');
      row.options.push({ preset, label });
    }
  }

  return (Object.keys(categories) as Category[]).map(category => ({
    name: categories[category],
    rows: Array.from(rowsByCategory.get(category)?.values() ?? []),
  }));
});

function normalizeSearch(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\[\]{}]/g, '');
}

const visibleGroups = computed(() => {
  const search = normalizeSearch(query.value);
  return groups.value.map(group => ({
    ...group,
    rows: group.rows.filter(row => !search || row.options.some(({ preset, label }) =>
      [
        preset.input, preset.name, getMoveDisplayName(preset), label,
        formatOkiKnockdownAdvantages(preset.advantages),
        ...preset.advantages.map(advantage => `+${advantage}F`),
      ].some(value => normalizeSearch(value).includes(search)),
    )),
  })).filter(group => group.rows.length);
});

function isSelected(preset: OkiKnockdownPreset) {
  return props.selected?.name === preset.name && props.selected.input === preset.input
    && preset.advantages.includes(props.selectedAdvantage);
}

function closePicker(restoreFocus = false) {
  isOpen.value = false;
  query.value = '';
  if (restoreFocus) toggleButton.value?.focus({ preventScroll: true });
}

watch(() => props.selected, () => closePicker());

function choose(preset: OkiKnockdownPreset, advantage: number) {
  emit('select', preset, advantage);
  closePicker(true);
}

function enableCustom() {
  emit('useCustom');
  closePicker();
}
</script>

<template>
  <div class="knockdown-picker">
    <div class="knockdown-bar">
      <div class="knockdown-current">
        <label v-if="useCustom" class="custom-kd-input">
          <span>自定义击倒</span>
          <input type="number" v-model.number="customAdvantage" min="1" max="100" />
          <span>F</span>
        </label>
        <template v-else-if="selected">
          <div class="knockdown-value">
            <code v-if="selected.input">{{ selected.input }}</code>
            <strong>+{{ selectedAdvantage }}F</strong>
          </div>
          <span class="knockdown-current-name">{{ getMoveDisplayName(selected) }}</span>
        </template>
        <span v-else class="knockdown-current-name">未选择击倒</span>
      </div>
      <div class="knockdown-actions">
        <button
          ref="toggleButton"
          type="button"
          class="knockdown-toggle"
          :aria-expanded="isOpen"
          aria-controls="knockdown-presets"
          @click="isOpen ? closePicker() : isOpen = true"
        >
          {{ isOpen ? '收起预设' : selected || useCustom ? '更换击倒' : '选择击倒' }}
        </button>
        <button v-if="!useCustom" type="button" class="custom-kd-btn" @click="enableCustom">
          自定义帧数
        </button>
      </div>
    </div>

    <div v-show="isOpen" id="knockdown-presets" class="knockdown-panel" @keydown.esc.stop="closePicker(true)">
      <input
        v-if="isOpen"
        v-model="query"
        type="search"
        class="preset-search-input"
        aria-label="搜索击倒预设"
        placeholder="搜索指令、招式或帧数"
      />
      <div v-if="isOpen && visibleGroups.length" class="knockdown-results">
        <section v-for="group in visibleGroups" :key="group.name" class="knockdown-group">
          <h3>{{ group.name }}</h3>
          <ul class="knockdown-list">
            <li v-for="row in group.rows" :key="row.input" class="knockdown-row">
              <div class="knockdown-move">
                <code>{{ row.input }}</code>
                <span>{{ row.name }}</span>
              </div>
              <div class="knockdown-options">
                <template v-for="{ preset, label } in row.options" :key="`${preset.name}-${preset.input}`">
                  <button
                    v-if="preset.advantages.length === 1"
                    type="button"
                    class="knockdown-option"
                    :aria-pressed="isSelected(preset)"
                    :aria-label="`${preset.input} ${label || '普通'} +${preset.advantages[0]}F`"
                    :title="preset.notes"
                    @click="choose(preset, preset.advantages[0])"
                  >
                    <span v-if="label || row.options.length > 1">{{ label || '普通' }}</span>
                    <strong>+{{ preset.advantages[0] }}F</strong>
                  </button>
                  <label v-else class="knockdown-option" :class="{ 'is-current': isSelected(preset) }" :title="preset.notes">
                    <span v-if="label">{{ label }}</span>
                    <select
                      :value="isSelected(preset) ? selectedAdvantage : ''"
                      :aria-label="`${preset.input} ${label} 击倒帧数`"
                      @change="choose(preset, Number(($event.target as HTMLSelectElement).value))"
                    >
                      <option value="" disabled>{{ formatOkiKnockdownAdvantages(preset.advantages) }}</option>
                      <option v-for="advantage in preset.advantages" :key="advantage" :value="advantage">+{{ advantage }}F</option>
                    </select>
                  </label>
                </template>
              </div>
            </li>
          </ul>
        </section>
      </div>
      <p v-else-if="isOpen" class="knockdown-empty" role="status">没有匹配的击倒预设</p>
    </div>
  </div>
</template>

<style scoped>
.knockdown-picker {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-card);
}

.knockdown-bar,
.knockdown-actions,
.knockdown-value,
.custom-kd-input {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}

.knockdown-bar {
  justify-content: space-between;
  gap: var(--space-sm) var(--space-md);
  padding: var(--space-md);
}

.knockdown-current {
  min-width: 0;
}

.knockdown-actions,
.knockdown-value,
.custom-kd-input {
  gap: var(--space-sm);
}

.knockdown-value code,
.knockdown-move code {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.knockdown-value strong,
.knockdown-option[aria-pressed="true"] strong,
.knockdown-option.is-current select {
  color: var(--color-positive);
}

.knockdown-current-name,
.knockdown-move span,
.knockdown-empty {
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  overflow-wrap: anywhere;
}

.knockdown-toggle,
.custom-kd-btn,
.knockdown-option {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-tertiary);
  color: var(--color-text-primary);
  cursor: pointer;
}

.knockdown-toggle,
.custom-kd-btn {
  min-height: 38px;
  padding: 0 var(--space-sm);
}

.knockdown-toggle {
  font-weight: 600;
  background: var(--color-accent-light);
  color: var(--color-accent);
}

.custom-kd-input input {
  width: 64px;
  text-align: center;
  font-family: var(--font-mono);
}

.knockdown-panel {
  padding: var(--space-sm) var(--space-md) var(--space-md);
  border-top: 1px solid var(--color-border);
}

.preset-search-input {
  width: 100%;
  margin-bottom: var(--space-sm);
  font-size: max(16px, var(--font-size-sm));
}

.knockdown-results {
  max-height: min(27rem, 55vh);
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scrollbar-gutter: stable;
}

.knockdown-group + .knockdown-group {
  margin-top: var(--space-sm);
}

.knockdown-group h3 {
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background: var(--color-bg-tertiary);
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
}

.knockdown-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: var(--space-lg);
  margin: 0;
  padding: 0;
  list-style: none;
}

.knockdown-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs) var(--space-sm);
  padding: var(--space-xs) var(--space-sm);
  border-bottom: 1px solid var(--color-border-light);
}

.knockdown-move {
  display: flex;
  min-width: 0;
  flex-direction: column;
}

.knockdown-options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-inline-start: auto;
}

.knockdown-option {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  min-height: 34px;
  padding: 0 var(--space-xs);
  font-size: var(--font-size-sm);
}

.knockdown-option span {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
}

.knockdown-option strong,
.knockdown-option select {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.knockdown-option select {
  width: auto;
  padding: 0 var(--space-xs);
  border: 0;
  background: transparent;
  font-size: inherit;
}

.knockdown-option select option {
  background: var(--color-bg-secondary);
  color: var(--color-text-primary);
}

.knockdown-toggle:hover,
.custom-kd-btn:hover,
.knockdown-option:hover,
.knockdown-option:focus-within {
  border-color: var(--color-accent);
}

.knockdown-option[aria-pressed="true"],
.knockdown-option.is-current {
  border-color: var(--color-positive);
}

.knockdown-empty {
  margin: 0;
  padding: var(--space-sm);
}

@media (max-width: 768px) {
  .knockdown-list {
    grid-template-columns: minmax(0, 1fr);
  }

  .knockdown-bar,
  .knockdown-panel {
    padding: var(--space-sm);
  }

  .knockdown-option {
    min-height: 40px;
  }
}
</style>
