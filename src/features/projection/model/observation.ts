import type { Cell, Direction } from "@/shared/grid";
import type { Clue, Footstep, GuardPerception, Level } from "@/shared/world";
import { canSee } from "@/features/alert/lib/vision";
import { soundField } from "@/features/alert/lib/sound";
import type { ProjectionState } from "./projection";

export interface SensorLike {
  readonly id: string;
  readonly cell: Cell;
  readonly facing: Direction;
}

export interface SourceObservation {
  readonly visible: Cell | undefined;
  readonly heard: number;
  readonly soundCell: Cell | undefined;
}

/** Raw sight/sound result for one source, without changing alert points. */
export function observeSource(
  level: Level,
  sensor: SensorLike,
  trace: readonly Cell[],
  footsteps: readonly Footstep[]
): SourceObservation {
  let visible: Cell | undefined;
  for (const cell of trace) {
    if (canSee(level, sensor.cell, sensor.facing, cell)) visible = cell;
  }

  let heard = 0;
  let soundCell: Cell | undefined;
  for (const step of footsteps) {
    const field = soundField(level, step);
    const volume = field.get(`${sensor.cell.x},${sensor.cell.y}`) ?? 0;
    // Match the base simulation's tie behaviour: later equal-volume steps win.
    if (volume > 0 && volume >= heard) {
      heard = volume;
      soundCell = step.cell;
    }
  }
  return { visible, heard, soundCell };
}

/**
 * Keep the player-only exposure score from `playerReading`, while choosing the
 * clue that actually redirects the guard. Real sight outranks the decoy;
 * projection sight outranks sounds; equal sounds favour the later projection
 * source, consistent with the existing sound tie rule.
 */
export function withProjectionClue(
  playerReading: GuardPerception,
  sensor: SensorLike,
  level: Level,
  projection: ProjectionState | null,
  projectionTrace: readonly Cell[],
  projectionFootsteps: readonly Footstep[]
): GuardPerception {
  if (!projection) return playerReading;
  // A guard that has physically identified this projection no longer receives
  // decoy clues. Other guards may still see/hear it normally.
  if (projection.touchedGuardIds.includes(sensor.id)) return playerReading;
  const projected = observeSource(level, sensor, projectionTrace, projectionFootsteps);
  if (!projected.visible && projected.heard <= 0) return playerReading;

  const playerSees = playerReading.sawPlayer;
  const playerHeard = playerReading.heard;
  let clue: Clue | null = playerReading.clue ? { ...playerReading.clue, actor: "player" } : null;

  if (projected.visible) {
    if (!playerSees) {
      clue = { cell: projected.visible, source: "sight", actor: "projection" };
    }
  } else if (projected.heard > 0 && (!clue || clue.source === "sound")) {
    if (!clue || projected.heard >= playerHeard) {
      clue = { cell: projected.soundCell ?? projection.cell, source: "sound", actor: "projection" };
    }
  }

  return clue === playerReading.clue ? playerReading : { ...playerReading, clue };
}
