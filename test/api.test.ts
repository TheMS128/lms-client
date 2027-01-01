import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError, createLmsApi, retryFailure } from '../src/index.js';

const BASE = { baseUrl: 'http://lms.test' };

/** Подменяет сервер и запоминает запросы. */
function respond(answer: (request: Request) => Response) {
  const sent: Request[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push(request);
    return answer(request);
  });
  return sent;
}

/** Сервер, который не отвечает, пока запрос не прервут. */
function hang() {
  const aborted = vi.fn();
  vi.stubGlobal(
    'fetch',
    (_: Request, init?: RequestInit) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted();
          reject(new DOMException('Прервано', 'AbortError'));
        });
      }),
  );
  return aborted;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('заголовки входа уходят со всеми запросами, кроме самого входа', async () => {
  const sent = respond(() => Response.json({ token: 'новый' }));
  const lms = createLmsApi({ ...BASE, headers: () => ({ Authorization: 'Bearer t' }) });

  await lms.signIn('user@test.com', 'secret');
  await lms.course(7);
  await lms.signOut();

  expect(sent.map(({ url, method }) => `${method} ${new URL(url).pathname}`)).toEqual([
    'POST /api/auth/token',
    'GET /api/subjects/7',
    'DELETE /api/auth/token',
  ]);
  expect(sent.map(({ headers }) => headers.get('Authorization'))).toEqual([null, 'Bearer t', 'Bearer t']);
});

test('заголовки можно выбирать по запросу', async () => {
  const sent = respond(() => Response.json({}));
  const lms = createLmsApi({
    ...BASE,
    headers: ({ method }): Record<string, string> => (method === 'GET' ? {} : { 'X-CSRF-TOKEN': 'secret' }),
  });

  await lms.subjects();
  await lms.startAttempt(22);

  expect(sent.map(({ headers }) => headers.get('X-CSRF-TOKEN'))).toEqual([null, 'secret']);
});

test('отказ становится ApiError с объяснением сервера', async () => {
  respond(() => Response.json({ detail: 'Попытки исчерпаны.' }, { status: 409 }));

  const error = await createLmsApi(BASE)
    .startAttempt(22)
    .catch((e: unknown) => e);

  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status: 409, detail: 'Попытки исчерпаны.' });
});

test('об ответе 401 сообщается вместе с запросом', async () => {
  respond(() => new Response(null, { status: 401 }));
  const onUnauthorized = vi.fn<(request: Request) => void>();
  const lms = createLmsApi({ ...BASE, headers: () => ({ Authorization: 'Bearer t' }), onUnauthorized });

  await expect(lms.subjects()).rejects.toMatchObject({ status: 401 });

  expect(onUnauthorized).toHaveBeenCalledOnce();
  expect(onUnauthorized.mock.calls[0]![0].headers.get('Authorization')).toBe('Bearer t');
});

test('зависший запрос прерывается по таймауту', async () => {
  hang();
  const failure = expect(createLmsApi({ ...BASE, timeout: 15_000 }).subjects()).rejects.toThrow('Прервано');
  await vi.advanceTimersByTimeAsync(15_000);
  await failure;
});

test('отправка файлов таймаутом не ограничена', async () => {
  const aborted = hang();
  void createLmsApi({ ...BASE, timeout: 15_000 }).submitLab(5, new FormData());
  await vi.advanceTimersByTimeAsync(600_000);
  expect(aborted).not.toHaveBeenCalled();
});

test('файлы уходят формой', async () => {
  const sent = respond(() => Response.json({}));
  const form = new FormData();
  form.append('files', 'содержимое');

  await createLmsApi(BASE).submitLab(5, form);

  expect(sent[0]!.headers.get('Content-Type')).not.toBe('application/json');
});

test('сохранение при уходе со страницы переживает её закрытие', async () => {
  const sent = respond(() => new Response(null, { status: 204 }));
  const lms = createLmsApi(BASE);

  await lms.saveAnswers(91, [], true);
  await lms.saveAnswers(91, []);

  expect(sent.map(({ keepalive }) => keepalive)).toEqual([true, false]);
});

test('сохранение уходит сразу: после закрытия страницы ждать нечего', () => {
  const sent = respond(() => new Response(null, { status: 204 }));
  void createLmsApi({ ...BASE, headers: () => ({ 'X-CSRF-TOKEN': 'secret' }) }).saveAnswers(91, [], true);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.headers.get('X-CSRF-TOKEN')).toBe('secret');
});

test('сохранение ответов ограничено по времени, даже если таймаут не задан', async () => {
  hang();
  const failure = expect(createLmsApi(BASE).saveAnswers(91, [])).rejects.toThrow('Прервано');
  await vi.advanceTimersByTimeAsync(15_000);
  await failure;
});

test('отчёт приходит файлом с именем от сервера', async () => {
  const name = 'Успеваемость_Студентов.xlsx';
  const sent = respond(
    () =>
      new Response(new Uint8Array([80, 75, 0, 255]), {
        headers: {
          'Content-Disposition': `attachment; filename="____.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        },
      }),
  );
  const lms = createLmsApi(BASE);

  const report = await lms.studentReport({ groupId: 5, studentIds: null });
  await lms.teacherReport({ teacherIds: ['ab-1'] });

  expect(report.name).toBe(name);
  expect([...new Uint8Array(report.data)]).toEqual([80, 75, 0, 255]);
  expect(sent.map(({ url }) => new URL(url).pathname)).toEqual(['/api/reports/students', '/api/reports/teachers']);
  expect(await Promise.all(sent.map((request) => request.json()))).toEqual([
    { groupId: 5, studentIds: null },
    { teacherIds: ['ab-1'] },
  ]);
});

test('отказ в отчёте доходит с объяснением', async () => {
  respond(() => Response.json({ detail: 'Выберите хотя бы одного студента.' }, { status: 400 }));

  await expect(createLmsApi(BASE).studentReport({ groupId: null, studentIds: [] })).rejects.toMatchObject({
    status: 400,
    detail: 'Выберите хотя бы одного студента.',
  });
});

test('отчёта ждут минуту, а не обычный таймаут', async () => {
  const aborted = hang();
  const failure = expect(
    createLmsApi({ ...BASE, timeout: 15_000 }).teacherReport({ teacherIds: null }),
  ).rejects.toThrow('Прервано');
  await vi.advanceTimersByTimeAsync(59_000);
  expect(aborted).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  await failure;
});

test('повторяются сбои, но не отказы', () => {
  expect(retryFailure(0, new TypeError('сеть'))).toBe(true);
  expect(retryFailure(0, new ApiError(503))).toBe(true);
  expect(retryFailure(0, new ApiError(403))).toBe(false);
  expect(retryFailure(2, new ApiError(503))).toBe(false);
});
