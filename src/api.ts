import createClient from 'openapi-fetch'
import { createServerClock } from './clock.js'
import { ApiError, detailOf } from './errors.js'
import type { paths } from './schema.js'
import type { Answer, Grade, Requirement } from './types.js'

export interface LmsOptions {
  /** Адрес сервера без косой черты в конце. */
  baseUrl: string
  /** Заголовки входа: токен приложения или CSRF-токен браузера. Вызывается перед каждым запросом, кроме самого входа. */
  headers?: (request: Request) => Record<string, string>
  /** Сервер ответил кодом 401. По заголовкам запроса видно, с каким токеном он ушёл. */
  onUnauthorized?: (request: Request) => void
  /** Сколько миллисекунд ждать ответа. Без значения запросы не ограничены, отправка файлов не ограничена никогда. */
  timeout?: number
}

export type LmsApi = ReturnType<typeof createLmsApi>

const SAVE_TIMEOUT = 15_000

type Call<T> = Promise<{ data?: T; error?: unknown; response: Response }>

/** Ждёт успешного ответа. Остальные коды — ошибка, её обработает тот, кто отправил запрос. */
async function done<T>(call: Call<T>) {
  const { data, error, response } = await call
  if (!response.ok) {
    throw new ApiError(response.status, detailOf(error))
  }
  return { data, status: response.status }
}

/** Возвращает данные ответа. */
async function data<T>(call: Call<T>): Promise<T> {
  const { data, status } = await done(call)
  if (data === undefined) {
    throw new ApiError(status)
  }
  return data
}

/** AbortSignal.timeout() есть не во всех версиях React Native. */
function abortAfter(timeout: number) {
  const abort = new AbortController()
  // Таймер не снимается: тело ответа читается уже после fetch и тоже может зависнуть.
  setTimeout(() => abort.abort(), timeout)
  return abort.signal
}

/** Запросы к серверу. Адрес, вход и таймауты у веб-версии и приложения свои, поэтому задаются здесь. */
export function createLmsApi({ baseUrl, headers, onUnauthorized, timeout }: LmsOptions) {
  const clock = createServerClock()

  const send = async (request: Request, limit: number | undefined) => {
    const sentAt = Date.now()
    const response = await (limit === undefined ? fetch(request) : fetch(request, { signal: abortAfter(limit) }))
    clock.sync(response.headers.get('Date'), sentAt)
    return response
  }

  // Не middleware из openapi-fetch: с ним запрос уходит не сразу, и при закрытии страницы он бы потерялся.
  const sendSigned = (limit?: number) => async (request: Request) => {
    Object.entries(headers?.(request) ?? {}).forEach(([name, value]) => request.headers.set(name, value))
    const response = await send(request, limit)
    if (response.status === 401) {
      onUnauthorized?.(request)
    }
    return response
  }

  const client = createClient<paths>({ baseUrl, fetch: sendSigned(timeout) })

  const byId = (id: number) => ({ params: { path: { id } } })

  return {
    /** Время сервера в миллисекундах: часы устройства могут идти неверно. */
    now: clock.now,

    signIn: (email: string, password: string) =>
      data(client.POST('/api/auth/token', { body: { email, password }, fetch: (request) => send(request, timeout) })),
    signOut: () => done(client.DELETE('/api/auth/token')),
    session: () => data(client.GET('/api/session')),

    subjects: () => data(client.GET('/api/subjects')),
    /** Ближайшие невыполненные задания студента. Остальным ролям сервер откажет. */
    deadlines: () => data(client.GET('/api/deadlines')),
    course: (id: number) => data(client.GET('/api/subjects/{id}', byId(id))),
    /** Показатели самого студента. Остальным ролям сервер откажет. */
    studentStatistics: (subjectId: number) => data(client.GET('/api/subjects/{id}/statistics', byId(subjectId))),
    /** Показатели всего предмета для его преподавателя и администратора. */
    subjectStatistics: (subjectId: number) =>
      data(client.GET('/api/subjects/{id}/course-statistics', byId(subjectId))),

    lab: (id: number) => data(client.GET('/api/labs/{id}', byId(id))),
    /** @param form файлы в поле files: в браузере и в React Native они добавляются по-разному */
    submitLab: (id: number, form: FormData) =>
      data(
        client.POST('/api/labs/{id}/submissions', {
          ...byId(id),
          // Типы описывают файлы строками, поэтому тело собирается отдельно.
          body: { files: [] },
          bodySerializer: () => form,
          fetch: sendSigned(),
        }),
      ),

    labReview: (id: number) => data(client.GET('/api/labs/{id}/review', byId(id))),
    saveRequirements: (labId: number, requirements: Requirement[]) =>
      data(client.PUT('/api/labs/{id}/requirements', { ...byId(labId), body: { requirements } })),
    gradeVersion: (versionId: number, grade: Grade) =>
      data(client.PUT('/api/lab-versions/{id}/grade', { ...byId(versionId), body: grade })),
    rejectDraft: (versionId: number) => data(client.POST('/api/lab-versions/{id}/draft/rejection', byId(versionId))),
    prepareDraft: (versionId: number) => data(client.POST('/api/lab-versions/{id}/draft', byId(versionId))),

    test: (id: number) => data(client.GET('/api/tests/{id}', byId(id))),
    startAttempt: (testId: number) => done(client.POST('/api/tests/{id}/attempt', byId(testId))),
    attempt: (testId: number) => data(client.GET('/api/tests/{id}/attempt', byId(testId))),
    /** @param leaving страницу закрывают: запрос должен её пережить */
    saveAnswers: (attemptId: number, answers: Answer[], leaving = false) =>
      done(
        client.PATCH('/api/attempts/{id}/answers', {
          ...byId(attemptId),
          body: { answers },
          keepalive: leaving,
          fetch: sendSigned(timeout ?? SAVE_TIMEOUT),
        }),
      ),
    /** Завершает попытку. Повторять безопасно: завершённая попытка вернёт тот же результат. */
    submitAttempt: (attemptId: number, answers: Answer[]) =>
      data(client.POST('/api/attempts/{id}/result', { ...byId(attemptId), body: { answers } })),
    result: (attemptId: number) => data(client.GET('/api/attempts/{id}/result', byId(attemptId))),
  }
}
