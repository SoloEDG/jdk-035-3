<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { Aperture, RotateCcw } from "lucide-vue-next";
import { archive, MapLegend, SceneMap } from "@/features/map";
import { keyboardIntent, PlayerControls, resolveCommand } from "@/features/player";
import { PatrolPanel } from "@/features/patrol";
import { AlertPanel, visibleCells } from "@/features/alert";
import { EventLog, MissionPanel, phaseLabels } from "@/features/mission";
import {
  assessRoute,
  evaluateProjectionPlans,
  projectionPlacements,
  ProjectionPlanner,
  type RouteStep
} from "@/features/projection";
import type { Cell } from "@/shared/grid";
import { sameCell } from "@/shared/grid";
import type { Command as GameCommand, Stance } from "@/shared/world";
import { applyCommand, startSession, type Session } from "./session";

const session = shallowRef(startSession());
const selectedPlanId = ref<string | null>(null);
const draft = ref<RouteStep[]>([]);
const previewIndex = ref(0);

const finished = computed(() => session.value.objective.phase === "escaped" || session.value.objective.phase === "caught");
const evaluations = computed(() => evaluateProjectionPlans(session.value, archive));
const selectedEvaluation = computed(() =>
  evaluations.value.find((item) => item.plan.id === selectedPlanId.value) ?? null);
const assessment = computed(() => selectedEvaluation.value
  ? assessRoute(session.value, selectedEvaluation.value.plan, draft.value, archive)
  : null);
const inspectedSession = computed<Session>(() =>
  assessment.value?.rounds[previewIndex.value] ?? session.value);

const mapGuards = computed(() => inspectedSession.value.guards.map((guard) => ({
  id: guard.route.id, cell: guard.cell, facing: guard.facing, mode: guard.mode, target: guard.target
})));
const visibility = computed(() => visibleCells(archive, mapGuards.value));
const markers = computed(() => projectionPlacements(archive));
const routeCells = computed<Cell[]>(() =>
  assessment.value?.rounds.slice(1).map((round) => round.actor.cell) ?? []);

const moveCommands: readonly GameCommand[] = [
  { type: "move", direction: "north" },
  { type: "move", direction: "east" },
  { type: "move", direction: "south" },
  { type: "move", direction: "west" }
];

const legalTargets = computed<Cell[]>(() => {
  if (!selectedEvaluation.value || previewIndex.value >= 3) return [];
  const base = assessment.value?.rounds[previewIndex.value] ?? session.value;
  const occupied = base.guards.map((guard) => guard.cell);
  const stancesToShow: readonly Stance[] = [session.value.actor.stance, "crouch", "walk", "dash"];
  return stancesToShow.flatMap((stance) => {
    const actor = { ...base.actor, stance };
    return moveCommands.flatMap((command) => {
      const movement = resolveCommand(archive, actor, command, occupied);
      return movement ? movement.crossed : [];
    });
  });
});

function resetPlanner() {
  selectedPlanId.value = null;
  draft.value = [];
  previewIndex.value = 0;
}

function send(command: GameCommand) {
  session.value = applyCommand(session.value, command);
  resetPlanner();
}

function setStance(stance: Stance) {
  if (finished.value) return;
  session.value = { ...session.value, actor: { ...session.value.actor, stance } };
}

function onKeydown(event: KeyboardEvent) {
  const intent = keyboardIntent(event);
  if (!intent?.command && !intent?.stance) return;
  event.preventDefault();
  if (intent.command) send(intent.command);
  if (intent.stance) setStance(intent.stance);
}

function selectPlan(id: string) {
  selectedPlanId.value = id;
  draft.value = [];
  previewIndex.value = 0;
}

function recommendRoute() {
  if (!selectedEvaluation.value?.feasible) return;
  draft.value = [...selectedEvaluation.value.route];
  previewIndex.value = 3;
}

function clearDraft() {
  draft.value = [];
  previewIndex.value = 0;
}

function addWait() {
  if (draft.value.length >= 3 || !selectedEvaluation.value) return;
  if (previewIndex.value < draft.value.length) draft.value = draft.value.slice(0, previewIndex.value);
  draft.value = [...draft.value, { command: { type: "wait" }, stance: session.value.actor.stance }];
  previewIndex.value = draft.value.length;
}

function showRound(index: number) {
  previewIndex.value = Math.max(0, Math.min(index, draft.value.length));
}

function stepForClickedCell(cell: Cell): RouteStep | null {
  if (!selectedEvaluation.value || previewIndex.value >= 3) return null;
  const base = assessment.value?.rounds[previewIndex.value] ?? session.value;
  const occupied = base.guards.map((guard) => guard.cell);
  const preferredStance = session.value.actor.stance;
  const stancesToTry: readonly Stance[] = [preferredStance, "dash", "walk", "crouch"];
  for (const stance of stancesToTry) {
    const actor = { ...base.actor, stance };
    for (const command of moveCommands) {
      const movement = resolveCommand(archive, actor, command, occupied);
      if (movement?.crossed.some((crossed) => sameCell(crossed, cell))) {
        return { command, stance };
      }
    }
  }
  return null;
}

function onMapCellClick(cell: Cell) {
  const step = stepForClickedCell(cell);
  if (!step) return;
  if (previewIndex.value < draft.value.length) draft.value = draft.value.slice(0, previewIndex.value);
  draft.value = [...draft.value, step].slice(0, 3);
  previewIndex.value = draft.value.length;
}

function confirmPreview() {
  if (!selectedEvaluation.value || !assessment.value?.valid) return;
  let current = session.value;
  draft.value.forEach((step, index) => {
    current = applyCommand(current, step.command, index === 0
      ? { startProjection: selectedEvaluation.value!.plan, stance: step.stance }
      : { stance: step.stance });
  });
  session.value = current;
  resetPlanner();
}

function resetSession() {
  session.value = startSession();
  resetPlanner();
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <header class="masthead">
    <div class="masthead-inner">
      <div class="wordmark"><Aperture :size="23" /><span>NIGHT CIRCUIT</span><small>午夜回路</small></div>
      <button class="reset" type="button" @click="resetSession"><RotateCcw :size="15" />重开</button>
    </div>
  </header>
  <main class="workspace">
    <div class="heading">
      <h1>{{ archive.name }}</h1>
      <span class="turn" data-turn>回合 <b>{{ String(session.turn).padStart(2, '0') }}</b></span>
    </div>
    <div class="workspace-columns">
      <section class="board" aria-label="行动区">
        <div v-if="selectedEvaluation" class="preview-banner" data-preview-banner>
          光影预演 · {{ selectedEvaluation.plan.id }} · 正在核对第 {{ previewIndex }} 轮（不会推进真实任务）
        </div>
        <SceneMap :level="archive" :player="inspectedSession.actor" :guards="mapGuards" :visibility="visibility"
          :secured="inspectedSession.objective.securedAt !== null"
          :projection-cell="inspectedSession.projection?.cell ?? null"
          :projection-facing="inspectedSession.projection?.facing"
          :projection-identified="inspectedSession.projection?.identified"
          :markers="markers" :route-cells="routeCells" :legal-targets="legalTargets"
          :interactive="!!selectedEvaluation" @select-cell="onMapCellClick" />
        <MapLegend />
        <PlayerControls :actor="session.actor" :finished="finished" @command="send" @stance="setStance" />
        <p v-if="finished" class="outcome" :class="session.objective.phase" role="status">{{ phaseLabels[session.objective.phase] }}</p>
      </section>
      <aside class="telemetry" aria-label="任务情报">
        <MissionPanel :objective="inspectedSession.objective" />
        <ProjectionPlanner :history-count="session.history.length" :evaluations="evaluations"
          :selected-id="selectedPlanId" :draft-length="draft.length" :preview-index="previewIndex"
          :assessment="assessment" @select="selectPlan" @recommend="recommendRoute" @clear="clearDraft"
          @wait="addWait" @round="showRound" @confirm="confirmPreview" />
        <AlertPanel :readings="inspectedSession.readings" />
        <PatrolPanel :guards="inspectedSession.guards" />
        <EventLog :events="inspectedSession.log" />
      </aside>
    </div>
  </main>
</template>
