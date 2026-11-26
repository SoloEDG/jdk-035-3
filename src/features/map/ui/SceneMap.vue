<script setup lang="ts">
import { computed } from "vue";
import { ChevronUp, Cpu, Flag, Radio, ScanLine, SquareDashedBottomCode } from "lucide-vue-next";
import { cellKey, sameCell, type Cell, type Direction } from "@/shared/grid";
import type { GuardMode, Level } from "@/shared/world";

interface MapMarker {
  readonly id: string;
  readonly label?: string;
  readonly cell: Cell;
}

const props = defineProps<{
  level: Level;
  player: { cell: Cell; facing: Direction };
  guards: readonly { id: string; cell: Cell; facing: Direction; mode: GuardMode; target: Cell | null }[];
  visibility: Set<string>;
  secured: boolean;
  projectionCell?: Cell | null;
  projectionFacing?: Direction;
  projectionIdentified?: boolean;
  markers?: readonly MapMarker[];
  routeCells?: readonly Cell[];
  legalTargets?: readonly Cell[];
  interactive?: boolean;
}>();

const emit = defineEmits<{ selectCell: [cell: Cell] }>();

const facingAngle: Record<Direction, number> = { north: 0, east: 90, south: 180, west: 270 };
const cells = computed(() => props.level.tiles.map((tile, i) => {
  const cell = { x: i % props.level.columns, y: Math.floor(i / props.level.columns) };
  const key = cellKey(cell);
  const marker = props.markers?.find((item) => sameCell(item.cell, cell));
  const routeIndex = props.routeCells?.findIndex((item) => sameCell(item, cell)) ?? -1;
  return {
    key, tile, cell,
    guard: props.guards.find((guard) => sameCell(guard.cell, cell)),
    signal: props.guards.some((guard) => guard.target && sameCell(guard.target, cell)),
    visible: props.visibility.has(key),
    player: sameCell(props.player.cell, cell),
    objective: !props.secured && sameCell(props.level.objective, cell),
    exit: sameCell(props.level.exit, cell),
    designatedMat: props.level.designatedMat && sameCell(props.level.designatedMat, cell),
    marker,
    projection: props.projectionCell && sameCell(props.projectionCell, cell),
    routeIndex,
    legalTarget: props.legalTargets?.some((target) => sameCell(target, cell)) ?? false
  };
}));

function choose(cell: Cell) {
  if (props.interactive) emit("selectCell", cell);
}
</script>

<template>
  <div class="map-frame" :class="{ interactive }">
    <div class="map-ruler map-ruler-x" aria-hidden="true">
      <span v-for="column in level.columns" :key="column">{{ String(column).padStart(2, '0') }}</span>
    </div>
    <div class="map-ruler map-ruler-y" aria-hidden="true">
      <span v-for="row in level.rows" :key="row">{{ String.fromCharCode(64 + row) }}</span>
    </div>
    <div class="map-grid" :style="{ '--columns': level.columns }" role="img" :aria-label="`行动地图，玩家位于 ${String.fromCharCode(65 + player.cell.y)}${player.cell.x + 1}`">
      <div v-for="cell in cells" :key="cell.key" class="tile" :class="[cell.tile, {
        'in-sight': cell.visible,
        'map-clickable': interactive && cell.legalTarget,
        'legal-target': cell.legalTarget,
        'designated-mat': cell.designatedMat,
        'route-cell': cell.routeIndex >= 0
      }]" :data-cell="cell.key" :data-terrain="cell.tile" :data-visible="cell.visible || undefined"
        @click="choose(cell.cell)">
        <i v-if="cell.tile === 'shelf'" class="shelf-lines" aria-hidden="true" />
        <ScanLine v-if="cell.exit" class="tile-icon exit-marker" :class="{ ready: secured }" />
        <Flag v-if="cell.exit" class="tile-icon exit-flag" :class="{ ready: secured }" />
        <Cpu v-if="cell.objective" class="tile-icon objective-marker" />
        <Radio v-if="cell.signal" class="tile-icon clue-marker" />
        <SquareDashedBottomCode v-if="cell.marker" class="tile-icon projection-anchor-icon" />
        <span v-if="cell.marker?.label" class="anchor-label">{{ cell.marker.label }}</span>
        <span v-if="cell.designatedMat" class="mat-label">指定软垫</span>
        <span v-if="cell.routeIndex >= 0" class="route-dot">{{ cell.routeIndex + 1 }}</span>
        <div v-if="cell.guard" class="unit guard" :class="cell.guard.mode" :data-guard="cell.guard.id"
          :style="{ '--facing': `${facingAngle[cell.guard.facing]}deg` }">
          <ChevronUp class="indicator" aria-hidden="true" /><span>{{ cell.guard.id }}</span>
        </div>
        <div v-if="cell.projection" class="unit projection" :class="{ exposed: projectionIdentified }" data-projection
          :style="{ '--facing': `${facingAngle[projectionFacing ?? 'north']}deg` }">
          <ChevronUp class="indicator" aria-hidden="true" /><span>影</span>
        </div>
        <div v-if="cell.player" class="unit player" :style="{ '--facing': `${facingAngle[player.facing]}deg` }" data-player>
          <ChevronUp class="indicator" aria-hidden="true" /><span />
        </div>
      </div>
    </div>
  </div>
</template>
