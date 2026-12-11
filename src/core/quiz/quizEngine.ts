import * as cheerio from 'cheerio';
import { QuizItem, QuizQuestionType } from '../../shared/types.ts';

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
  // 1. Direct JSON quiz file (e.g. quiz.json, data/quiz-20.json, slide-review-questions.json)
  if (ext === '.json') {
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
              ? `Tệp ${filePath} chứa dữ liệu tổng hợp của khóa học (lý thuyết + bài tập). Hãy chỉnh sửa ở tệp quiz riêng hoặc trong tab Mã nguồn.`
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

  // 2. HTML embedded JSON quiz (<script type="application/json" id="scorm-quiz-data">)
  if (ext === '.html' || ext === '.htm') {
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

export function saveQuizItemsToContent(
  fileContent: string,
  ext: string,
  updatedItems: QuizItem[],
  quizSettings?: { masteryScore?: number; maxAttempts?: number; timeLimitSec?: number }
): { updatedContent: string; saved: boolean } {
  const editableItems = updatedItems.filter((q) => q.editable);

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

  if (ext === '.json') {
    try {
      const existing = JSON.parse(fileContent) as Record<string, unknown>;
      if (existing && typeof existing === 'object' && Array.isArray(existing.questions)) {
        const origQuestions = existing.questions as RawQuizQuestion[];
        const usesSkypecStemSchema = origQuestions.some(
          (q) => typeof q.stem === 'string' || typeof q.correct_index === 'number'
        );
        if (usesSkypecStemSchema) {
          existing.questions = editableItems.map((q, idx) => {
            const orig = origQuestions[idx] ?? {};
            const correctIndex = Math.max(
              0,
              q.options.findIndex((o) => o.isCorrect)
            );
            return {
              ...orig,
              id: orig.id || `Q${String(idx + 1).padStart(2, '0')}`,
              stem: q.prompt,
              options: q.options.map((o) => o.text),
              correct_index: correctIndex,
              explanation: q.feedbackCorrect ?? orig.explanation ?? '',
            };
          });
          if ('selected_count' in existing) {
            existing.selected_count = editableItems.length;
          }
          return {
            updatedContent: JSON.stringify(existing, null, 2),
            saved: true,
          };
        }
        const merged = {
          ...existing,
          ...buildStandardPayload(),
        };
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

  if (ext === '.html' || ext === '.htm') {
    const $ = cheerio.load(fileContent, { xml: false });
    const $script = $('script#scorm-quiz-data[type="application/json"]');
    if ($script.length > 0) {
      $script.text('\n' + JSON.stringify(buildStandardPayload(), null, 2) + '\n');
      return { updatedContent: $.html(), saved: true };
    }
  }

  return { updatedContent: fileContent, saved: false };
}
