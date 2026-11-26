import { sameCell, type Cell } from "@/shared/grid";
import type { Command, Footstep, GuardPerception, RunEvent, Stance } from "@/shared/world";
import { archive } from "@/features/map";
import { createActor, resolveCommand, stances, type Actor } from "@/features/player";
import { advanceGuards, createGuards, respondToClues, type Guard } from "@/features/patrol";
import { measure } from "@/features/alert";
import { describeTurn, initialEvent, markObjective, type Objective } from "@/features/mission";
import {
  createProjection,
  markProjectionTouched,
  rememberProjectionEngagement,
  stepProjection,
  type ProjectionPlan,
  type ProjectionState,
  type RecordedMove
} from "@/features/projection/model/projection";
import { withProjectionClue } from "@/features/projection/model/observation";

export interface Session {
  readonly turn: number;
  readonly actor: Actor;
  readonly guards: readonly Guard[];
  readonly readings: readonly GuardPerception[];
  readonly objective: Objective;
  readonly log: readonly RunEvent[];
  readonly history: readonly RecordedMove[];
  readonly projection: ProjectionState | null;
  readonly lastTrace: readonly Cell[];
  readonly lastRealFootstep: Footstep | null;
}

export interface ApplyCommandOptions {
  /** Start a new decoy reel with this confirmed action. */
  readonly startProjection?: ProjectionPlan | null;
  /** Temporarily select a stance for this atomic confirmed action. */
  readonly stance?: Stance;
}

export function startSession(): Session {
  return {
    turn: 0,
    actor: createActor(archive.start),
    guards: createGuards(archive),
    readings: [],
    objective: { phase: "retrieve", securedAt: null },
    log: [initialEvent],
    history: [],
    projection: null,
    lastTrace: [archive.start],
    lastRealFootstep: null
  };
}

export function applyCommand(
  session: Session,
  command: Command,
  options: ApplyCommandOptions = {}
): Session {
  if (session.objective.phase === "escaped" || session.objective.phase === "caught") return session;
  const actionSession: Session = options.stance
    ? { ...session, actor: { ...session.actor, stance: options.stance } }
    : session;
  const movement = resolveCommand(archive, actionSession.actor, command, session.guards.map((guard) => guard.cell));
  if (!movement) return session;

  const turn = session.turn + 1;
  const recordedMove: RecordedMove | null = command.type === "move" && movement.crossed.length > 0
    ? {
        turn,
        command,
        direction: command.direction,
        stance: movement.actor.stance,
        from: session.actor.cell,
        cell: movement.actor.cell,
        crossed: movement.crossed,
        footsteps: movement.footsteps
      }
    : null;
  const history = recordedMove
    ? [...(session.history ?? []), recordedMove].slice(-12)
    : (session.history ?? []);
  const lastRealFootstep = movement.footsteps.at(-1) ?? session.lastRealFootstep;

  let projection: ProjectionState | null = options.startProjection === undefined
    ? session.projection
    : options.startProjection ? createProjection(options.startProjection) : null;
  const initiallyTouchedIds = projection
    ? session.guards.filter((guard) => sameCell(guard.cell, projection!.cell)).map((guard) => guard.route.id)
    : [];
  if (projection && initiallyTouchedIds.length) {
    projection = markProjectionTouched(projection, initiallyTouchedIds);
  }
  let projectionTrace: readonly Cell[] = [];
  let projectionFootsteps: readonly Footstep[] = [];
  if (projection?.active) {
    const replayed = stepProjection(archive, projection);
    projection = replayed.state;
    projectionTrace = replayed.trace;
    projectionFootsteps = replayed.footsteps;
  }

  const fallbackTrailCell = lastRealFootstep?.cell ?? movement.actor.cell;
  let actingGuards = session.guards;

  const contactBefore = actingGuards.some((guard) => sameCell(guard.cell, movement.actor.cell));
  const moved = contactBefore ? actingGuards : advanceGuards(archive, actingGuards);

  // Collision is evaluated on end-of-round cells, matching the existing guard
  // capture check. A projection landing on a guard's old cell does not identify
  // it if that guard then moves away in the same round; a guard that ends the
  // round on the projection touches it and is handled below.
  const projectionCell = projection?.cell ?? null;
  const movedIntoProjectionIds = projectionCell
    ? moved.filter((guard) => sameCell(guard.cell, projectionCell)).map((guard) => guard.route.id)
    : [];
  const touchedGuardIds = [...new Set([...initiallyTouchedIds, ...movedIntoProjectionIds])];
  if (projection && movedIntoProjectionIds.length) {
    projection = markProjectionTouched(projection, movedIntoProjectionIds);
  }

  const sensors = moved.map((guard) => ({ id: guard.route.id, cell: guard.cell, facing: guard.facing }));
  const trace = movement.crossed.length ? movement.crossed : [movement.actor.cell];
  const readingsBase = measure(
    archive,
    sensors,
    trace,
    movement.footsteps,
    session.readings,
    stances[movement.actor.stance].sightGain
  );
  let readings = readingsBase.map((reading, index) => withProjectionClue(
    reading,
    sensors[index],
    archive,
    projection,
    projectionTrace,
    projectionFootsteps
  ));

  const realClueForGuard = (guardId: string) => {
    const playerClue = readingsBase.find((reading) => reading.id === guardId)?.clue;
    if (playerClue) return { ...playerClue, actor: "player" as const, urgentRealTrail: true };
    return {
      cell: fallbackTrailCell,
      source: "sound" as const,
      actor: "player" as const,
      urgentRealTrail: true
    };
  };
  if (touchedGuardIds.length && projection?.identified) {
    readings = readings.map((reading) => touchedGuardIds.includes(reading.id)
      ? { ...reading, clue: realClueForGuard(reading.id) }
      : reading);
  }

  let guards = respondToClues(moved, readings);
  if (touchedGuardIds.length) {
    guards = guards.map((guard) => {
      if (!touchedGuardIds.includes(guard.route.id)) return guard;
      const target = realClueForGuard(guard.route.id).cell;
      return { ...guard, mode: "investigate" as const, target, searchLeft: 0 };
    });
  }

  if (projection) {
    let engagedProjection = projection;
    for (const reading of readings) {
      const guard = guards.find((candidate) => candidate.route.id === reading.id);
      if (reading.clue?.actor === "projection" && guard?.mode === "investigate") {
        engagedProjection = rememberProjectionEngagement(engagedProjection, reading.id);
      }
    }
    for (const id of touchedGuardIds) engagedProjection = rememberProjectionEngagement(engagedProjection, id);
    projection = engagedProjection;
  }

  const caught = contactBefore || moved.some((guard) => sameCell(guard.cell, movement.actor.cell))
    || readings.some((reading) => reading.points >= 100);
  const objective = markObjective(archive, session.objective, trace, caught, turn);
  const identified = guards.filter((guard, index) => guard.mode === "investigate" && moved[index].mode !== guard.mode)
    .map((guard) => guard.route.id);
  const log = describeTurn({ turn, before: session.objective, after: objective, observations: readings, identified });
  return {
    turn,
    actor: movement.actor,
    guards,
    readings,
    objective,
    log: [...session.log, ...log].slice(-24),
    history,
    projection,
    lastTrace: trace,
    lastRealFootstep
  };
}
