<script setup lang="ts">
import { computed } from "vue";
import { Check, Clapperboard, MousePointerClick, RotateCcw, ShieldCheck, ShieldQuestion, Footprints } from "lucide-vue-next";
import type { PlanEvaluation, RouteAssessment } from "../model/planner";
import { PREVIEW_ROUNDS } from "../model/projection";

const props = defineProps<{
  historyCount: number;
  evaluations: readonly PlanEvaluation[];
  selectedId: string | null;
  draftLength: number;
  previewIndex: number;
  assessment: RouteAssessment | null;
  confirming?: boolean;
}>();

const currentProjection = computed(() =>
  props.assessment?.rounds[props.previewIndex]?.projection ?? null);
const touchedLabels = computed(() => currentProjection.value?.touchedGuardIds.join("、") ?? "");
const selectedEvaluation = computed(() =>
  props.evaluations.find((item) => item.plan.id === props.selectedId) ?? null);
const recommendDisabled = computed(() => !selectedEvaluation.value?.feasible);

const emit = defineEmits<{
  select: [id: string];
  recommend: [];
  clear: [];
  wait: [];
  round: [index: number];
  confirm: [];
}>();

const startLabels = ["起① · 最近四条第 1–3 条", "起② · 最近四条第 2–4 条"];
</script>

<template>
  <section class="status-section projection-section" id="projection-planner" data-projection-planner
    aria-labelledby="projection-heading">
    <div class="section-heading">
      <h2 id="projection-heading"><Clapperboard :size="15" />光影投影编排</h2>
      <span class="plan-count" data-feasible-count>{{ evaluations.filter((item) => item.feasible).length }} 个可行</span>
    </div>

    <p v-if="historyCount < 4" class="projection-hint">
      已记录 {{ historyCount }}/4 次移动；满四条后会列出全部“连续三条 × 两个标记格”的起放方案。
    </p>

    <template v-else>
      <div class="plan-summary" data-plan-summary>
        全部起放方案：2 个起点 × 2 个标记格；
        <strong data-feasible-count>{{ evaluations.filter((item) => item.feasible).length }} 个满足三条件</strong>
      </div>
      <ul v-if="evaluations.some((item) => item.feasible)" class="feasible-id-list" data-feasible-plan-list>
        <li v-for="item in evaluations.filter((candidate) => candidate.feasible)" :key="`ok-${item.plan.id}`"
          :data-feasible-plan-id="item.plan.id">
          起{{ item.plan.startOffset + 1 }} · {{ item.plan.placementLabel }}
        </li>
      </ul>
      <div class="plan-list" role="list" aria-label="满足近岗查看投影、远岗继续巡查、三轮内踏上软垫的起放方案">
        <button v-for="item in evaluations" :key="item.plan.id" type="button" class="plan-card"
          :class="{ feasible: item.feasible, selected: selectedId === item.plan.id }"
          :aria-pressed="selectedId === item.plan.id" :data-plan-id="item.plan.id"
          :data-projection-plan="item.plan.id" :data-start-index="item.plan.startOffset + 1"
          :data-placement-index="item.plan.placementId.endsWith('1') ? 1 : 2"
          :data-feasible="item.feasible || undefined" @click="emit('select', item.plan.id)">
          <span class="plan-title">
            <strong>{{ startLabels[item.plan.startOffset] }}</strong>
            <em>{{ item.plan.placementLabel }}</em>
          </span>
          <span v-if="item.feasible" class="plan-badges">
            <span><ShieldQuestion :size="12" />近岗诱导</span>
            <span><ShieldCheck :size="12" />远岗巡逻</span>
            <span><Footprints :size="12" />第{{ item.reachedAt }}轮到垫</span>
          </span>
          <span v-else class="plan-reason">{{ item.reason ?? '三条件不能同时成立' }}</span>
        </button>
      </div>

      <div v-if="selectedId" class="preview-studio">
        <div class="preview-actions">
          <button type="button" class="mini" :disabled="recommendDisabled" @click="emit('recommend')">填入可行走法</button>
          <button type="button" class="mini" :disabled="draftLength >= PREVIEW_ROUNDS" @click="emit('wait')">加等待</button>
          <button type="button" class="mini ghost" @click="emit('clear')"><RotateCcw :size="12" />清空</button>
        </div>
        <p class="click-hint"><MousePointerClick :size="13" />在地图高亮落点中点选走法，可用轮次标签逐轮核对。</p>

        <p v-if="currentProjection?.lastHitWall" class="wall-note" data-projection-wall>
          投影撞墙：该条指令已消耗，后续从真实落点继续。
        </p>
        <p v-if="touchedLabels" class="touch-note" data-projection-identified>
          守卫 {{ touchedLabels }} 已碰到并识破投影，正在转追真实脚步。
        </p>

        <div class="round-tabs" role="tablist" aria-label="预演轮次">
          <button v-for="round in PREVIEW_ROUNDS + 1" :key="round - 1" type="button" role="tab"
            :aria-selected="previewIndex === round - 1" :disabled="round - 1 > draftLength"
            :class="{ active: previewIndex === round - 1 }"
            @click="emit('round', round - 1)">
            {{ round === 1 ? '起' : `第${round - 1}轮` }}
          </button>
        </div>

        <ul v-if="assessment" class="assessment">
          <li :class="{ ok: assessment.nearEngaged }"><i />近岗介入投影</li>
          <li :class="{ ok: assessment.farPatrol }"><i />远岗全程巡逻</li>
          <li :class="{ ok: assessment.reached }"><i />已踏上指定软垫</li>
          <li :class="{ ok: assessment.safe }"><i />未被截获</li>
        </ul>

        <button type="button" class="confirm-preview" :disabled="!assessment?.valid || confirming"
          data-confirm-preview @click="emit('confirm')">
          <Check :size="15" />
          {{ assessment?.valid ? `确认并执行 ${draftLength} 轮真实行动` : '请编满三轮且四项核对成立' }}
        </button>
        <p class="sandbox-note">当前地图与情报均为预演；确认前不会推进真实任务。</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.projection-section h2 { display: inline-flex; align-items: center; gap: 7px; }
.plan-count { color: var(--lime); font-size: 11px; border: 1px solid #526044; padding: 3px 7px; }
.projection-hint { margin-top: 12px; color: var(--muted); font-size: 12px; line-height: 1.6; }
.plan-summary { margin-top: 11px; color: var(--muted); font-size: 11px; line-height: 1.6; }
.plan-summary strong { color: var(--lime); font-weight: 700; }
.feasible-id-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.feasible-id-list li { border: 1px solid #526044; background: #2d3824; color: var(--lime); font-size: 11px; font-weight: 700; padding: 4px 7px; }
.plan-list { display: grid; gap: 8px; margin-top: 13px; }
.plan-card { width: 100%; text-align: left; border: 1px solid var(--edge); background: #171c1d; padding: 10px; display: grid; gap: 7px; }
.plan-card:hover { border-color: var(--cyan); }
.plan-card.selected { border-color: var(--lime); box-shadow: inset 0 0 0 1px var(--lime); }
.plan-card.feasible { border-left: 3px solid var(--lime); }
.plan-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; }
.plan-title strong { font-weight: 650; }
.plan-title em { font-style: normal; color: var(--cyan); border: 1px solid #3d5b54; padding: 1px 5px; white-space: nowrap; }
.plan-badges { display: flex; flex-wrap: wrap; gap: 5px; }
.plan-badges span { display: inline-flex; align-items: center; gap: 3px; color: var(--lime); background: #2d3824; font-size: 10px; padding: 2px 5px; }
.plan-reason { color: var(--muted); font-size: 11px; line-height: 1.45; }
.preview-studio { margin-top: 13px; padding-top: 12px; border-top: 1px solid var(--edge); display: grid; gap: 10px; }
.preview-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.mini { min-height: 30px; padding: 0 8px; border: 1px solid var(--edge); background: #202728; font-size: 11px; display: inline-flex; align-items: center; gap: 4px; }
.mini:hover:not(:disabled) { border-color: var(--cyan); }
.mini.ghost { background: transparent; }
.click-hint { color: var(--muted); font-size: 11px; line-height: 1.55; display: flex; gap: 5px; align-items: flex-start; }
.click-hint svg { flex: 0 0 auto; margin-top: 2px; }
.round-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.wall-note, .touch-note { font-size: 11px; line-height: 1.5; padding: 7px 8px; border-left: 2px solid var(--warn); background: #3a2a24; color: var(--warn); }
.touch-note { border-left-color: #c7a6ff; background: #2c2440; color: #d8c4ff; }
.round-tabs button { min-height: 30px; border: 1px solid var(--edge); background: #171c1d; font-size: 11px; }
.round-tabs button.active { background: var(--cyan); color: #14201d; border-color: var(--cyan); font-weight: 700; }
.assessment { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; font-size: 11px; color: var(--muted); }
.assessment li { display: flex; align-items: center; gap: 6px; }
.assessment i { width: 7px; height: 7px; border-radius: 50%; background: #69736d; flex: 0 0 auto; }
.assessment li.ok { color: var(--lime); }
.assessment li.ok i { background: var(--lime); box-shadow: 0 0 5px #e0f68e88; }
.confirm-preview { min-height: 42px; border: 1px solid var(--lime); background: var(--lime); color: var(--ink); font-weight: 700; font-size: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 7px; }
.confirm-preview:disabled { background: #2a302c; border-color: var(--edge); color: var(--muted); box-shadow: none; }
.sandbox-note { color: var(--muted); font-size: 10px; line-height: 1.5; text-align: center; }
</style>
