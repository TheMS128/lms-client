import { skipToken, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, use } from 'react';
import type { LmsApi } from './api.js';
import { retryFailure } from './errors.js';
import type { Answer, Attempt, Grade, Requirement } from './types.js';

const LmsContext = createContext<LmsApi | null>(null);

/** Передаёт хукам клиент: `<LmsProvider value={createLmsApi(…)}>`. */
export const LmsProvider = LmsContext.Provider;

export function useLms(): LmsApi {
  const lms = use(LmsContext);
  if (!lms) {
    throw new Error('Хуки lms-client работают только внутри LmsProvider');
  }
  return lms;
}

/** Кто вошёл. За время сеанса это не меняется, поэтому данные сами не устаревают. */
export function useSession() {
  const lms = useLms();
  return useQuery({ queryKey: ['session'], queryFn: lms.session, staleTime: Infinity });
}

export function useSubjects() {
  const lms = useLms();
  return useQuery({ queryKey: ['subjects'], queryFn: lms.subjects });
}

/** Ближайшие сроки вошедшего студента. */
export function useDeadlines() {
  const lms = useLms();
  return useQuery({ queryKey: ['deadlines'], queryFn: lms.deadlines });
}

export function useCourse(id: number) {
  const lms = useLms();
  return useQuery({ queryKey: ['course', id], queryFn: () => lms.course(id) });
}

/** Статистика вошедшего студента по предмету. */
export function useStudentStatistics(subjectId: number) {
  const lms = useLms();
  return useQuery({ queryKey: ['statistics', subjectId], queryFn: () => lms.studentStatistics(subjectId) });
}

/** Статистика всего предмета, для преподавателя и администратора. */
export function useSubjectStatistics(subjectId: number) {
  const lms = useLms();
  return useQuery({ queryKey: ['subject-statistics', subjectId], queryFn: () => lms.subjectStatistics(subjectId) });
}

/** Кого можно включить в отчёт, для деканата и администратора. */
export function useReportOptions() {
  const lms = useLms();
  return useQuery({ queryKey: ['report-options'], queryFn: lms.reportOptions });
}

/** Студент сдал работу или завершил тест: его баллы, статусы и сроки могли измениться. */
function refreshProgress(queryClient: QueryClient, subjectId: number) {
  for (const queryKey of [['course', subjectId], ['statistics', subjectId], ['subjects'], ['deadlines']]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/** @param id без него запрос не отправляется */
export function useLab(id: number | undefined) {
  const lms = useLms();
  return useQuery({ queryKey: ['lab', id], queryFn: id === undefined ? skipToken : () => lms.lab(id) });
}

/** Отправляет новую версию решения. Ответ — обновлённая страница лабораторной. */
export function useSubmitLab(id: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form: FormData) => lms.submitLab(id, form),
    onSuccess: (lab) => {
      queryClient.setQueryData(['lab', id], lab);
      refreshProgress(queryClient, lab.subjectId);
    },
  });
}

const DRAFT_POLL_INTERVAL = 15_000;

/** @param id без него запрос не отправляется */
export function useLabReview(id: number | undefined) {
  const lms = useLms();
  return useQuery({
    queryKey: ['review', id],
    queryFn: id === undefined ? skipToken : () => lms.labReview(id),
    // Пока черновики готовятся, страница сама узнаёт о новых.
    refetchInterval: ({ state }) =>
      state.data?.submissions.some(({ draft }) => draft?.status === 'WAITING') ? DRAFT_POLL_INTERVAL : false,
  });
}

/** Действие преподавателя на странице проверки. Ответ на любое из них — обновлённая страница. */
export type ReviewAction =
  | { kind: 'requirements'; requirements: Requirement[] }
  | { kind: 'grade'; versionId: number; grade: Grade }
  | { kind: 'reject' | 'prepare'; versionId: number };

export function useReviewAction(labId: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: ReviewAction) => {
      switch (action.kind) {
        case 'requirements':
          return lms.saveRequirements(labId, action.requirements);
        case 'grade':
          return lms.gradeVersion(action.versionId, action.grade);
        case 'reject':
          return lms.rejectDraft(action.versionId);
        case 'prepare':
          return lms.prepareDraft(action.versionId);
      }
    },
    onSuccess: async (review) => {
      // Опрос, начатый до действия, вернул бы прежнее состояние.
      await queryClient.cancelQueries({ queryKey: ['review', labId] });
      queryClient.setQueryData(['review', labId], review);
      void queryClient.invalidateQueries({ queryKey: ['subject-statistics', review.subjectId] });
      void queryClient.invalidateQueries({ queryKey: ['gradebook', review.subjectId] });
    },
  });
}

/** @param id без него запрос не отправляется */
export function useTest(id: number | undefined) {
  const lms = useLms();
  return useQuery({ queryKey: ['test', id], queryFn: id === undefined ? skipToken : () => lms.test(id) });
}

export function useStartAttempt(testId: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => lms.startAttempt(testId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['test', testId] }),
  });
}

/** Ответы дальше живут на странице, поэтому попытка читается один раз и после ухода со страницы забывается. */
export function useAttempt(testId: number) {
  const lms = useLms();
  return useQuery({
    queryKey: ['attempt', testId],
    queryFn: () => lms.attempt(testId),
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useSubmitAttempt(attempt: Attempt) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (answers: Answer[]) => lms.submitAttempt(attempt.id, answers),
    retry: retryFailure,
    onSuccess: (result) => {
      queryClient.setQueryData(['result', attempt.id], result);
      void queryClient.invalidateQueries({ queryKey: ['test', attempt.testId] });
      refreshProgress(queryClient, result.subjectId);
    },
  });
}

/** @param attemptId без него запрос не отправляется */
export function useResult(attemptId: number | undefined) {
  const lms = useLms();
  return useQuery({
    queryKey: ['result', attemptId],
    queryFn: attemptId === undefined ? skipToken : () => lms.result(attemptId),
  });
}
