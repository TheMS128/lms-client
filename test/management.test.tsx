import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import {
  createLmsApi,
  emptyQuestion,
  formFields,
  LmsProvider,
  useAccessAction,
  useDeleteMaterial,
  useGradeAction,
  useGradebook,
  useSaveLab,
  useSaveLecture,
  useSaveQuestion,
  useSubjectAccess,
  useTestSettings,
  type TestForm,
} from '../src/index.js';

const lms = createLmsApi({ baseUrl: 'http://lms.test', timeout: 15_000 });

let queryClient: QueryClient;

const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={queryClient}>
    <LmsProvider value={lms}>{children}</LmsProvider>
  </QueryClientProvider>
);

/** Подменяет сервер и записывает запросы вида «GET /api/subjects». */
function respond(answer: (path: string) => unknown) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async ({ method, url }: Request) => {
    const path = `${method} ${new URL(url).pathname}`;
    sent.push(path);
    const body = answer(path);
    return body === undefined ? new Response(null, { status: 204 }) : Response.json(body);
  });
  return sent;
}

const isStale = (...queryKey: unknown[]) => queryClient.getQueryState(queryKey)?.isInvalidated;

const COURSE_KEYS = [['course', 7], ['access', 7], ['subject-statistics', 7], ['gradebook', 7], ['subjects']];

beforeEach(() => {
  queryClient = new QueryClient();
  COURSE_KEYS.forEach((key) => queryClient.setQueryData(key, {}));
});

test('каждый метод управления обращается к своему адресу', async () => {
  const sent = respond((path) => (path.startsWith('DELETE') ? undefined : {}));
  const form = new FormData();
  const test: TestForm = {
    title: 'Тест',
    sectionId: null,
    deadline: null,
    timeLimitMinutes: null,
    maxAttempts: null,
    mandatory: true,
    published: false,
  };

  await lms.lecture(1);
  await lms.createLecture(7, form);
  await lms.updateLecture(1, form);
  await lms.deleteLecture(1);
  await lms.labSettings(2);
  await lms.createLab(7, form);
  await lms.updateLab(2, form);
  await lms.deleteLab(2);
  await lms.testSettings(3);
  await lms.createTest(7, test);
  await lms.updateTest(3, test);
  await lms.deleteTest(3);
  await lms.question(4);
  await lms.createQuestion(3, emptyQuestion);
  await lms.updateQuestion(4, emptyQuestion);
  await lms.deleteQuestion(4);
  await lms.subjectAccess(7);
  await lms.publishSubject(7, true);
  await lms.setSubjectGroups(7, [5]);
  await lms.testResults(3);
  await lms.gradebook(7);
  await lms.adjustGrade(7, 'ab-1', 75, 'Олимпиада');
  await lms.signGrade(7, 'ab-1');

  expect(sent).toEqual([
    'GET /api/lectures/1',
    'POST /api/subjects/7/lectures',
    'PUT /api/lectures/1',
    'DELETE /api/lectures/1',
    'GET /api/labs/2/settings',
    'POST /api/subjects/7/labs',
    'PUT /api/labs/2/settings',
    'DELETE /api/labs/2',
    'GET /api/tests/3/settings',
    'POST /api/subjects/7/tests',
    'PUT /api/tests/3/settings',
    'DELETE /api/tests/3',
    'GET /api/questions/4',
    'POST /api/tests/3/questions',
    'PUT /api/questions/4',
    'DELETE /api/questions/4',
    'GET /api/subjects/7/access',
    'PUT /api/subjects/7/status',
    'PUT /api/subjects/7/groups',
    'GET /api/tests/3/results',
    'GET /api/subjects/7/gradebook',
    'PUT /api/subjects/7/gradebook/ab-1/score',
    'POST /api/subjects/7/gradebook/ab-1/signature',
  ]);
});

test('поля формы без пустых значений, а списки по одному', () => {
  expect(formFields({ title: 'Индексы', sectionId: null, published: false, removedFileIds: [3, 4] })).toEqual([
    ['title', 'Индексы'],
    ['published', 'false'],
    ['removedFileIds', '3'],
    ['removedFileIds', '4'],
  ]);
});

test.each(['createLecture', 'updateLecture', 'createLab', 'updateLab', 'submitLab'] as const)(
  '%s передаёт форму целиком',
  async (method) => {
    const requests: RequestInit[] = [];
    const RealRequest = Request;
    vi.stubGlobal(
      'Request',
      class extends RealRequest {
        constructor(url: string, init: RequestInit) {
          super(url, init);
          requests.push(init);
        }
      },
    );
    respond(() => ({}));
    const form = new FormData();
    form.append('title', 'Индексы');

    // openapi-fetch запоминает Request, когда создаётся клиент.
    await createLmsApi({ baseUrl: 'http://lms.test' })[method](1, form);

    expect(requests[0]!.body).toBe(form);
  },
);

test('сохранённые лекция и работа попадают в кэш, а данные курса устаревают', async () => {
  const { result } = renderHook(
    () => ({
      lecture: useSaveLecture(async (title: string) => ({
        id: 1,
        subjectId: 7,
        sectionId: 2,
        title,
        published: true,
        files: [],
      })),
      lab: useSaveLab(async (title: string) => ({
        id: 2,
        subjectId: 7,
        sectionId: 2,
        title,
        description: null,
        deadline: null,
        maxScore: 40,
        mandatory: true,
        allowChangesAfterGrading: false,
        published: true,
        files: [],
      })),
    }),
    { wrapper },
  );

  await act(() => result.current.lecture.mutateAsync('Индексы'));
  expect(queryClient.getQueryData(['lecture', 1])).toMatchObject({ title: 'Индексы' });
  expect(COURSE_KEYS.map((key) => isStale(...key))).toEqual(COURSE_KEYS.map(() => true));

  queryClient.setQueryData(['lab', 2], {});
  queryClient.setQueryData(['review', 2], {});
  await act(() => result.current.lab.mutateAsync('Нормализация'));
  expect(queryClient.getQueryData(['lab-settings', 2])).toMatchObject({ title: 'Нормализация' });
  expect([isStale('lab', 2), isStale('review', 2)]).toEqual([true, true]);
});

test('новый вопрос появляется в тесте', async () => {
  let questions: unknown[] = [];
  const sent = respond((path) => (path.startsWith('POST') ? { id: 4, testId: 3 } : { id: 3, subjectId: 7, questions }));
  const { result } = renderHook(
    () => ({ settings: useTestSettings(3), save: useSaveQuestion({ id: 3, subjectId: 7 }) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.settings.data?.questions).toEqual([]));

  questions = [{ id: 4 }];
  await act(() => result.current.save.mutateAsync(emptyQuestion));

  await waitFor(() => expect(result.current.settings.data?.questions).toEqual([{ id: 4 }]));
  expect(sent).toContain('POST /api/tests/3/questions');
  expect(isStale('access', 7)).toBe(true);
});

test('отказ в удалении доходит с объяснением и ничего не обновляет', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ detail: 'Тест можно скрыть.' }, { status: 409 }));
  const { result } = renderHook(() => useDeleteMaterial(7), { wrapper });

  await act(() =>
    expect(result.current.mutateAsync({ kind: 'test', id: 3 })).rejects.toMatchObject({ detail: 'Тест можно скрыть.' }),
  );

  expect(isStale('course', 7)).toBe(false);
});

test('публикация и группы сразу видны на экране доступа', async () => {
  queryClient.removeQueries({ queryKey: ['access', 7] });
  let access = { published: false, groups: [] as unknown[] };
  const sent = respond((path) => {
    if (path === 'PUT /api/subjects/7/status') {
      access = { ...access, published: true };
    }
    if (path === 'PUT /api/subjects/7/groups') {
      access = { ...access, groups: [{ id: 5 }] };
    }
    return access;
  });
  const { result } = renderHook(() => ({ access: useSubjectAccess(7), action: useAccessAction(7) }), { wrapper });
  await waitFor(() => expect(result.current.access.data?.published).toBe(false));

  await act(() => result.current.action.mutateAsync({ kind: 'publication', published: true }));
  await waitFor(() => expect(result.current.access.data?.published).toBe(true));
  await act(() => result.current.action.mutateAsync({ kind: 'groups', groupIds: [5] }));
  await waitFor(() => expect(result.current.access.data?.groups).toEqual([{ id: 5 }]));
  expect(sent.filter((path) => path.startsWith('PUT'))).toEqual([
    'PUT /api/subjects/7/status',
    'PUT /api/subjects/7/groups',
  ]);
});

test('корректировка и утверждение сразу видны в ведомости', async () => {
  queryClient.removeQueries({ queryKey: ['gradebook', 7] });
  let student = { studentId: 'ab-1', manualScore: null as number | null, signed: false };
  const bodies: unknown[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    if (request.method === 'PUT') {
      bodies.push(await request.json());
      student = { ...student, manualScore: 75.5 };
    }
    if (request.method === 'POST') {
      student = { ...student, signed: true };
    }
    return Response.json({ students: [student] });
  });
  const { result } = renderHook(() => ({ gradebook: useGradebook(7), action: useGradeAction(7) }), { wrapper });
  await waitFor(() => expect(result.current.gradebook.data?.students[0]?.manualScore).toBeNull());

  await act(() =>
    result.current.action.mutateAsync({ kind: 'score', studentId: 'ab-1', score: 75.5, comment: 'Олимпиада' }),
  );
  await waitFor(() =>
    expect(result.current.gradebook.data?.students[0]).toMatchObject({ manualScore: 75.5, signed: false }),
  );
  expect(bodies).toEqual([{ score: 75.5, comment: 'Олимпиада' }]);

  await act(() => result.current.action.mutateAsync({ kind: 'signature', studentId: 'ab-1' }));
  await waitFor(() => expect(result.current.gradebook.data?.students[0]?.signed).toBe(true));
});

test('отказ в утверждении обновляет устаревшую ведомость', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ detail: 'Оценка уже утверждена.' }, { status: 409 }));
  const { result } = renderHook(() => useGradeAction(7), { wrapper });

  await act(() =>
    expect(result.current.mutateAsync({ kind: 'signature', studentId: 'ab-1' })).rejects.toMatchObject({
      detail: 'Оценка уже утверждена.',
    }),
  );

  expect(isStale('gradebook', 7)).toBe(true);
});
