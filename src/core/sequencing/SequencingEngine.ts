import type { ManifestItem, ManifestOrganization } from '../../shared/types.ts';
import { flattenScos } from '../manifest/manifestParser.ts';

export interface ActivityNodeState {
  scoId: string;
  title: string;
  attemptCount: number;
  attemptLimit?: number;
  completed: boolean;
  satisfied: boolean;
  measure?: number;
  suspended: boolean;
  forwardOnly: boolean;
  choiceAllowed: boolean;
}

export interface SequencingNavDecision {
  allowed: boolean;
  targetScoId?: string;
  reason: string;
  warnings: string[];
}

export class SequencingEngine {
  private orderedScos: ManifestItem[];
  private activityStates = new Map<string, ActivityNodeState>();

  constructor(organizations: ManifestOrganization[], orgId?: string) {
    const targetOrg = orgId
      ? organizations.filter((o) => o.identifier === orgId)
      : organizations.slice(0, 1);
    this.orderedScos = flattenScos(targetOrg);
    for (const item of this.orderedScos) {
      this.activityStates.set(item.identifier, {
        scoId: item.identifier,
        title: item.title,
        attemptCount: 0,
        attemptLimit: item.sequencing?.attemptLimit,
        completed: false,
        satisfied: false,
        suspended: false,
        forwardOnly: item.sequencing?.controlMode.forwardOnly ?? false,
        choiceAllowed: item.sequencing?.controlMode.choice ?? true,
      });
    }
  }

  public getOrderedScos(): ManifestItem[] {
    return this.orderedScos;
  }

  public getActivityStates(): ActivityNodeState[] {
    return this.orderedScos.map((s) => this.activityStates.get(s.identifier)!);
  }

  public updateActivityFromRuntime(scoId: string, cmi: Record<string, string>) {
    const state = this.activityStates.get(scoId);
    if (!state) return;

    const status12 = cmi['cmi.core.lesson_status'];
    const comp2004 = cmi['cmi.completion_status'];
    const succ2004 = cmi['cmi.success_status'];
    const exitVal = cmi['cmi.exit'] ?? cmi['cmi.core.exit'] ?? '';

    state.completed =
      comp2004 === 'completed' ||
      status12 === 'completed' ||
      status12 === 'passed' ||
      status12 === 'failed';
    state.satisfied = succ2004 === 'passed' || status12 === 'passed';
    state.suspended = exitVal === 'suspend';

    const scaled = Number(cmi['cmi.score.scaled']);
    const raw = Number(cmi['cmi.core.score.raw'] ?? cmi['cmi.score.raw']);
    if (!Number.isNaN(scaled) && cmi['cmi.score.scaled'] !== '') {
      state.measure = scaled;
    } else if (!Number.isNaN(raw) && (cmi['cmi.core.score.raw'] || cmi['cmi.score.raw'])) {
      state.measure = raw / 100;
    }
  }

  public recordAttemptStart(scoId: string) {
    const state = this.activityStates.get(scoId);
    if (state) state.attemptCount += 1;
  }

  public evaluateNavigation(
    currentScoId: string | null,
    request: 'continue' | 'previous' | 'choice' | 'exit' | 'suspendAll',
    choiceTargetScoId?: string
  ): SequencingNavDecision {
    const warnings: string[] = [];
    if (this.orderedScos.length === 0) {
      return { allowed: false, reason: 'No launchable SCOs in organization', warnings };
    }

    const currentItem = this.orderedScos.find((s) => s.identifier === currentScoId);
    if (currentItem?.sequencing?.unsupportedRules.length) {
      warnings.push(
        `Unsupported sequencing controls detected: ${currentItem.sequencing.unsupportedRules.join(', ')}`
      );
    }

    if (request === 'suspendAll') {
      if (currentScoId) {
        const st = this.activityStates.get(currentScoId);
        if (st) st.suspended = true;
      }
      return {
        allowed: true,
        reason: 'Suspended current attempt (suspendAll).',
        warnings,
      };
    }

    if (request === 'exit') {
      return {
        allowed: true,
        reason: 'Exited current SCO activity.',
        warnings,
      };
    }

    const idx = currentScoId ? this.orderedScos.findIndex((s) => s.identifier === currentScoId) : -1;

    if (request === 'continue') {
      const next = this.orderedScos[idx + 1];
      if (!next) {
        return { allowed: false, reason: 'Reached final SCO in activity tree.', warnings };
      }
      const nextState = this.activityStates.get(next.identifier);
      if (nextState?.attemptLimit && nextState.attemptCount >= nextState.attemptLimit) {
        return {
          allowed: false,
          reason: `Attempt limit (${nextState.attemptLimit}) reached for ${next.title}.`,
          warnings,
        };
      }
      return {
        allowed: true,
        targetScoId: next.identifier,
        reason: `Continue to ${next.title}`,
        warnings,
      };
    }

    if (request === 'previous') {
      if (currentItem?.sequencing?.controlMode.forwardOnly) {
        return {
          allowed: false,
          reason: 'Navigation blocked: forwardOnly control mode is active.',
          warnings,
        };
      }
      const prev = idx > 0 ? this.orderedScos[idx - 1] : undefined;
      if (!prev) {
        return { allowed: false, reason: 'Already at first SCO in activity tree.', warnings };
      }
      return {
        allowed: true,
        targetScoId: prev.identifier,
        reason: `Previous to ${prev.title}`,
        warnings,
      };
    }

    if (request === 'choice' && choiceTargetScoId) {
      const targetIdx = this.orderedScos.findIndex((s) => s.identifier === choiceTargetScoId);
      if (targetIdx === -1) {
        return { allowed: false, reason: 'Target SCO not found in organization.', warnings };
      }
      const targetItem = this.orderedScos[targetIdx];
      const targetState = this.activityStates.get(choiceTargetScoId);
      if (targetItem.sequencing && !targetItem.sequencing.controlMode.choice) {
        return { allowed: false, reason: 'Choice navigation disabled by sequencing controlMode.', warnings };
      }
      if (currentItem?.sequencing?.controlMode.forwardOnly && idx >= 0 && targetIdx < idx) {
        return {
          allowed: false,
          reason: 'Backward choice blocked by forwardOnly control mode.',
          warnings,
        };
      }
      if (targetState?.attemptLimit && targetState.attemptCount >= targetState.attemptLimit) {
        return {
          allowed: false,
          reason: `Attempt limit (${targetState.attemptLimit}) reached for ${targetItem.title}.`,
          warnings,
        };
      }
      return {
        allowed: true,
        targetScoId: choiceTargetScoId,
        reason: `Choice jump to ${targetItem.title}`,
        warnings,
      };
    }

    return { allowed: false, reason: 'Invalid navigation request.', warnings };
  }

  public computeCourseRollup(): {
    completedCount: number;
    satisfiedCount: number;
    totalCount: number;
    averageMeasure: number | null;
    overallStatus: 'passed' | 'completed' | 'incomplete';
  } {
    const states = this.getActivityStates();
    const totalCount = states.length;
    const completedCount = states.filter((s) => s.completed).length;
    const satisfiedCount = states.filter((s) => s.satisfied).length;
    const measures = states.map((s) => s.measure).filter((m): m is number => m !== undefined);
    const averageMeasure =
      measures.length > 0 ? measures.reduce((a, b) => a + b, 0) / measures.length : null;

    const overallStatus =
      totalCount > 0 && satisfiedCount === totalCount
        ? 'passed'
        : totalCount > 0 && completedCount === totalCount
        ? 'completed'
        : 'incomplete';

    return {
      completedCount,
      satisfiedCount,
      totalCount,
      averageMeasure,
      overallStatus,
    };
  }
}
