import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  ApiError,
  createAutosave,
  createLmsApi,
  formatTimeLeft,
  initialAnswer,
  isAnswered,
  LmsProvider,
  useCountdown,
  useDeadlines,
  useReviewAction,
  useStudentStatistics,
  useSubmitAttempt,
  useSubmitLab,
  useSubjects,
  useSubjectStatistics,
  type Answer,
  type Attempt,
  type Question,
} from '../src/index.js';

const empty = (answerId: number): Answer => ({ answerId, selectedOptionIds: [], text: null, pairs: {}, gaps: [] });

const question = (type: Question['type'], changes: Partial<Question> = {}): Question => ({
  answerId: 1,
  type,
  text: 'Вопрос',
  points: 5,
  options: [],
  items: [],
  fragments: [],
  saved: empty(1),
  ...changes,
});

afterEach(() => {
  vi.useRealTimers();
});

test('начальный ответ учитывает порядок вариантов и число пропусков', () => {
  const options = ['x', 'y'].map((id) => ({ id, text: id }));
  expect(initialAnswer(question('ORDERING', { options })).selectedOptionIds).toEqual(['x', 'y']);
  const gaps = question('GAP_FILL', { fragments: ['а', 'б', 'в'], saved: { ...empty(1), gaps: ['80'] } });
  expect(initialAnswer(gaps).gaps).toEqual(['80', '']);
});

test.each<[Question, Partial<Answer>, Partial<Answer>]>([
  [question('SINGLE'), {}, { selectedOptionIds: ['a'] }],
  [question('MATCHING', { items: [{ id: 'http', text: 'HTTP' }] }), {}, { pairs: { http: '80' } }],
  [question('GAP_FILL'), { gaps: ['80', ' '] }, { gaps: ['80', '22'] }],
  [question('OPEN'), { text: ' ' }, { text: 'ответ' }],
])('заполненность ответа: $0.type', (item, partial, full) => {
  expect(isAnswered(item, { ...empty(1), ...partial })).toBe(false);
  expect(isAnswered(item, { ...empty(1), ...full })).toBe(true);
});

test('автосохранение повторяет сбой и останавливается после отказа', async () => {
  vi.useFakeTimers();
  const send = vi.fn<(answers: Answer[], leaving: boolean) => Promise<unknown>>().mockResolvedValue(undefined);
  const report = vi.fn();
  const autosave = createAutosave(send, report);
  const text = (value: string) => ({ ...empty(1), text: value });

  send.mockRejectedValueOnce(new TypeError('сеть'));
  autosave.change(text('первый'));
  await vi.advanceTimersByTimeAsync(1500);
  expect(report).toHaveBeenLastCalledWith({ text: expect.stringContaining('Нет связи'), problem: true });
  autosave.change(text('второй'));
  await vi.advanceTimersByTimeAsync(5000);
  expect(send).toHaveBeenLastCalledWith([text('второй')], false);

  send.mockRejectedValueOnce(new ApiError(409));
  autosave.change(text('третий'));
  await vi.advanceTimersByTimeAsync(1500);
  autosave.change(text('четвёртый'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(send).toHaveBeenCalledTimes(3);
});

test('отсчёт заканчивается один раз, даже если приложение спало', async () => {
  vi.useFakeTimers();
  const onEnd = vi.fn();
  const lms = createLmsApi({ baseUrl: 'http://lms.test' });
  const wrapper = ({ children }: PropsWithChildren) => <LmsProvider value={lms}>{children}</LmsProvider>;
  const { result } = renderHook(() => useCountdown(90, onEnd), { wrapper });

  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(result.current).toBe(60);
  // Пока приложение свёрнуто, таймеры стоят, а часы идут.
  vi.setSystemTime(Date.now() + 120_000);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(result.current).toBe(0);
  expect(onEnd).toHaveBeenCalledOnce();
});

test('перевод часов назад не добавляет времени: следующий ответ сервера исправляет отсчёт', async () => {
  vi.useFakeTimers();
  let serverTime = Date.now();
  vi.stubGlobal('fetch', async () => Response.json({}, { headers: { Date: new Date(serverTime).toUTCString() } }));
  const lms = createLmsApi({ baseUrl: 'http://lms.test' });
  await lms.session();
  const wrapper = ({ children }: PropsWithChildren) => <LmsProvider value={lms}>{children}</LmsProvider>;
  const { result } = renderHook(() => useCountdown(600, vi.fn()), { wrapper });

  vi.setSystemTime(Date.now() - 3_600_000);
  serverTime += 60_000;
  await lms.session();
  await act(() => vi.advanceTimersByTimeAsync(1000));

  // Сервер сообщает время с точностью до секунды.
  expect(result.current).toBeGreaterThanOrEqual(537);
  expect(result.current).toBeLessThanOrEqual(541);
});

test('остаток времени показывает часы, только если они есть', () => {
  expect(formatTimeLeft(309)).toBe('05:09');
  expect(formatTimeLeft(3909)).toBe('01:05:09');
});

test('после завершения попытки результат готов, а страницы теста и курса устарели', async () => {
  const result = {
    id: 91,
    testId: 22,
    testTitle: 'Протоколы',
    subjectId: 7,
    finishedAt: '2026-09-10T12:30:00',
    score: 13,
  };
  vi.stubGlobal('fetch', async () => Response.json(result));
  const queryClient = new QueryClient();
  queryClient.setQueryData(['test', 22], {});
  queryClient.setQueryData(['course', 7], {});
  const lms = createLmsApi({ baseUrl: 'http://lms.test' });
  const attempt: Attempt = { id: 91, testId: 22, title: 'Протоколы', secondsLeft: null, questions: [] };
  const { result: hook } = renderHook(() => useSubmitAttempt(attempt), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>
        <LmsProvider value={lms}>{children}</LmsProvider>
      </QueryClientProvider>
    ),
  });

  act(() => hook.current.mutate([]));

  await waitFor(() => expect(queryClient.getQueryData(['result', 91])).toEqual(result));
  await waitFor(() => expect(queryClient.getQueryState(['test', 22])?.isInvalidated).toBe(true));
  expect(queryClient.getQueryState(['course', 7])?.isInvalidated).toBe(true);
});

test('статистика читается по предмету и обновляется после сдачи работы', async () => {
  const paths: string[] = [];
  vi.stubGlobal('fetch', async ({ method, url }: Request) => {
    paths.push(`${method} ${new URL(url).pathname}`);
    return Response.json({ subjectId: 7 });
  });
  const queryClient = new QueryClient();
  const lms = createLmsApi({ baseUrl: 'http://lms.test' });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>
      <LmsProvider value={lms}>{children}</LmsProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => ({ statistics: useStudentStatistics(7), submit: useSubmitLab(3) }), { wrapper });
  await waitFor(() => expect(result.current.statistics.data).toEqual({ subjectId: 7 }));

  await act(() => result.current.submit.mutateAsync(new FormData()));

  const statistics = 'GET /api/subjects/7/statistics';
  await waitFor(() => expect(paths).toEqual([statistics, 'POST /api/labs/3/submissions', statistics]));
});

test('после сдачи работы сроки запрашиваются заново, а список предметов устаревает', async () => {
  let deadlines = [{ id: 3 }];
  vi.stubGlobal('fetch', async ({ url }: Request) => {
    const { pathname } = new URL(url);
    return Response.json(pathname === '/api/deadlines' ? deadlines : { subjectId: 7 });
  });
  const queryClient = new QueryClient();
  queryClient.setQueryData(['subjects'], []);
  const lms = createLmsApi({ baseUrl: 'http://lms.test' });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>
      <LmsProvider value={lms}>{children}</LmsProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => ({ deadlines: useDeadlines(), submit: useSubmitLab(3) }), { wrapper });
  await waitFor(() => expect(result.current.deadlines.data).toEqual([{ id: 3 }]));

  deadlines = [];
  await act(() => result.current.submit.mutateAsync(new FormData()));

  await waitFor(() => expect(result.current.deadlines.data).toEqual([]));
  expect(queryClient.getQueryState(['subjects'])?.isInvalidated).toBe(true);
});

test('статистика предмета обновляется после оценки решения', async () => {
  let uncheckedLabs = 1;
  vi.stubGlobal('fetch', async ({ url }: Request) => {
    const statistics = new URL(url).pathname === '/api/subjects/7/course-statistics';
    return Response.json(statistics ? { uncheckedLabs } : { subjectId: 7, submissions: [] });
  });
  const queryClient = new QueryClient();
  const lms = createLmsApi({ baseUrl: 'http://lms.test' });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>
      <LmsProvider value={lms}>{children}</LmsProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => ({ statistics: useSubjectStatistics(7), review: useReviewAction(3) }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.statistics.data).toEqual({ uncheckedLabs: 1 }));

  uncheckedLabs = 0;
  const grade = { score: 9, comment: null, fromDraft: false };
  await act(() => result.current.review.mutateAsync({ kind: 'grade', versionId: 5, grade }));

  await waitFor(() => expect(result.current.statistics.data).toEqual({ uncheckedLabs: 0 }));
});

test('без LmsProvider хук объясняет ошибку', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => renderHook(() => useSubjects())).toThrow('LmsProvider');
});
