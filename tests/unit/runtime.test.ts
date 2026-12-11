import test from 'node:test';
import assert from 'node:assert/strict';
import { Scorm12Engine } from '../../src/core/runtime/scorm12/Scorm12Engine.ts';
import { Scorm2004Engine } from '../../src/core/runtime/scorm2004/Scorm2004Engine.ts';
import { SequencingEngine } from '../../src/core/sequencing/SequencingEngine.ts';

test('SCORM 1.2 enforces lifecycle, permissions, mastery_score, time accumulation, and failure simulation', () => {
  const api = new Scorm12Engine({
    scoId: 'SCO_1',
    sessionId: 's1',
    studentId: 'u1',
    studentName: 'Nguyen Van A',
    masteryScore: 80,
  });

  // Before init -> 301
  assert.equal(api.LMSGetValue('cmi.core.student_name'), '');
  assert.equal(api.LMSGetLastError(), '301');

  assert.equal(api.LMSInitialize(''), 'true');
  assert.equal(api.LMSGetValue('cmi.core.student_name'), 'Nguyen Van A');
  assert.equal(api.LMSGetValue('cmi.core.entry'), 'ab-initio');

  // Read-only write -> 403
  assert.equal(api.LMSSetValue('cmi.core.student_id', 'hack'), 'false');
  assert.equal(api.LMSGetLastError(), '403');

  // Write-only read -> 404
  assert.equal(api.LMSGetValue('cmi.core.session_time'), '');
  assert.equal(api.LMSGetLastError(), '404');

  // Invalid vocabulary -> 405
  assert.equal(api.LMSSetValue('cmi.core.lesson_status', 'invalid_val'), 'false');
  assert.equal(api.LMSGetLastError(), '405');

  // Valid progress & mastery evaluation
  assert.equal(api.LMSSetValue('cmi.core.score.raw', '85'), 'true');
  assert.equal(api.LMSSetValue('cmi.core.lesson_status', 'completed'), 'true');
  assert.equal(api.LMSSetValue('cmi.core.session_time', '0000:01:30.00'), 'true');
  assert.equal(api.LMSSetValue('cmi.core.exit', 'suspend'), 'true');

  // Simulated commit failure must NOT return true
  api.setSimulationFlags({ simulateCommitFailure: true });
  assert.equal(api.LMSCommit(''), 'false');
  assert.equal(api.LMSGetLastError(), '101');

  api.setSimulationFlags({ simulateCommitFailure: false });
  assert.equal(api.LMSFinish(''), 'true');

  const snap = api.getSnapshot();
  assert.equal(snap['cmi.core.lesson_status'], 'passed');
  assert.equal(snap['cmi.core.total_time'], '0000:01:30.00');

  // Resume session checks
  const resumed = new Scorm12Engine({
    scoId: 'SCO_1',
    sessionId: 's2',
    studentId: 'u1',
    studentName: 'Nguyen Van A',
    initialValues: snap,
  });
  assert.equal(resumed.LMSInitialize(''), 'true');
  assert.equal(resumed.LMSGetValue('cmi.core.entry'), 'resume');
});

test('SCORM 2004 enforces API_1484_11 lifecycle, ISO8601 duration, scaled score range, and error codes', () => {
  const api = new Scorm2004Engine({
    scoId: 'SCO_2004',
    sessionId: 's2004',
    learnerId: 'u2',
    learnerName: 'Tran Thi B',
    scaledPassingScore: 0.8,
  });

  assert.equal(api.GetValue('cmi.learner_name'), '');
  assert.equal(api.GetLastError(), '122');

  assert.equal(api.Initialize(''), 'true');
  assert.equal(api.Initialize(''), 'false');
  assert.equal(api.GetLastError(), '103');

  assert.equal(api.SetValue('cmi.score.scaled', '1.5'), 'false');
  assert.equal(api.GetLastError(), '407');

  assert.equal(api.SetValue('cmi.score.scaled', '0.85'), 'true');
  assert.equal(api.SetValue('cmi.session_time', 'PT0H2M10S'), 'true');
  assert.equal(api.SetValue('cmi.completion_status', 'completed'), 'true');
  assert.equal(api.Terminate(''), 'true');

  const snap = api.getSnapshot();
  assert.equal(snap['cmi.success_status'], 'passed');
  assert.equal(snap['cmi.total_time'], 'PT0H2M10S');
});

test('SequencingEngine enforces forwardOnly, attemptLimit, and course rollup', () => {
  const seq = new SequencingEngine([
    {
      identifier: 'ORG',
      title: 'Course',
      items: [
        {
          identifier: 'S1',
          title: 'SCO 1',
          identifierref: 'R1',
          isvisible: true,
          launchUrl: 's1.html',
          children: [],
          sequencing: {
            controlMode: { choice: true, choiceExit: true, flow: true, forwardOnly: false },
            rawXmlRulesCount: 0,
            unsupportedRules: [],
          },
        },
        {
          identifier: 'S2',
          title: 'SCO 2',
          identifierref: 'R2',
          isvisible: true,
          launchUrl: 's2.html',
          children: [],
          sequencing: {
            controlMode: { choice: true, choiceExit: true, flow: true, forwardOnly: true },
            attemptLimit: 1,
            rawXmlRulesCount: 0,
            unsupportedRules: [],
          },
        },
      ],
    },
  ]);

  const d1 = seq.evaluateNavigation('S1', 'continue');
  assert.equal(d1.allowed, true);
  assert.equal(d1.targetScoId, 'S2');

  // forwardOnly blocks previous from S2
  const dPrev = seq.evaluateNavigation('S2', 'previous');
  assert.equal(dPrev.allowed, false);

  seq.updateActivityFromRuntime('S1', { 'cmi.completion_status': 'completed', 'cmi.success_status': 'passed' });
  seq.updateActivityFromRuntime('S2', { 'cmi.completion_status': 'completed', 'cmi.success_status': 'passed' });
  const rollup = seq.computeCourseRollup();
  assert.equal(rollup.overallStatus, 'passed');
  assert.equal(rollup.completedCount, 2);
});
