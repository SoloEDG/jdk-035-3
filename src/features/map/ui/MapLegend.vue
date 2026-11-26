<script setup lang="ts">
import { Cpu, Flag, Radio, SquareDashedBottomCode } from "lucide-vue-next";
import { terrainRules } from "../model/terrain";
</script>

<template>
  <ul class="map-legend" aria-label="地图图例">
    <li><i class="legend-token player-token" />玩家</li>
    <li><i class="legend-token guard-token" />守卫</li>
    <li><i class="legend-token sight-token" />视野</li>
    <li><i class="legend-token projection-token" />投影</li>
    <li><SquareDashedBottomCode class="legend-anchor-icon" />投影标记格</li>
    <li><i class="legend-token metal" />{{ terrainRules.metal.label }}</li>
    <li><i class="legend-token mat" />{{ terrainRules.mat.label }}</li>
    <li><Cpu />档案核心</li>
    <li><Flag />撤离点</li>
    <li><Radio />调查点</li>
  </ul>
</template>

<style scoped>
.projection-token { border-radius: 3px; background: repeating-linear-gradient(135deg,#c7a6ff 0 3px,#8067b8 3px 6px); border: 1px dashed #efe6ff; }
.legend-anchor-icon { width: 15px; height: 15px; color: #c7a6ff; }
</style>
