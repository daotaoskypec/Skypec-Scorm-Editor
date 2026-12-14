import type { RuntimeLogEntry } from '../../../shared/types.ts';

export const SCORM12_ERRORS: Record<string, string> = {
  '0': 'No error',
  '101': 'General exception',
  '201': 'Invalid argument error',
  '202': 'Element cannot have children',
  '203': 'Element not an array - cannot have count',
  '301': 'Not initialized',
  '401': 'Not implemented error',
  '402': 'Invalid set value, element is a keyword',
  '403': 'Element is read only',
  '404': 'Element is write only',
  '405': 'Incorrect data type',
};

const VALID_LESSON_STATUS = new Set([
  'passed',
  'completed',
  'failed',
  'incomplete',
  'browsed',
  'not attempted',
]);

const VALID_EXIT = new Set(['time-out', 'suspend', 'logout', '']);

const READ_ONLY_ELEMENTS = new Set([
  'cmi.core._children',
  'cmi.core.student_id',
  'cmi.core.student_name',
  'cmi.core.credit',
  'cmi.core.entry',
  'cmi.core.total_time',
  'cmi.core.lesson_mode',
  'cmi.launch_data',
  'cmi.comments_from_lms',
  'cmi.student_data._children',
  'cmi.student_data.mastery_score',
  'cmi.student_data.max_time_allowed',
  'cmi.student_data.time_limit_action',
  'cmi.objectives._children',
  'cmi.objectives._count',
  'cmi.interactions._children',
  'cmi.interactions._count',
  'cmi.student_preference._children',
]);

const WRITE_ONLY_ELEMENTS = new Set(['cmi.core.session_time', 'cmi.core.exit']);

export interface Scorm12InitOptions {
  scoId: string;
  sessionId: string;
  studentId: string;
  studentName: string;
  lessonMode?: 'normal' | 'browse' | 'review';
  credit?: 'credit' | 'no-credit';
  masteryScore?: number;
  maxTimeAllowed?: string;
  timeLimitAction?: string;
  launchData?: string;
  initialValues?: Record<string, string>;
  simulateCommitFailure?: boolean;
  simulateNetworkError?: boolean;
  onLog?: (entry: RuntimeLogEntry) => void;
  onCommit?: (snapshot: Record<string, string>) => void;
}

export function isValidCmiTimespan(val: string): boolean {
  return /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/.test(val);
}

export function parseCmiTimespanSeconds(val: string): number {
  const m = val.match(/^(\d{2,4}):(\d{2}):(\d{2}(?:\.\d{1,2})?)$/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export function formatCmiTimespan(totalSec: number): string {
  const safe = Math.max(0, totalSec);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = (safe % 60).toFixed(2).padStart(5, '0');
  return `${String(hours).padStart(4, '0')}:${String(mins).padStart(2, '0')}:${secs}`;
}

export class Scorm12Engine {
  private initialized = false;
  private finished = false;
  private lastError = '0';
  private data: Record<string, string>;
  private options: Scorm12InitOptions;

  constructor(options: Scorm12InitOptions) {
    this.options = options;
    const init = options.initialValues ?? {};
    const prevExit = init['cmi.core.exit'] ?? '';
    const hasResume = Boolean(init['cmi.suspend_data'] || init['cmi.core.lesson_location'] || prevExit === 'suspend');

    this.data = {
      ...init,
      'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
      'cmi.core.student_id': options.studentId,
      'cmi.core.student_name': options.studentName,
      'cmi.core.lesson_location': init['cmi.core.lesson_location'] ?? '',
      'cmi.core.credit': options.credit ?? 'credit',
      'cmi.core.lesson_status': init['cmi.core.lesson_status'] || 'not attempted',
      'cmi.core.entry': hasResume ? 'resume' : 'ab-initio',
      'cmi.core.score._children': 'raw,min,max',
      'cmi.core.score.raw': init['cmi.core.score.raw'] ?? '',
      'cmi.core.score.min': init['cmi.core.score.min'] ?? '0',
      'cmi.core.score.max': init['cmi.core.score.max'] ?? '100',
      'cmi.core.total_time': init['cmi.core.total_time'] ?? '0000:00:00.00',
      'cmi.core.lesson_mode': options.lessonMode ?? 'normal',
      'cmi.core.exit': '',
      'cmi.core.session_time': '0000:00:00.00',
      'cmi.suspend_data': init['cmi.suspend_data'] ?? '',
      'cmi.launch_data': options.launchData ?? '',
      'cmi.comments': init['cmi.comments'] ?? '',
      'cmi.comments_from_lms': init['cmi.comments_from_lms'] ?? '',
      'cmi.objectives._children': 'id,score,status',
      'cmi.objectives._count': String(this.countIndexed('cmi.objectives.', init)),
      'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action',
      'cmi.student_data.mastery_score':
        options.masteryScore !== undefined ? String(options.masteryScore) : '',
      'cmi.student_data.max_time_allowed': options.maxTimeAllowed ?? '',
      'cmi.student_data.time_limit_action': options.timeLimitAction ?? '',
      'cmi.student_preference._children': 'audio,language,speed,text',
      'cmi.student_preference.audio': init['cmi.student_preference.audio'] ?? '0',
      'cmi.student_preference.language': init['cmi.student_preference.language'] ?? 'vi',
      'cmi.student_preference.speed': init['cmi.student_preference.speed'] ?? '0',
      'cmi.student_preference.text': init['cmi.student_preference.text'] ?? '0',
      'cmi.interactions._children': 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency',
      'cmi.interactions._count': String(this.countIndexed('cmi.interactions.', init)),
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
      standard: '1.2',
      scoId: this.options.scoId,
      sessionId: this.options.sessionId,
      method,
      element,
      value,
      returnValue,
      errorCode: this.lastError,
      errorString: SCORM12_ERRORS[this.lastError] ?? 'Unknown error',
    });
  }

  public LMSInitialize(param: string): string {
    if (param !== '') {
      this.lastError = '201';
      this.emitLog('LMSInitialize', param, '', 'false');
      return 'false';
    }
    if (this.initialized || this.finished) {
      this.lastError = '101';
      this.emitLog('LMSInitialize', param, '', 'false');
      return 'false';
    }
    if (this.options.simulateNetworkError) {
      this.lastError = '101';
      this.emitLog('LMSInitialize', param, '', 'false');
      return 'false';
    }
    this.initialized = true;
    this.lastError = '0';
    this.emitLog('LMSInitialize', '', '', 'true');
    return 'true';
  }

  public LMSFinish(param: string): string {
    if (param !== '') {
      this.lastError = '201';
      this.emitLog('LMSFinish', param, '', 'false');
      return 'false';
    }
    if (!this.initialized || this.finished) {
      this.lastError = '301';
      this.emitLog('LMSFinish', param, '', 'false');
      return 'false';
    }

    // Accumulate session_time into total_time per SCORM 1.2 spec
    const totalSec =
      parseCmiTimespanSeconds(this.data['cmi.core.total_time'] ?? '0000:00:00.00') +
      parseCmiTimespanSeconds(this.data['cmi.core.session_time'] ?? '0000:00:00.00');
    this.data['cmi.core.total_time'] = formatCmiTimespan(totalSec);

    // Apply mastery_score evaluation if completed without explicit pass/fail
    const mastery = Number(this.data['cmi.student_data.mastery_score']);
    const rawScore = Number(this.data['cmi.core.score.raw']);
    if (
      !Number.isNaN(mastery) &&
      this.data['cmi.student_data.mastery_score'] !== '' &&
      !Number.isNaN(rawScore) &&
      this.data['cmi.core.score.raw'] !== '' &&
      this.data['cmi.core.lesson_status'] === 'completed'
    ) {
      this.data['cmi.core.lesson_status'] = rawScore >= mastery ? 'passed' : 'failed';
    }

    const committed = this.LMSCommit('');
    if (committed === 'false') {
      return 'false';
    }

    this.finished = true;
    this.initialized = false;
    this.lastError = '0';
    this.emitLog('LMSFinish', '', '', 'true');
    return 'true';
  }

  public LMSGetValue(element: string): string {
    if (!this.initialized) {
      this.lastError = '301';
      this.emitLog('LMSGetValue', element, '', '');
      return '';
    }
    if (!element || typeof element !== 'string') {
      this.lastError = '201';
      this.emitLog('LMSGetValue', String(element), '', '');
      return '';
    }
    if (WRITE_ONLY_ELEMENTS.has(element) || element.endsWith('.pattern') || element.endsWith('.correct_responses')) {
      this.lastError = '404';
      this.emitLog('LMSGetValue', element, '', '');
      return '';
    }
    if (element.endsWith('._children') && !(element in this.data)) {
      this.lastError = '202';
      this.emitLog('LMSGetValue', element, '', '');
      return '';
    }
    if (element.endsWith('._count') && !(element in this.data)) {
      this.lastError = '203';
      this.emitLog('LMSGetValue', element, '', '');
      return '';
    }

    if (element in this.data) {
      this.lastError = '0';
      const val = this.data[element];
      this.emitLog('LMSGetValue', element, '', val);
      return val;
    }

    if (element.startsWith('cmi.objectives.') || element.startsWith('cmi.interactions.')) {
      this.lastError = '0';
      this.emitLog('LMSGetValue', element, '', '');
      return '';
    }

    this.lastError = '401';
    this.emitLog('LMSGetValue', element, '', '');
    return '';
  }

  public LMSSetValue(element: string, value: string): string {
    if (!this.initialized) {
      this.lastError = '301';
      this.emitLog('LMSSetValue', element, String(value), 'false');
      return 'false';
    }
    if (!element || typeof element !== 'string') {
      this.lastError = '201';
      this.emitLog('LMSSetValue', String(element), String(value), 'false');
      return 'false';
    }
    const strVal = String(value);

    if (element.endsWith('._children') || element.endsWith('._count')) {
      this.lastError = '402';
      this.emitLog('LMSSetValue', element, strVal, 'false');
      return 'false';
    }

    if (READ_ONLY_ELEMENTS.has(element)) {
      this.lastError = '403';
      this.emitLog('LMSSetValue', element, strVal, 'false');
      return 'false';
    }

    // Specific data type & vocabulary validations
    if (element === 'cmi.core.lesson_status' && !VALID_LESSON_STATUS.has(strVal)) {
      this.lastError = '405';
      this.emitLog('LMSSetValue', element, strVal, 'false');
      return 'false';
    }
    if (element === 'cmi.core.exit' && !VALID_EXIT.has(strVal)) {
      this.lastError = '405';
      this.emitLog('LMSSetValue', element, strVal, 'false');
      return 'false';
    }
    if (element === 'cmi.core.session_time' && !isValidCmiTimespan(strVal)) {
      this.lastError = '405';
      this.emitLog('LMSSetValue', element, strVal, 'false');
      return 'false';
    }
    if (
      element === 'cmi.core.score.raw' ||
      element === 'cmi.core.score.min' ||
      element === 'cmi.core.score.max'
    ) {
      const n = Number(strVal);
      if (strVal !== '' && (Number.isNaN(n) || n < 0 || n > 100)) {
        this.lastError = '405';
        this.emitLog('LMSSetValue', element, strVal, 'false');
        return 'false';
      }
    }
    if (element === 'cmi.suspend_data' && strVal.length > 4096) {
      this.lastError = '405';
      this.emitLog('LMSSetValue', element, strVal, 'false');
      return 'false';
    }

    // Dynamic array index updates for objectives and interactions
    const objMatch = element.match(/^cmi\.objectives\.(\d+)\./);
    if (objMatch) {
      const idx = Number(objMatch[1]);
      const currCount = Number(this.data['cmi.objectives._count'] ?? '0');
      if (idx > currCount) {
        this.lastError = '201';
        this.emitLog('LMSSetValue', element, strVal, 'false');
        return 'false';
      }
      if (idx === currCount) {
        this.data['cmi.objectives._count'] = String(currCount + 1);
      }
      this.data[element] = strVal;
      this.lastError = '0';
      this.emitLog('LMSSetValue', element, strVal, 'true');
      return 'true';
    }

    const intMatch = element.match(/^cmi\.interactions\.(\d+)\./);
    if (intMatch) {
      const idx = Number(intMatch[1]);
      const currCount = Number(this.data['cmi.interactions._count'] ?? '0');
      if (idx > currCount) {
        this.lastError = '201';
        this.emitLog('LMSSetValue', element, strVal, 'false');
        return 'false';
      }
      if (idx === currCount) {
        this.data['cmi.interactions._count'] = String(currCount + 1);
      }
      this.data[element] = strVal;
      this.lastError = '0';
      this.emitLog('LMSSetValue', element, strVal, 'true');
      return 'true';
    }

    if (!(element in this.data)) {
      this.lastError = '401';
      this.emitLog('LMSSetValue', element, strVal, 'false');
      return 'false';
    }

    this.data[element] = strVal;
    this.lastError = '0';
    this.emitLog('LMSSetValue', element, strVal, 'true');
    return 'true';
  }

  public LMSCommit(param: string): string {
    if (param !== '') {
      this.lastError = '201';
      this.emitLog('LMSCommit', param, '', 'false');
      return 'false';
    }
    if (!this.initialized) {
      this.lastError = '301';
      this.emitLog('LMSCommit', param, '', 'false');
      return 'false';
    }
    if (this.options.simulateCommitFailure || this.options.simulateNetworkError) {
      this.lastError = '101';
      this.emitLog('LMSCommit', '', '', 'false');
      return 'false';
    }

    this.lastError = '0';
    this.options.onCommit?.(this.getSnapshot());
    this.emitLog('LMSCommit', '', '', 'true');
    return 'true';
  }

  public LMSGetLastError(): string {
    return this.lastError;
  }

  public LMSGetErrorString(code: string): string {
    return SCORM12_ERRORS[String(code)] ?? 'Unknown error';
  }

  public LMSGetDiagnostic(code: string): string {
    const resolved = code === '' ? this.lastError : String(code);
    return `[SCORM 1.2 Diagnostic ${resolved}] ${SCORM12_ERRORS[resolved] ?? 'General diagnostic'}`;
  }
}
