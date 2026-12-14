import type { RuntimeLogEntry } from '../../../shared/types.ts';

export const SCORM2004_ERRORS: Record<string, string> = {
  '0': 'No Error',
  '101': 'General Exception',
  '102': 'General Initialization Failure',
  '103': 'Already Initialized',
  '104': 'Content Instance Terminated',
  '111': 'General Termination Failure',
  '112': 'Termination Before Initialization',
  '113': 'Termination After Termination',
  '122': 'Retrieve Data Before Initialization',
  '123': 'Retrieve Data After Termination',
  '132': 'Store Data Before Initialization',
  '133': 'Store Data After Termination',
  '142': 'Commit Before Initialization',
  '143': 'Commit After Termination',
  '201': 'General Argument Error',
  '301': 'General Get Failure',
  '351': 'General Set Failure',
  '391': 'General Commit Failure',
  '401': 'Undefined Data Model Element',
  '402': 'Unimplemented Data Model Element',
  '403': 'Data Model Element Value Not Initialized',
  '404': 'Data Model Element Is Read Only',
  '405': 'Data Model Element Is Write Only',
  '406': 'Data Model Element Type Mismatch',
  '407': 'Data Model Element Value Out Of Range',
  '408': 'Data Model Dependency Not Established',
};

const VALID_COMPLETION = new Set(['completed', 'incomplete', 'not attempted', 'unknown']);
const VALID_SUCCESS = new Set(['passed', 'failed', 'unknown']);
const VALID_EXIT_2004 = new Set(['time-out', 'suspend', 'logout', 'normal', '']);

const READ_ONLY_2004 = new Set([
  'cmi._version',
  'cmi.learner_id',
  'cmi.learner_name',
  'cmi.credit',
  'cmi.entry',
  'cmi.mode',
  'cmi.total_time',
  'cmi.launch_data',
  'cmi.completion_threshold',
  'cmi.scaled_passing_score',
  'cmi.max_time_allowed',
  'cmi.time_limit_action',
  'cmi.score._children',
  'cmi.objectives._children',
  'cmi.objectives._count',
  'cmi.interactions._children',
  'cmi.interactions._count',
  'cmi.learner_preference._children',
  'cmi.comments_from_learner._children',
  'cmi.comments_from_learner._count',
  'cmi.comments_from_lms._children',
  'cmi.comments_from_lms._count',
  'adl.nav.request_valid.continue',
  'adl.nav.request_valid.previous',
]);

const WRITE_ONLY_2004 = new Set(['cmi.session_time', 'cmi.exit']);

export function isValidIso8601Duration(val: string): boolean {
  return /^P(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?)?$/.test(val) && val !== 'P' && val !== 'PT';
}

export function parseIso8601DurationSeconds(val: string): number {
  const m = val.match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!m) return 0;
  const days = Number(m[3] ?? 0);
  const hours = Number(m[4] ?? 0);
  const mins = Number(m[5] ?? 0);
  const secs = Number(m[6] ?? 0);
  return days * 86400 + hours * 3600 + mins * 60 + secs;
}

export function formatIso8601Duration(totalSec: number): string {
  const safe = Math.max(0, totalSec);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Number((safe % 60).toFixed(2));
  return `PT${hours}H${mins}M${secs}S`;
}

export interface Scorm2004InitOptions {
  scoId: string;
  sessionId: string;
  learnerId: string;
  learnerName: string;
  mode?: 'normal' | 'browse' | 'review';
  credit?: 'credit' | 'no-credit';
  scaledPassingScore?: number;
  completionThreshold?: number;
  maxTimeAllowed?: string;
  timeLimitAction?: string;
  launchData?: string;
  canContinue?: boolean;
  canPrevious?: boolean;
  initialValues?: Record<string, string>;
  simulateCommitFailure?: boolean;
  simulateNetworkError?: boolean;
  onLog?: (entry: RuntimeLogEntry) => void;
  onCommit?: (snapshot: Record<string, string>) => void;
  onNavRequest?: (request: string) => void;
}

export class Scorm2004Engine {
  private initialized = false;
  private terminated = false;
  private lastError = '0';
  private data: Record<string, string>;
  private options: Scorm2004InitOptions;

  constructor(options: Scorm2004InitOptions) {
    this.options = options;
    const init = options.initialValues ?? {};
    const prevExit = init['cmi.exit'] ?? '';
    const hasResume = Boolean(init['cmi.suspend_data'] || init['cmi.location'] || prevExit === 'suspend');

    this.data = {
      ...init,
      'cmi._version': '1.0',
      'cmi.learner_id': options.learnerId,
      'cmi.learner_name': options.learnerName,
      'cmi.completion_status': init['cmi.completion_status'] || 'unknown',
      'cmi.success_status': init['cmi.success_status'] || 'unknown',
      'cmi.progress_measure': init['cmi.progress_measure'] ?? '',
      'cmi.location': init['cmi.location'] ?? '',
      'cmi.suspend_data': init['cmi.suspend_data'] ?? '',
      'cmi.total_time': init['cmi.total_time'] ?? 'PT0H0M0S',
      'cmi.session_time': 'PT0H0M0S',
      'cmi.entry': hasResume ? 'resume' : 'ab-initio',
      'cmi.exit': '',
      'cmi.mode': options.mode ?? 'normal',
      'cmi.credit': options.credit ?? 'credit',
      'cmi.launch_data': options.launchData ?? '',
      'cmi.completion_threshold':
        options.completionThreshold !== undefined ? String(options.completionThreshold) : '',
      'cmi.scaled_passing_score':
        options.scaledPassingScore !== undefined ? String(options.scaledPassingScore) : '',
      'cmi.max_time_allowed': options.maxTimeAllowed ?? '',
      'cmi.time_limit_action': options.timeLimitAction ?? '',
      'cmi.score._children': 'scaled,raw,min,max',
      'cmi.score.scaled': init['cmi.score.scaled'] ?? '',
      'cmi.score.raw': init['cmi.score.raw'] ?? '',
      'cmi.score.min': init['cmi.score.min'] ?? '0',
      'cmi.score.max': init['cmi.score.max'] ?? '100',
      'cmi.objectives._children': 'id,score,success_status,completion_status,progress_measure,description',
      'cmi.objectives._count': String(this.countIndexed('cmi.objectives.', init)),
      'cmi.interactions._children': 'id,type,objectives,timestamp,correct_responses,weighting,learner_response,result,latency,description',
      'cmi.interactions._count': String(this.countIndexed('cmi.interactions.', init)),
      'cmi.learner_preference._children': 'audio_level,language,delivery_speed,audio_captioning',
      'cmi.learner_preference.audio_level': init['cmi.learner_preference.audio_level'] ?? '1',
      'cmi.learner_preference.language': init['cmi.learner_preference.language'] ?? 'vi',
      'cmi.learner_preference.delivery_speed': init['cmi.learner_preference.delivery_speed'] ?? '1',
      'cmi.learner_preference.audio_captioning': init['cmi.learner_preference.audio_captioning'] ?? '0',
      'cmi.comments_from_learner._children': 'comment,location,timestamp',
      'cmi.comments_from_learner._count': String(this.countIndexed('cmi.comments_from_learner.', init)),
      'cmi.comments_from_lms._children': 'comment,location,timestamp',
      'cmi.comments_from_lms._count': String(this.countIndexed('cmi.comments_from_lms.', init)),
      'adl.nav.request': '_none_',
      'adl.nav.request_valid.continue': options.canContinue === false ? 'false' : 'true',
      'adl.nav.request_valid.previous': options.canPrevious === false ? 'false' : 'true',
    };
  }

  private countIndexed(prefix: string, map: Record<string, string>): number {
    let maxIdx = -1;
    for (const k of Object.keys(map)) {
      if (k.startsWith(prefix)) {
        const rest = k.slice(prefix.length);
        const idx = Number(rest.split('.')[0]);
        if (Number.isInteger(idx) && idx > maxIdx) maxIdx = idx;
      }
    }
    return maxIdx + 1;
  }

  public setSimulationFlags(flags: { simulateCommitFailure?: boolean; simulateNetworkError?: boolean }) {
    if (flags.simulateCommitFailure !== undefined) {
      this.options.simulateCommitFailure = flags.simulateCommitFailure;
    }
    if (flags.simulateNetworkError !== undefined) {
      this.options.simulateNetworkError = flags.simulateNetworkError;
    }
  }

  public getSnapshot(): Record<string, string> {
    return { ...this.data };
  }

  private emitLog(method: string, element: string, value: string, returnValue: string) {
    this.options.onLog?.({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      standard: '2004',
      scoId: this.options.scoId,
      sessionId: this.options.sessionId,
      method,
      element,
      value,
      returnValue,
      errorCode: this.lastError,
      errorString: SCORM2004_ERRORS[this.lastError] ?? 'Unknown Error',
    });
  }

  public Initialize(param: string): string {
    if (param !== '') {
      this.lastError = '201';
      this.emitLog('Initialize', param, '', 'false');
      return 'false';
    }
    if (this.initialized) {
      this.lastError = '103';
      this.emitLog('Initialize', param, '', 'false');
      return 'false';
    }
    if (this.terminated) {
      this.lastError = '104';
      this.emitLog('Initialize', param, '', 'false');
      return 'false';
    }
    if (this.options.simulateNetworkError) {
      this.lastError = '102';
      this.emitLog('Initialize', param, '', 'false');
      return 'false';
    }

    this.initialized = true;
    this.lastError = '0';
    this.emitLog('Initialize', '', '', 'true');
    return 'true';
  }

  public Terminate(param: string): string {
    if (param !== '') {
      this.lastError = '201';
      this.emitLog('Terminate', param, '', 'false');
      return 'false';
    }
    if (!this.initialized) {
      this.lastError = this.terminated ? '113' : '112';
      this.emitLog('Terminate', param, '', 'false');
      return 'false';
    }

    const totalSec =
      parseIso8601DurationSeconds(this.data['cmi.total_time'] ?? 'PT0H0M0S') +
      parseIso8601DurationSeconds(this.data['cmi.session_time'] ?? 'PT0H0M0S');
    this.data['cmi.total_time'] = formatIso8601Duration(totalSec);

    // Evaluate scaled_passing_score if score.scaled is present
    const scaledPass = Number(this.data['cmi.scaled_passing_score']);
    const scaledScore = Number(this.data['cmi.score.scaled']);
    if (
      this.data['cmi.scaled_passing_score'] !== '' &&
      this.data['cmi.score.scaled'] !== '' &&
      !Number.isNaN(scaledPass) &&
      !Number.isNaN(scaledScore) &&
      this.data['cmi.success_status'] === 'unknown'
    ) {
      this.data['cmi.success_status'] = scaledScore >= scaledPass ? 'passed' : 'failed';
    }

    const committed = this.Commit('');
    if (committed === 'false') {
      return 'false';
    }

    this.terminated = true;
    this.initialized = false;
    this.lastError = '0';
    this.emitLog('Terminate', '', '', 'true');

    const navReq = this.data['adl.nav.request'];
    if (navReq && navReq !== '_none_') {
      this.options.onNavRequest?.(navReq);
    }
    return 'true';
  }

  public GetValue(element: string): string {
    if (!this.initialized) {
      this.lastError = this.terminated ? '123' : '122';
      this.emitLog('GetValue', element, '', '');
      return '';
    }
    if (!element || typeof element !== 'string') {
      this.lastError = '201';
      this.emitLog('GetValue', String(element), '', '');
      return '';
    }
    if (WRITE_ONLY_2004.has(element)) {
      this.lastError = '405';
      this.emitLog('GetValue', element, '', '');
      return '';
    }
    if (element in this.data) {
      this.lastError = '0';
      const val = this.data[element];
      this.emitLog('GetValue', element, '', val);
      return val;
    }

    if (element.startsWith('adl.nav.request_valid.choice.')) {
      this.lastError = '0';
      this.emitLog('GetValue', element, '', 'true');
      return 'true';
    }

    if (
      element.startsWith('cmi.objectives.') ||
      element.startsWith('cmi.interactions.') ||
      element.startsWith('cmi.comments_from_learner.')
    ) {
      this.lastError = '403';
      this.emitLog('GetValue', element, '', '');
      return '';
    }

    this.lastError = '401';
    this.emitLog('GetValue', element, '', '');
    return '';
  }

  public SetValue(element: string, value: string): string {
    if (!this.initialized) {
      this.lastError = this.terminated ? '133' : '132';
      this.emitLog('SetValue', element, String(value), 'false');
      return 'false';
    }
    if (!element || typeof element !== 'string') {
      this.lastError = '201';
      this.emitLog('SetValue', String(element), String(value), 'false');
      return 'false';
    }
    const strVal = String(value);

    if (READ_ONLY_2004.has(element)) {
      this.lastError = '404';
      this.emitLog('SetValue', element, strVal, 'false');
      return 'false';
    }

    if (element === 'cmi.completion_status' && !VALID_COMPLETION.has(strVal)) {
      this.lastError = '406';
      this.emitLog('SetValue', element, strVal, 'false');
      return 'false';
    }
    if (element === 'cmi.success_status' && !VALID_SUCCESS.has(strVal)) {
      this.lastError = '406';
      this.emitLog('SetValue', element, strVal, 'false');
      return 'false';
    }
    if (element === 'cmi.exit' && !VALID_EXIT_2004.has(strVal)) {
      this.lastError = '406';
      this.emitLog('SetValue', element, strVal, 'false');
      return 'false';
    }
    if (element === 'cmi.session_time' && !isValidIso8601Duration(strVal)) {
      this.lastError = '406';
      this.emitLog('SetValue', element, strVal, 'false');
      return 'false';
    }
    if (element === 'cmi.score.scaled') {
      const n = Number(strVal);
      if (Number.isNaN(n) || n < -1 || n > 1) {
        this.lastError = '407';
        this.emitLog('SetValue', element, strVal, 'false');
        return 'false';
      }
    }
    if (element === 'cmi.progress_measure') {
      const n = Number(strVal);
      if (Number.isNaN(n) || n < 0 || n > 1) {
        this.lastError = '407';
        this.emitLog('SetValue', element, strVal, 'false');
        return 'false';
      }
    }
    if (element === 'cmi.suspend_data' && strVal.length > 64000) {
      this.lastError = '407';
      this.emitLog('SetValue', element, strVal, 'false');
      return 'false';
    }

    const arrayPrefixes = ['cmi.objectives.', 'cmi.interactions.', 'cmi.comments_from_learner.'];
    for (const prefix of arrayPrefixes) {
      if (element.startsWith(prefix)) {
        const rest = element.slice(prefix.length);
        const idx = Number(rest.split('.')[0]);
        if (!Number.isInteger(idx) || idx < 0) {
          this.lastError = '351';
          this.emitLog('SetValue', element, strVal, 'false');
          return 'false';
        }
        const countKey = `${prefix}_count`;
        const curr = Number(this.data[countKey] ?? '0');
        if (idx > curr) {
          this.lastError = '351';
          this.emitLog('SetValue', element, strVal, 'false');
          return 'false';
        }
        if (idx === curr) {
          this.data[countKey] = String(curr + 1);
        }
        this.data[element] = strVal;
        this.lastError = '0';
        this.emitLog('SetValue', element, strVal, 'true');
        return 'true';
      }
    }

    if (!(element in this.data)) {
      this.lastError = '401';
      this.emitLog('SetValue', element, strVal, 'false');
      return 'false';
    }

    this.data[element] = strVal;
    this.lastError = '0';
    this.emitLog('SetValue', element, strVal, 'true');
    return 'true';
  }

  public Commit(param: string): string {
    if (param !== '') {
      this.lastError = '201';
      this.emitLog('Commit', param, '', 'false');
      return 'false';
    }
    if (!this.initialized) {
      this.lastError = this.terminated ? '143' : '142';
      this.emitLog('Commit', param, '', 'false');
      return 'false';
    }
    if (this.options.simulateCommitFailure || this.options.simulateNetworkError) {
      this.lastError = '391';
      this.emitLog('Commit', '', '', 'false');
      return 'false';
    }

    this.lastError = '0';
    this.options.onCommit?.(this.getSnapshot());
    this.emitLog('Commit', '', '', 'true');
    return 'true';
  }

  public GetLastError(): string {
    return this.lastError;
  }

  public GetErrorString(code: string): string {
    return SCORM2004_ERRORS[String(code)] ?? 'Unknown Error';
  }

  public GetDiagnostic(code: string): string {
    const resolved = code === '' ? this.lastError : String(code);
    return `[SCORM 2004 Diagnostic ${resolved}] ${SCORM2004_ERRORS[resolved] ?? 'General Diagnostic'}`;
  }
}
