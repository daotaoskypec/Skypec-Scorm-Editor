import * as cheerio from 'cheerio';
import type { QuizItem, QuizQuestionType } from '../../shared/types.ts';
import { parseJsDataAssignment } from '../editor/contentExtractor.ts';

export interface StructuredQuizPayload {
  title?: string;
  masteryScore?: number;
  timeLimitSec?: number;
  maxAttempts?: number;
  questions: Array<{
    id: string;
    type: QuizQuestionType;
    prompt: string;
    points: number;
    options?: Array<{ id: string; text: string; isCorrect: boolean; feedback?: string }>;
    correctAnswerText?: string;
    feedbackCorrect?: string;
    feedbackIncorrect?: string;
  }>;
}

interface RawQuizOptionObject {
  id?: string;
  text?: string;
  isCorrect?: boolean;
  feedback?: string;
}

interface RawQuizQuestion {
  id?: string;
  type?: QuizQuestionType;
  prompt?: string;
  stem?: string;
  q?: string;
  points?: number;
  options?: Array<RawQuizOptionObject | string>;
  choices?: string[];
  correct_index?: number;
  answer?: number;
  correctAnswerText?: string;
  feedbackCorrect?: string;
  explanation?: string;
  feedbackIncorrect?: string;
}

function normalizeQuizQuestion(
  q: RawQuizQuestion,
  index: number,
  projectId: string,
  filePath: string,
  defaults: {
    maxAttempts?: number;
    timeLimitSec?: number;
    masteryScore?: number;
    editable: boolean;
    readOnlyReason?: string;
  }
): QuizItem {
  const promptText = q.prompt ?? q.stem ?? q.q ?? '';
  const rawOptions = Array.isArray(q.options) ? q.options : Array.isArray(q.choices) ? q.choices : [];
  const correctIdx = typeof q.correct_index === 'number' ? q.correct_index : typeof q.answer === 'number' ? q.answer : -1;

  const options = rawOptions.map((opt, oi) => {
    if (typeof opt === 'string') {
      return {
        id: `opt-${oi}`,
        text: opt,
        isCorrect: oi === correctIdx,
      };
    }
    return {
      id: opt.id || `opt-${oi}`,
      text: opt.text ?? '',
      isCorrect: typeof opt.isCorrect === 'boolean' ? opt.isCorrect : oi === correctIdx,
      feedback: opt.feedback,
    };
  });

  return {
    id: `${filePath}::q${index}${q.id ? `::${q.id}` : ''}`,
    projectId,
    filePath,
    questionType: q.type ?? 'single_choice',
    prompt: promptText,
    options,
    correctAnswerText: q.correctAnswerText,
    points: q.points ?? 10,
    feedbackCorrect: q.feedbackCorrect ?? q.explanation,
    feedbackIncorrect: q.feedbackIncorrect,
    maxAttempts: defaults.maxAttempts,
    timeLimitSec: defaults.timeLimitSec,
    masteryScore: defaults.masteryScore,
    editable: defaults.editable,
    readOnlyReason: defaults.readOnlyReason,
  };
}

export function extractQuizItemsFromFile(
  projectId: string,
  filePath: string,
  content: string,
  ext: string
): QuizItem[] {
  const lowerExt = ext.toLowerCase();

  // 1. Direct JSON quiz file (e.g. quiz.json, data/quiz-20.json, slide-review-questions.json)
  if (lowerExt === '.json') {
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.questions)) {
        const isCompositeCourseData =
          'theory' in parsed || 'modules' in parsed || 'chapters' in parsed || 'pages' in parsed;
        const questions = parsed.questions as RawQuizQuestion[];
        return questions.map((q, i) =>
          normalizeQuizQuestion(q, i, projectId, filePath, {
            maxAttempts: typeof parsed.maxAttempts === 'number' ? parsed.maxAttempts : undefined,
            timeLimitSec: typeof parsed.timeLimitSec === 'number' ? parsed.timeLimitSec : undefined,
            masteryScore:
              typeof parsed.masteryScore === 'number'
                ? parsed.masteryScore
                : typeof parsed.pass_mark === 'number'
                ? parsed.pass_mark
                : undefined,
            editable: !isCompositeCourseData,
            readOnlyReason: isCompositeCourseData
              ? `Tệp ${filePath} là bản sao JSON tổng hợp. Hãy chỉnh sửa câu hỏi ở tệp dữ liệu thực thi (.js) hoặc tệp quiz riêng.`
              : undefined,
          })
        );
      }

      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.slide_question_sets)) {
        const sets = parsed.slide_question_sets as Array<{ slide_id?: string; title?: string; questions?: RawQuizQuestion[] }>;
        const out: QuizItem[] = [];
        let idx = 0;
        for (const set of sets) {
          for (const q of set.questions ?? []) {
            out.push(
              normalizeQuizQuestion(q, idx++, projectId, filePath, {
                editable: false,
                readOnlyReason: `Câu hỏi ôn tập theo slide (${set.slide_id ?? 'slide'}) trong ${filePath}. Chỉnh sửa trực tiếp trong tab Mã nguồn.`,
              })
            );
          }
        }
        return out;
      }
    } catch {
      return [];
    }
  }

  // 1b. Course data assignment JS file (e.g. data/course-data.js: window.COURSE_DATA = {...};)
  if (lowerExt === '.js') {
    const jsParsed = parseJsDataAssignment(content);
    if (jsParsed && jsParsed.parsed && typeof jsParsed.parsed === 'object') {
      const parsed = jsParsed.parsed as Record<string, unknown>;
      if (Array.isArray(parsed.questions)) {
        const questions = parsed.questions as RawQuizQuestion[];
        return questions.map((q, i) =>
          normalizeQuizQuestion(q, i, projectId, filePath, {
            maxAttempts: typeof parsed.maxAttempts === 'number' ? parsed.maxAttempts : undefined,
            timeLimitSec: typeof parsed.timeLimitSec === 'number' ? parsed.timeLimitSec : undefined,
            masteryScore:
              typeof parsed.masteryScore === 'number'
                ? parsed.masteryScore
                : typeof parsed.pass_mark === 'number'
                ? parsed.pass_mark
                : undefined,
            editable: true,
          })
        );
      }
    }
    return [];
  }

  // 2. HTML embedded JSON quiz (<script type="application/json" id="scorm-quiz-data">)
  if (lowerExt === '.html' || lowerExt === '.htm') {
    const $ = cheerio.load(content);
    const jsonScript = $('script#scorm-quiz-data[type="application/json"]').html();
    if (jsonScript) {
      try {
        const parsed = JSON.parse(jsonScript) as Partial<StructuredQuizPayload>;
        if (Array.isArray(parsed.questions)) {
          return (parsed.questions as RawQuizQuestion[]).map((q, i) =>
            normalizeQuizQuestion(q, i, projectId, filePath, {
              maxAttempts: parsed.maxAttempts,
              timeLimitSec: parsed.timeLimitSec,
              masteryScore: parsed.masteryScore,
              editable: true,
            })
          );
        }
      } catch {
        // Fall through
      }
    }

    // 3. Detect proprietary/compiled quiz markers where grading logic is opaque
    if (content.includes('cmi.interactions') && !jsonScript) {
      return [
        {
          id: `${filePath}::opaque-quiz`,
          projectId,
          filePath,
          questionType: 'single_choice',
          prompt: 'Bài kiểm tra sử dụng mã JS đóng gói riêng (cmi.interactions runtime logging).',
          options: [],
          points: 0,
          editable: false,
          readOnlyReason:
            'Không xác định được ngân hàng câu hỏi nguồn rõ ràng (cmi.interactions chỉ là log kết quả gửi lên LMS, không phải nguồn câu hỏi). Chỉnh sửa trực tiếp trong Source Code Editor.',
        },
      ];
    }
  }

  return [];
}

function applyQuizItemsToStructuredObject(
  existing: Record<string, unknown>,
  editableItems: QuizItem[],
  quizSettings?: { masteryScore?: number; maxAttempts?: number; timeLimitSec?: number }
): Record<string, unknown> {
  const origQuestions = Array.isArray(existing.questions) ? (existing.questions as RawQuizQuestion[]) : [];
  const usesSkypecStemSchema =
    origQuestions.some((q) => typeof q.stem === 'string' || typeof q.correct_index === 'number') ||
    'modules' in existing;

  if (usesSkypecStemSchema) {
    const origById = new Map<string, RawQuizQuestion>();
    for (const oq of origQuestions) {
      if (oq.id) origById.set(String(oq.id), oq);
    }

    const updatedQuestions = editableItems.map((q, idx) => {
      const parsedId = q.id.includes('::') ? q.id.split('::').pop() || '' : q.id;
      const orig = (parsedId && origById.get(parsedId)) || origQuestions[idx] || {};
      const correctIndex = Math.max(
        0,
        q.options.findIndex((o) => o.isCorrect)
      );
      return {
        ...orig,
        id: orig.id || (parsedId && !parsedId.startsWith('q-') ? parsedId : `Q${String(idx + 1).padStart(2, '0')}`),
        stem: q.prompt,
        options: q.options.map((o) => o.text),
        correct_index: correctIndex,
        explanation: q.feedbackCorrect ?? orig.explanation ?? '',
      };
    });

    existing.questions = updatedQuestions;
    if ('selected_count' in existing) {
      existing.selected_count = updatedQuestions.length;
    }
    if ('quiz_count' in existing) {
      existing.quiz_count = updatedQuestions.length;
    }
    if (quizSettings?.masteryScore !== undefined && 'pass_mark' in existing) {
      existing.pass_mark = quizSettings.masteryScore;
    }

    // Keep nested module.questions and module.quiz_slides[].questions synchronized by question id
    const byId = new Map<string, Record<string, unknown>>();
    for (const uq of updatedQuestions) {
      if (uq.id) byId.set(String(uq.id), uq);
    }
    if (Array.isArray(existing.modules)) {
      for (const mod of existing.modules as Array<Record<string, unknown>>) {
        if (!mod || typeof mod !== 'object') continue;
        if (Array.isArray(mod.questions)) {
          mod.questions = (mod.questions as Array<Record<string, unknown>>).map((mq) => {
            const matched = mq?.id ? byId.get(String(mq.id)) : undefined;
            return matched ? { ...mq, ...matched } : mq;
          });
        }
        if (Array.isArray(mod.quiz_slides)) {
          for (const qs of mod.quiz_slides as Array<Record<string, unknown>>) {
            if (qs && typeof qs === 'object' && Array.isArray(qs.questions)) {
              qs.questions = (qs.questions as Array<Record<string, unknown>>).map((qq) => {
                const matched = qq?.id ? byId.get(String(qq.id)) : undefined;
                return matched ? { ...qq, ...matched } : qq;
              });
            }
          }
        }
      }
    }

    return existing;
  }

  return {
    ...existing,
    masteryScore: quizSettings?.masteryScore ?? editableItems[0]?.masteryScore ?? (existing.masteryScore as number | undefined) ?? 80,
    maxAttempts: quizSettings?.maxAttempts ?? editableItems[0]?.maxAttempts ?? (existing.maxAttempts as number | undefined) ?? 3,
    timeLimitSec: quizSettings?.timeLimitSec ?? editableItems[0]?.timeLimitSec ?? (existing.timeLimitSec as number | undefined) ?? 600,
    questions: editableItems.map((q) => ({
      id: q.id.includes('::') ? q.id.split('::').pop() || q.id : q.id,
      type: q.questionType,
      prompt: q.prompt,
      points: q.points,
      options: q.options,
      correctAnswerText: q.correctAnswerText,
      feedbackCorrect: q.feedbackCorrect,
      feedbackIncorrect: q.feedbackIncorrect,
    })),
  };
}

export function saveQuizItemsToContent(
  fileContent: string,
  ext: string,
  updatedItems: QuizItem[],
  quizSettings?: { masteryScore?: number; maxAttempts?: number; timeLimitSec?: number }
): { updatedContent: string; saved: boolean } {
  const editableItems = updatedItems.filter((q) => q.editable);
  const lowerExt = ext.toLowerCase();

  const buildStandardPayload = (): StructuredQuizPayload => ({
    masteryScore: quizSettings?.masteryScore ?? editableItems[0]?.masteryScore ?? 80,
    maxAttempts: quizSettings?.maxAttempts ?? editableItems[0]?.maxAttempts ?? 3,
    timeLimitSec: quizSettings?.timeLimitSec ?? editableItems[0]?.timeLimitSec ?? 600,
    questions: editableItems.map((q) => ({
      id: q.id.includes('::') ? q.id.split('::').pop() || q.id : q.id,
      type: q.questionType,
      prompt: q.prompt,
      points: q.points,
      options: q.options,
      correctAnswerText: q.correctAnswerText,
      feedbackCorrect: q.feedbackCorrect,
      feedbackIncorrect: q.feedbackIncorrect,
    })),
  });

  if (lowerExt === '.json') {
    try {
      const existing = JSON.parse(fileContent) as Record<string, unknown>;
      if (existing && typeof existing === 'object' && Array.isArray(existing.questions)) {
        const merged = applyQuizItemsToStructuredObject(existing, editableItems, quizSettings);
        return {
          updatedContent: JSON.stringify(merged, null, 2),
          saved: true,
        };
      }
    } catch {
      // Fallback below
    }
    return {
      updatedContent: JSON.stringify(buildStandardPayload(), null, 2),
      saved: true,
    };
  }

  if (lowerExt === '.js') {
    const jsParsed = parseJsDataAssignment(fileContent);
    if (jsParsed && jsParsed.parsed && typeof jsParsed.parsed === 'object') {
      const existing = jsParsed.parsed as Record<string, unknown>;
      if (Array.isArray(existing.questions)) {
        const merged = applyQuizItemsToStructuredObject(existing, editableItems, quizSettings);
        return {
          updatedContent: `${jsParsed.prefix}${JSON.stringify(merged)}${jsParsed.suffix || ';'}`,
          saved: true,
        };
      }
    }
    return { updatedContent: fileContent, saved: false };
  }

  if (lowerExt === '.html' || lowerExt === '.htm') {
    const $ = cheerio.load(fileContent, { xml: false });
    const $script = $('script#scorm-quiz-data[type="application/json"]');
    if ($script.length > 0) {
      $script.text('\n' + JSON.stringify(buildStandardPayload(), null, 2) + '\n');
      return { updatedContent: $.html(), saved: true };
    }
  }

  return { updatedContent: fileContent, saved: false };
}

/**
 * Mirrors matching-ID quiz edits (e.g. from data/quiz-20.json) into sibling composite course data (.js/.json)
 * without removing other questions that live only in the composite course bank.
 */
export function mergeUpdatedQuestionsByIdIntoCourseData(
  courseContent: string,
  ext: string,
  updatedItems: QuizItem[]
): { updatedContent: string; changed: boolean } {
  const lowerExt = ext.toLowerCase();
  let root: Record<string, unknown> | null = null;
  let jsWrap: { prefix: string; suffix: string } | null = null;

  if (lowerExt === '.json') {
    try {
      root = JSON.parse(courseContent) as Record<string, unknown>;
    } catch {
      return { updatedContent: courseContent, changed: false };
    }
  } else if (lowerExt === '.js') {
    const parsed = parseJsDataAssignment(courseContent);
    if (!parsed || !parsed.parsed || typeof parsed.parsed !== 'object') {
      return { updatedContent: courseContent, changed: false };
    }
    root = parsed.parsed as Record<string, unknown>;
    jsWrap = { prefix: parsed.prefix, suffix: parsed.suffix };
  } else {
    return { updatedContent: courseContent, changed: false };
  }

  if (!root || !Array.isArray(root.questions)) {
    return { updatedContent: courseContent, changed: false };
  }

  const byId = new Map<string, QuizItem>();
  for (const item of updatedItems) {
    const qid = item.id.includes('::') ? item.id.split('::').pop() || item.id : item.id;
    if (qid) byId.set(qid, item);
  }

  let changed = false;
  const patchQuestionObj = (q: Record<string, unknown>) => {
    const id = q.id ? String(q.id) : '';
    const upd = id ? byId.get(id) : undefined;
    if (!upd) return q;
    changed = true;
    const correctIndex = Math.max(
      0,
      upd.options.findIndex((o) => o.isCorrect)
    );
    if (typeof q.stem === 'string' || typeof q.correct_index === 'number') {
      return {
        ...q,
        stem: upd.prompt,
        options: upd.options.map((o) => o.text),
        correct_index: correctIndex,
        explanation: upd.feedbackCorrect ?? q.explanation ?? '',
      };
    }
    return {
      ...q,
      prompt: upd.prompt,
      type: upd.questionType,
      points: upd.points,
      options: upd.options,
      feedbackCorrect: upd.feedbackCorrect,
      feedbackIncorrect: upd.feedbackIncorrect,
    };
  };

  root.questions = (root.questions as Array<Record<string, unknown>>).map(patchQuestionObj);
  if (Array.isArray(root.modules)) {
    for (const mod of root.modules as Array<Record<string, unknown>>) {
      if (!mod || typeof mod !== 'object') continue;
      if (Array.isArray(mod.questions)) {
        mod.questions = (mod.questions as Array<Record<string, unknown>>).map(patchQuestionObj);
      }
      if (Array.isArray(mod.quiz_slides)) {
        for (const qs of mod.quiz_slides as Array<Record<string, unknown>>) {
          if (qs && typeof qs === 'object' && Array.isArray(qs.questions)) {
            qs.questions = (qs.questions as Array<Record<string, unknown>>).map(patchQuestionObj);
          }
        }
      }
    }
  }

  if (!changed) return { updatedContent: courseContent, changed: false };
  const updatedContent = jsWrap
    ? `${jsWrap.prefix}${JSON.stringify(root)}${jsWrap.suffix || ';'}`
    : JSON.stringify(root, null, 2);
  return { updatedContent, changed: true };
}
