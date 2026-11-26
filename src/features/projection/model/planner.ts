import { sameCell, type Cell } from "@/shared/grid";
import type { Command, Stance } from "@/shared/world";
import { archive } from "@/features/map/model/level";
import { neighbors } from "@/features/map/lib/layout";
import type { Session } from "@/app/session";
import { applyCommand } from "@/app/session";
import {
  createProjectionPlans,
  projectionPlacements,
  PREVIEW_ROUNDS,
  type ProjectionPlan
} from "./projection";

export interface RouteStep {
  readonly command: Command;
  readonly stance: Stance;
}

export interface PlanEvaluation {
  readonly plan: ProjectionPlan;
  readonly feasible: boolean;
  readonly route: readonly RouteStep[];
  readonly reachedAt: number | null;
  readonly nearGuardId: string | null;
  readonly farGuardId: string | null;
  readonly reason: string | null;
}

interface SearchNode {
  readonly session: Session;
  readonly steps: readonly RouteStep[];
  readonly reached: boolean;
  readonly reachedAt: number | null;
}

function walkingDistance(level: typeof archive, from: Cell, to: Cell): number {
  if (sameCell(from, to)) return 0;
  const queue: Array<{ cell: Cell; distance: number }> = [{ cell: from, distance: 0 }];
  const seen = new Set<string>([`${from.x},${from.y}`]);
  while (queue.length) {
    const current = queue.shift()!;
    for (const cell of neighbors(level, current.cell)) {
      const key = `${cell.x},${cell.y}`;
      if (seen.has(key)) continue;
      if (sameCell(cell, to)) return current.distance + 1;
      seen.add(key);
      queue.push({ cell, distance: current.distance + 1 });
    }
  }
  return Number.POSITIVE_INFINITY;
}

function guardDistance(level: typeof archive, from: Cell, to: Cell) {
  const distance = walkingDistance(level, from, to);
  return Number.isFinite(distance) ? distance : Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
}

export function classifyGuards(session: Session, level: typeof archive = archive) {
  const sorted = [...session.guards].sort((a, b) => {
    const da = guardDistance(level, session.actor.cell, a.cell);
    const db = guardDistance(level, session.actor.cell, b.cell);
    return da - db || a.route.id.localeCompare(b.route.id);
  });
  return { nearGuardId: sorted[0]?.route.id ?? null, farGuardId: sorted[1]?.route.id ?? sorted[0]?.route.id ?? null };
}

function farGuardStillPatrol(session: Session, farGuardId: string | null) {
  if (!farGuardId) return true;
  return session.guards.find((guard) => guard.route.id === farGuardId)?.mode === "patrol";
}

function nearGuardEngaged(session: Session, nearGuardId: string | null) {
  if (!nearGuardId) return false;
  return session.projection?.engagedGuardIds.includes(nearGuardId) ?? false;
}

function targetReached(session: Session, target: Cell) {
  return session.lastTrace.some((cell) => sameCell(cell, target));
}

const searchStances: readonly Stance[] = ["crouch", "walk", "dash"];
const moveCommands: readonly Command[] = [
  { type: "move", direction: "north" },
  { type: "move", direction: "east" },
  { type: "move", direction: "south" },
  { type: "move", direction: "west" }
];

/**
 * Exhaustively checks command sequences of at most three rounds. A sequence is
 * accepted only when the induced simulation survives all three rounds, the far
 * guard never leaves patrol, the near guard engages the projection, and the
 * designated mat is entered no later than round three.
 */
export function evaluateProjectionPlan(
  base: Session,
  plan: ProjectionPlan,
  options: { level?: typeof archive; target?: Cell; nearGuardId?: string | null; farGuardId?: string | null } = {}
): PlanEvaluation {
  const level = options.level ?? archive;
  const target = options.target ?? level.designatedMat;
  const classified = classifyGuards(base, level);
  const nearGuardId = options.nearGuardId === undefined ? classified.nearGuardId : options.nearGuardId;
  const farGuardId = options.farGuardId === undefined ? classified.farGuardId : options.farGuardId;

  const invalid: PlanEvaluation = {
    plan, feasible: false, route: [], reachedAt: null, nearGuardId, farGuardId,
    reason: !target ? "地图未指定软垫" : "没有同时满足三个条件的三轮走法"
  };
  if (!target || !farGuardId || !nearGuardId) return invalid;
  if (!farGuardStillPatrol(base, farGuardId)) {
    return { ...invalid, reason: "远岗在起放前已脱离巡逻" };
  }

  const startsOnTarget = sameCell(base.actor.cell, target);
  const stack: SearchNode[] = [{
    session: base,
    steps: [],
    reached: startsOnTarget,
    reachedAt: startsOnTarget ? 0 : null
  }];
  while (stack.length) {
    const node = stack.pop()!;
    const depth = node.steps.length;
    if (depth === PREVIEW_ROUNDS) {
      if (
        node.reached
        && node.session.objective.phase !== "caught"
        && farGuardStillPatrol(node.session, farGuardId)
        && nearGuardEngaged(node.session, nearGuardId)
      ) {
        return {
          plan, feasible: true, route: node.steps, reachedAt: node.reachedAt,
          nearGuardId, farGuardId, reason: null
        };
      }
      continue;
    }

    const remainingRounds = PREVIEW_ROUNDS - depth;
    const distanceToTarget = walkingDistance(level, node.session.actor.cell, target);
    if (!node.reached && distanceToTarget > remainingRounds * 2) continue;

    const candidates: RouteStep[] = [
      { command: { type: "wait" }, stance: node.session.actor.stance },
      ...searchStances.flatMap((stance) => moveCommands.map((command) => ({ command, stance })))
    ];

    // Reverse so the low-impact wait candidate is popped first from the stack;
    // this yields easier-to-read recommended routes without excluding moves
    // after an early cushion arrival.
    for (const step of [...candidates].reverse()) {
      const next = applyCommand(node.session, step.command, depth === 0
        ? { startProjection: plan, stance: step.stance }
        : { stance: step.stance });
      if (next.turn !== node.session.turn + 1 || next.objective.phase === "caught") continue;
      if (!farGuardStillPatrol(next, farGuardId)) continue;
      const entered = targetReached(next, target);
      stack.push({
        session: next,
        steps: [...node.steps, step],
        reached: node.reached || entered,
        reachedAt: node.reachedAt ?? (entered ? depth + 1 : null)
      });
    }
  }
  return invalid;
}

export function evaluateProjectionPlans(
  base: Session,
  level: typeof archive = archive
): readonly PlanEvaluation[] {
  const placements = projectionPlacements(level);
  const plans = createProjectionPlans(base.history, placements);
  const classified = classifyGuards(base, level);
  return plans.map((plan) => evaluateProjectionPlan(base, plan, {
    level,
    target: level.designatedMat,
    ...classified
  }));
}

export function listFeasiblePlans(evaluations: readonly PlanEvaluation[]) {
  return evaluations.filter((evaluation) => evaluation.feasible);
}

export interface RouteAssessment {
  readonly rounds: readonly Session[];
  readonly reached: boolean;
  readonly nearEngaged: boolean;
  readonly farPatrol: boolean;
  readonly safe: boolean;
  readonly valid: boolean;
}

/** Simulate a user-authored route without mutating the real session. */
export function assessRoute(
  base: Session,
  plan: ProjectionPlan,
  steps: readonly RouteStep[],
  level: typeof archive = archive
): RouteAssessment {
  const target = level.designatedMat;
  const { nearGuardId, farGuardId } = classifyGuards(base, level);
  const rounds: Session[] = [base];
  let current = base;
  let reached = false;
  for (const [index, step] of steps.entries()) {
    current = applyCommand(current, step.command, index === 0
      ? { startProjection: plan, stance: step.stance }
      : { stance: step.stance });
    rounds.push(current);
    reached ||= !!target && targetReached(current, target);
  }
  const safe = current.objective.phase !== "caught";
  const near = nearGuardEngaged(current, nearGuardId);
  const far = rounds.every((round) => farGuardStillPatrol(round, farGuardId));
  return {
    rounds,
    reached,
    nearEngaged: near,
    farPatrol: far,
    safe,
    valid: steps.length === PREVIEW_ROUNDS && !!target && reached && near && far && safe
  };
}
