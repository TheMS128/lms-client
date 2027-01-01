import type { LabForm, LectureForm, QuestionForm } from './types.js';

/**
 * Поля формы с файлами по одному: их нужно добавить в FormData рядом с файлами из поля files.
 * Пустые поля пропускаются, для сервера это и значит «нет значения».
 */
export function formFields(form: LectureForm | LabForm): [name: string, value: string][] {
  return Object.entries(form).flatMap(([name, value]) =>
    [value ?? []].flat().map((item): [string, string] => [name, String(item)]),
  );
}

/** Новый вопрос. Сервер ждёт все поля, даже те, что виду вопроса не нужны. */
export const emptyQuestion: QuestionForm = {
  type: 'SINGLE',
  text: '',
  points: 1,
  options: [
    { text: '', correct: true },
    { text: '', correct: false },
  ],
  correctAnswer: true,
  acceptedAnswers: null,
  numericValue: null,
  numericTolerance: null,
  pairs: [],
  orderedItems: null,
  gapText: null,
  referenceAnswer: null,
  partialCredit: false,
  caseSensitive: false,
  forgiveTypos: false,
};
