import type { SubjectCard } from './types.js';

const DATE = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const SCORE = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

// Время с часовым поясом показывается по поясу устройства, без пояса — как есть.
export const formatDate = (value: string) => DATE.format(new Date(value));

export const formatDateTime = (value: string) => `${formatDate(value)} ${TIME.format(new Date(value))}`;

export const formatScore = (value: number) => SCORE.format(value);

export const SUBJECT_TYPES: Record<SubjectCard['subjectType'], string> = {
  STANDARD: 'Стандартная',
  COURSE_PROJECT: 'Курсовой проект',
  PRACTICE: 'Практика',
  DIPLOMA: 'ВКР/Диплом',
};

export const ASSESSMENT_TYPES: Record<SubjectCard['assessmentType'], string> = {
  CREDIT: 'Зачёт',
  DIFF_CREDIT: 'Диф. зачёт',
  EXAM: 'Экзамен',
};
