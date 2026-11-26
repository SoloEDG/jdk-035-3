import { addCell, sameCell, type Cell, type Direction } from "@/shared/grid";
import type { Command, Footstep, Stance } from "@/shared/world";
import type { Level } from "@/shared/world";
import { isWalkable, terrainAt } from "@/features/map/lib/layout";
import { terrainRules } from "@/features/map/model/terrain";
import { stances } from "@/features/player/model/stances";

/** One successfully resolved player action, retained for projection replay. */
export interface RecordedMove {
  readonly turn: number;
  readonly command: Command;
  readonly direction: Direction;
  readonly stance: Stance;
  readonly from: Cell;
  readonly cell: Cell;
  readonly crossed: readonly Cell[];
  readonly footsteps: readonly Footstep[];
}

export interface ProjectionPlacement {
  readonly id: string;
  readonly label: string;
  readonly cell: Cell;
}

export interface ProjectionPlan {
  readonly id: string;
  /** Zero-based start inside the latest four moves: 0 = moves 1-3, 1 = 2-4. */
  readonly startOffset: 0 | 1;
  readonly startTurn: number;
  readonly placementId: string;
  readonly placementLabel: string;
  readonly origin: Cell;
  readonly moves: readonly RecordedMove[];
}

export interface ProjectionState {
  readonly plan: ProjectionPlan;
  readonly cell: Cell;
  readonly facing: Direction;
  /** Number of selected commands already consumed. */
  readonly stepIndex: number;
  readonly identified: boolean;
  /** False after contact exposes the recording or after the reel finishes. */
  readonly active: boolean;
  readonly lastHitWall: boolean;
  readonly touchedGuardIds: readonly string[];
  readonly engagedGuardIds: readonly string[];
}

export interface ProjectionStepResult {
  readonly state: ProjectionState;
  readonly trace: readonly Cell[];
  readonly footsteps: readonly Footstep[];
  readonly hitWall: boolean;
}

export const PROJECTION_WINDOW = 4;
export const PROJECTION_REEL = 3;
export const PREVIEW_ROUNDS = 3;

export function projectionPlacements(level: Level): readonly ProjectionPlacement[] {
  return (level.projectionMarkers ?? []).map((cell, index) => ({
    id: `marker-${index + 1}`,
    label: index === 0 ? "甲标记" : index === 1 ? "乙标记" : `标记 ${index + 1}`,
    cell
  }));
}

export function latestMoves(history: readonly RecordedMove[], count = PROJECTION_WINDOW) {
  return history.filter((move) => move.command.type === "move").slice(-count);
}

/** The two possible length-three windows and every configured placement. */
export function createProjectionPlans(
  history: readonly RecordedMove[],
  placements: readonly ProjectionPlacement[]
): readonly ProjectionPlan[] {
  const recent = latestMoves(history);
  if (recent.length < PROJECTION_WINDOW) return [];
  const windows: ReadonlyArray<{ offset: 0 | 1; moves: readonly RecordedMove[] }> = [
    { offset: 0, moves: recent.slice(0, 3) },
    { offset: 1, moves: recent.slice(1, 4) }
  ];
  return windows.flatMap((window) => placements.map((placement) => ({
    id: `start-${window.offset + 1}@${placement.id}`,
    startOffset: window.offset,
    startTurn: window.moves[0]?.turn ?? 0,
    placementId: placement.id,
    placementLabel: placement.label,
    origin: placement.cell,
    moves: window.moves
  })));
}

export function createProjection(plan: ProjectionPlan): ProjectionState {
  return {
    plan,
    cell: plan.origin,
    facing: plan.moves[0]?.direction ?? "north",
    stepIndex: 0,
    identified: false,
    active: true,
    lastHitWall: false,
    touchedGuardIds: [],
    engagedGuardIds: []
  };
}

/**
 * Replay exactly one recorded command.
 *
 * A blocked command is still consumed: the projection remains at its actual
 * landing cell and the following command is resolved from that cell. Guard
 * occupancy intentionally does not block a hologram; guard contact is handled
 * by the turn simulator.
 */
export function stepProjection(level: Level, projection: ProjectionState): ProjectionStepResult {
  const move = projection.plan.moves[projection.stepIndex];
  if (!move || projection.stepIndex >= projection.plan.moves.length) {
    return { state: { ...projection, active: false, lastHitWall: false }, trace: [], footsteps: [], hitWall: false };
  }

  const direction = move.direction;
  const vector = direction ? (direction === "north" ? { x: 0, y: -1 }
    : direction === "south" ? { x: 0, y: 1 }
      : direction === "east" ? { x: 1, y: 0 } : { x: -1, y: 0 }) : { x: 0, y: 0 };
  const stride = stances[move.stance]?.stride ?? 1;
  const baseVolume = stances[move.stance]?.volume ?? 3;
  let cell = projection.cell;
  const crossed: Cell[] = [];
  const footsteps: Footstep[] = [];
  let hitWall = false;

  for (let step = 0; step < stride; step += 1) {
    const next = addCell(cell, vector);
    if (!isWalkable(level, next)) {
      hitWall = true;
      break;
    }
    cell = next;
    crossed.push(cell);
    const volume = Math.max(0, baseVolume + terrainRules[terrainAt(level, cell)].noise);
    if (volume > 0) footsteps.push({ cell, volume });
  }

  const state: ProjectionState = {
    ...projection,
    cell,
    facing: direction,
    stepIndex: projection.stepIndex + 1,
    active: projection.stepIndex + 1 < projection.plan.moves.length,
    lastHitWall: hitWall
  };
  // Include the origin so a projection visibly standing at a blocked wall can
  // still be observed during the round in which its command is consumed.
  const trace = crossed.length ? [projection.cell, ...crossed] : [projection.cell];
  return { state, trace, footsteps, hitWall };
}

export function markProjectionTouched(
  projection: ProjectionState,
  guardIds: readonly string[]
): ProjectionState {
  if (!guardIds.length) return projection;
  const touchedGuardIds = [...new Set([...projection.touchedGuardIds, ...guardIds])];
  // Identification is per guard: another guard may still be fooled by the same
  // replay, so the reel itself is not switched off here.
  return { ...projection, identified: true, touchedGuardIds };
}

export function rememberProjectionEngagement(
  projection: ProjectionState,
  guardId: string
): ProjectionState {
  if (projection.engagedGuardIds.includes(guardId)) return projection;
  return { ...projection, engagedGuardIds: [...projection.engagedGuardIds, guardId] };
}

export function projectionAt(projection: ProjectionState | null | undefined, cell: Cell) {
  return !!projection && sameCell(projection.cell, cell);
}
