import { skipToken, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useLms } from './hooks.js';
import type { Gradebook, LabSettings, Lecture, QuestionForm, SubjectAccess, TestForm, TestSettings } from './types.js';

// Хуки преподавателя и администратора: материалы курса, публикация предмета, его группы и оценки.

/**
 * Материалы предмета изменились: вместе с ними могли измениться счётчики, статистика, ведомость
 * и готовность к публикации.
 */
function refreshCourse(queryClient: QueryClient, subjectId: number) {
  const ofSubject = ['course', 'access', 'subject-statistics', 'gradebook'].map((name) => [name, subjectId]);
  for (const queryKey of [...ofSubject, ['subjects']]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/** @param id без него запрос не отправляется: лекция ещё не создана */
export function useLecture(id: number | undefined) {
  const lms = useLms();
  return useQuery({ queryKey: ['lecture', id], queryFn: id === undefined ? skipToken : () => lms.lecture(id) });
}

/** @param id без него запрос не отправляется: работа ещё не создана */
export function useLabSettings(id: number | undefined) {
  const lms = useLms();
  return useQuery({
    queryKey: ['lab-settings', id],
    queryFn: id === undefined ? skipToken : () => lms.labSettings(id),
  });
}

/** @param id без него запрос не отправляется: тест ещё не создан */
export function useTestSettings(id: number | undefined) {
  const lms = useLms();
  return useQuery({
    queryKey: ['test-settings', id],
    queryFn: id === undefined ? skipToken : () => lms.testSettings(id),
  });
}

/** @param id без него запрос не отправляется: вопрос ещё не создан */
export function useQuestion(id: number | undefined) {
  const lms = useLms();
  return useQuery({ queryKey: ['question', id], queryFn: id === undefined ? skipToken : () => lms.question(id) });
}

export function useSubjectAccess(subjectId: number) {
  const lms = useLms();
  return useQuery({ queryKey: ['access', subjectId], queryFn: () => lms.subjectAccess(subjectId) });
}

/**
 * Сохраняет лекцию.
 *
 * @param send отправка формы с файлами: методы `createLecture` и `updateLecture` или своя, если нужен ход передачи
 */
export function useSaveLecture<Form>(send: (form: Form) => Promise<Lecture>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (lecture) => {
      queryClient.setQueryData(['lecture', lecture.id], lecture);
      refreshCourse(queryClient, lecture.subjectId);
    },
  });
}

/**
 * Сохраняет практическую работу.
 *
 * @param send отправка формы с файлами: методы `createLab` и `updateLab` или своя, если нужен ход передачи
 */
export function useSaveLab<Form>(send: (form: Form) => Promise<LabSettings>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (lab) => {
      queryClient.setQueryData(['lab-settings', lab.id], lab);
      void queryClient.invalidateQueries({ queryKey: ['lab', lab.id] });
      void queryClient.invalidateQueries({ queryKey: ['review', lab.id] });
      refreshCourse(queryClient, lab.subjectId);
    },
  });
}

function storeTest(queryClient: QueryClient, test: TestSettings) {
  queryClient.setQueryData(['test-settings', test.id], test);
  void queryClient.invalidateQueries({ queryKey: ['test', test.id] });
  refreshCourse(queryClient, test.subjectId);
}

/** Создаёт тест в предмете. Он скрыт, пока в нём нет вопросов. */
export function useCreateTest(subjectId: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form: TestForm) => lms.createTest(subjectId, form),
    onSuccess: (test) => storeTest(queryClient, test),
  });
}

export function useUpdateTest(id: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form: TestForm) => lms.updateTest(id, form),
    onSuccess: (test) => storeTest(queryClient, test),
  });
}

export type Material = { kind: 'lecture' | 'test' | 'lab'; id: number };

/** Удаляет материал предмета. Если с ним связаны работы студентов, сервер откажет и объяснит причину. */
export function useDeleteMaterial(subjectId: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, id }: Material) => {
      switch (kind) {
        case 'lecture':
          return lms.deleteLecture(id);
        case 'test':
          return lms.deleteTest(id);
        case 'lab':
          return lms.deleteLab(id);
      }
    },
    onSuccess: () => refreshCourse(queryClient, subjectId),
  });
}

type TestOfQuestion = Pick<TestSettings, 'id' | 'subjectId'>;

function refreshTest(queryClient: QueryClient, test: TestOfQuestion) {
  void queryClient.invalidateQueries({ queryKey: ['test-settings', test.id] });
  refreshCourse(queryClient, test.subjectId);
}

/** @param id без него создаётся новый вопрос */
export function useSaveQuestion(test: TestOfQuestion, id?: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form: QuestionForm) =>
      id === undefined ? lms.createQuestion(test.id, form) : lms.updateQuestion(id, form),
    onSuccess: (question) => {
      queryClient.setQueryData(['question', question.id], question);
      refreshTest(queryClient, test);
    },
  });
}

export function useDeleteQuestion(test: TestOfQuestion) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => lms.deleteQuestion(id),
    onSuccess: () => refreshTest(queryClient, test),
  });
}

/** Публикация предмета или новый полный список его групп. */
export type AccessAction = { kind: 'publication'; published: boolean } | { kind: 'groups'; groupIds: number[] };

export function useAccessAction(subjectId: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: AccessAction): Promise<SubjectAccess> =>
      action.kind === 'publication'
        ? lms.publishSubject(subjectId, action.published)
        : lms.setSubjectGroups(subjectId, action.groupIds),
    onSuccess: (access) => {
      refreshCourse(queryClient, subjectId);
      queryClient.setQueryData(['access', subjectId], access);
    },
  });
}

export function useTestResults(testId: number) {
  const lms = useLms();
  return useQuery({ queryKey: ['test-results', testId], queryFn: () => lms.testResults(testId) });
}

export function useGradebook(subjectId: number) {
  const lms = useLms();
  return useQuery({ queryKey: ['gradebook', subjectId], queryFn: () => lms.gradebook(subjectId) });
}

/** Корректировка итогового балла с причиной или утверждение оценки. Утверждённую оценку изменить нельзя. */
export type GradeAction =
  { kind: 'score'; studentId: string; score: number; comment: string } | { kind: 'signature'; studentId: string };

export function useGradeAction(subjectId: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: GradeAction): Promise<Gradebook> =>
      action.kind === 'score'
        ? lms.adjustGrade(subjectId, action.studentId, action.score, action.comment)
        : lms.signGrade(subjectId, action.studentId),
    onSuccess: (gradebook) => queryClient.setQueryData(['gradebook', subjectId], gradebook),
    // Отказ часто значит, что ведомость на экране устарела: например, оценку уже утвердил другой преподаватель.
    onError: () => void queryClient.invalidateQueries({ queryKey: ['gradebook', subjectId] }),
  });
}
