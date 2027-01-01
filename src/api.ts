import createClient from 'openapi-fetch';
import { createServerClock } from './clock.js';
import { ApiError, detailOf } from './errors.js';
import type { paths } from './schema.js';
import type {
  AccountForm,
  AccountRole,
  Answer,
  Grade,
  GroupForm,
  QuestionForm,
  Requirement,
  StudentReportForm,
  SubjectForm,
  TeacherReportForm,
  TestForm,
} from './types.js';

export interface LmsOptions {
  /** Адрес сервера без косой черты в конце. */
  baseUrl: string;
  /**
   * Заголовки входа: токен приложения или CSRF-токен браузера.
   * Вызывается перед каждым запросом, кроме самого входа.
   */
  headers?: (request: Request) => Record<string, string>;
  /** Сервер ответил кодом 401. По заголовкам запроса видно, с каким токеном он ушёл. */
  onUnauthorized?: (request: Request) => void;
  /** Сколько миллисекунд ждать ответа. Без значения запросы не ограничены, отправка файлов не ограничена никогда. */
  timeout?: number;
}

export type LmsApi = ReturnType<typeof createLmsApi>;

const SAVE_TIMEOUT = 15_000;
/** Отчёт по всем студентам сервер готовит дольше обычного ответа. */
const REPORT_TIMEOUT = 60_000;

type Call<T> = Promise<{ data?: T; error?: unknown; response: Response }>;

/** Ждёт успешного ответа. Остальные коды — ошибка, её обработает тот, кто отправил запрос. */
async function done<T>(call: Call<T>) {
  const { data, error, response } = await call;
  if (!response.ok) {
    throw new ApiError(response.status, detailOf(error));
  }
  return { data, status: response.status, headers: response.headers };
}

/** Возвращает данные ответа. */
async function data<T>(call: Call<T>): Promise<T> {
  const { data, status } = await done(call);
  if (data === undefined) {
    throw new ApiError(status);
  }
  return data;
}

/** Возвращает файл из ответа и его имя. */
async function file(call: Call<ArrayBuffer>) {
  const { data, status, headers } = await done(call);
  if (data === undefined) {
    throw new ApiError(status);
  }
  const name = /filename\*=UTF-8''([^;]+)/i.exec(headers.get('Content-Disposition') ?? '')?.[1];
  return { name: name ? decodeURIComponent(name) : 'report.xlsx', data };
}

/** AbortSignal.timeout() есть не во всех версиях React Native. */
function abortAfter(timeout: number) {
  const abort = new AbortController();
  // Таймер не снимается: тело ответа читается уже после fetch и тоже может зависнуть.
  setTimeout(() => abort.abort(), timeout);
  return abort.signal;
}

/** Запросы к серверу. Адрес, вход и таймауты у веб-версии и приложения свои, поэтому задаются здесь. */
export function createLmsApi({ baseUrl, headers, onUnauthorized, timeout }: LmsOptions) {
  const clock = createServerClock();

  const send = async (request: Request, limit: number | undefined) => {
    const sentAt = Date.now();
    const response = await (limit === undefined ? fetch(request) : fetch(request, { signal: abortAfter(limit) }));
    clock.sync(response.headers.get('Date'), sentAt);
    return response;
  };

  // Не middleware из openapi-fetch: с ним запрос уходит не сразу, и при закрытии страницы он бы потерялся.
  const sendSigned = (limit?: number) => async (request: Request) => {
    Object.entries(headers?.(request) ?? {}).forEach(([name, value]) => request.headers.set(name, value));
    const response = await send(request, limit);
    if (response.status === 401) {
      onUnauthorized?.(request);
    }
    return response;
  };

  const client = createClient<paths>({ baseUrl, fetch: sendSigned(timeout) });

  const byId = <Id extends number | string>(id: Id) => ({ params: { path: { id } } });

  /**
   * Типы описывают файлы строками, поэтому тело собирается отдельно.
   * Без body openapi-fetch не вызвал бы bodySerializer.
   */
  const withFiles = (form: FormData) => ({ body: {} as never, bodySerializer: () => form, fetch: sendSigned() });

  const asReport = { parseAs: 'arrayBuffer', fetch: sendSigned(REPORT_TIMEOUT) } as const;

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
    subjectStatistics: (subjectId: number) => data(client.GET('/api/subjects/{id}/course-statistics', byId(subjectId))),

    lab: (id: number) => data(client.GET('/api/labs/{id}', byId(id))),
    /** @param form файлы в поле files: в браузере и в React Native они добавляются по-разному */
    submitLab: (id: number, form: FormData) =>
      data(client.POST('/api/labs/{id}/submissions', { ...byId(id), ...withFiles(form) })),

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

    // Управление предметом: для его преподавателя и администратора, остальным сервер откажет.

    lecture: (id: number) => data(client.GET('/api/lectures/{id}', byId(id))),
    /** @param form поля из formFields() и файлы в поле files, нужен хотя бы один */
    createLecture: (subjectId: number, form: FormData) =>
      data(client.POST('/api/subjects/{id}/lectures', { ...byId(subjectId), ...withFiles(form) })),
    /** @param form поля из formFields() и новые файлы в поле files */
    updateLecture: (id: number, form: FormData) =>
      data(client.PUT('/api/lectures/{id}', { ...byId(id), ...withFiles(form) })),
    deleteLecture: (id: number) => done(client.DELETE('/api/lectures/{id}', byId(id))),

    labSettings: (id: number) => data(client.GET('/api/labs/{id}/settings', byId(id))),
    /** @param form поля из formFields() и методические материалы в поле files */
    createLab: (subjectId: number, form: FormData) =>
      data(client.POST('/api/subjects/{id}/labs', { ...byId(subjectId), ...withFiles(form) })),
    /** @param form поля из formFields() и новые методические материалы в поле files */
    updateLab: (id: number, form: FormData) =>
      data(client.PUT('/api/labs/{id}/settings', { ...byId(id), ...withFiles(form) })),
    deleteLab: (id: number) => done(client.DELETE('/api/labs/{id}', byId(id))),

    testSettings: (id: number) => data(client.GET('/api/tests/{id}/settings', byId(id))),
    createTest: (subjectId: number, form: TestForm) =>
      data(client.POST('/api/subjects/{id}/tests', { ...byId(subjectId), body: form })),
    updateTest: (id: number, form: TestForm) =>
      data(client.PUT('/api/tests/{id}/settings', { ...byId(id), body: form })),
    deleteTest: (id: number) => done(client.DELETE('/api/tests/{id}', byId(id))),
    /** Лучший балл, число попыток и время последней у каждого студента, завершавшего тест. */
    testResults: (id: number) => data(client.GET('/api/tests/{id}/results', byId(id))),

    question: (id: number) => data(client.GET('/api/questions/{id}', byId(id))),
    createQuestion: (testId: number, form: QuestionForm) =>
      data(client.POST('/api/tests/{id}/questions', { ...byId(testId), body: form })),
    updateQuestion: (id: number, form: QuestionForm) =>
      data(client.PUT('/api/questions/{id}', { ...byId(id), body: form })),
    deleteQuestion: (id: number) => done(client.DELETE('/api/questions/{id}', byId(id))),

    /** Публикация предмета, причины отказа в ней и группы. */
    subjectAccess: (subjectId: number) => data(client.GET('/api/subjects/{id}/access', byId(subjectId))),
    publishSubject: (subjectId: number, published: boolean) =>
      data(client.PUT('/api/subjects/{id}/status', { ...byId(subjectId), body: { published } })),
    /** @param groupIds полный список: группы, которых в нём нет, потеряют доступ */
    setSubjectGroups: (subjectId: number, groupIds: number[]) =>
      data(client.PUT('/api/subjects/{id}/groups', { ...byId(subjectId), body: { groupIds } })),

    gradebook: (subjectId: number) => data(client.GET('/api/subjects/{id}/gradebook', byId(subjectId))),
    /** @param comment причина корректировки, без неё сервер откажет */
    adjustGrade: (subjectId: number, studentId: string, score: number, comment: string) =>
      data(
        client.PUT('/api/subjects/{id}/gradebook/{studentId}/score', {
          params: { path: { id: subjectId, studentId } },
          body: { score, comment },
        }),
      ),
    /** Утверждает оценку. Изменить её после этого нельзя. */
    signGrade: (subjectId: number, studentId: string) =>
      data(
        client.POST('/api/subjects/{id}/gradebook/{studentId}/signature', {
          params: { path: { id: subjectId, studentId } },
        }),
      ),

    // Отчёты в формате XLSX: для деканата и администратора, остальным сервер откажет.

    reportOptions: () => data(client.GET('/api/reports/options')),
    /** Успеваемость студентов. */
    studentReport: (form: StudentReportForm) => file(client.POST('/api/reports/students', { body: form, ...asReport })),
    /** Активность преподавателей. */
    teacherReport: (form: TeacherReportForm) => file(client.POST('/api/reports/teachers', { body: form, ...asReport })),

    // Учётные записи, группы и реестр предметов: только для администратора, остальным сервер откажет.

    /** @param search часть ФИО или адреса почты */
    accounts: (role: AccountRole, search?: string) =>
      data(client.GET('/api/admin/users', { params: { query: { role, search } } })),
    account: (id: string) => data(client.GET('/api/admin/users/{id}', byId(id))),
    createAccount: (form: AccountForm) => data(client.POST('/api/admin/users', { body: form })),
    /** Новый пароль или адрес почты завершает сеансы пользователя. Роль изменить нельзя. */
    updateAccount: (id: string, form: AccountForm) =>
      data(client.PUT('/api/admin/users/{id}', { ...byId(id), body: form })),
    /** Закрывает пользователю вход и завершает его сеансы или открывает вход снова. */
    blockAccount: (id: string, blocked: boolean) =>
      data(client.PUT('/api/admin/users/{id}/blocked', { ...byId(id), body: { blocked } })),
    deleteAccount: (id: string) => done(client.DELETE('/api/admin/users/{id}', byId(id))),

    /** @param search часть названия */
    groups: (search?: string) => data(client.GET('/api/admin/groups', { params: { query: { search } } })),
    group: (id: number) => data(client.GET('/api/admin/groups/{id}', byId(id))),
    createGroup: (form: GroupForm) => data(client.POST('/api/admin/groups', { body: form })),
    updateGroup: (id: number, form: GroupForm) =>
      data(client.PUT('/api/admin/groups/{id}', { ...byId(id), body: form })),
    deleteGroup: (id: number) => done(client.DELETE('/api/admin/groups/{id}', byId(id))),

    /** @param search часть названия или описания */
    subjectRecords: (search?: string) => data(client.GET('/api/admin/subjects', { params: { query: { search } } })),
    subjectRecord: (id: number) => data(client.GET('/api/admin/subjects/{id}', byId(id))),
    /** Новый предмет скрыт, публикует его publishSubject(). */
    createSubject: (form: SubjectForm) => data(client.POST('/api/admin/subjects', { body: form })),
    updateSubject: (id: number, form: SubjectForm) =>
      data(client.PUT('/api/admin/subjects/{id}', { ...byId(id), body: form })),
    /** Удаляет предмет вместе с материалами и решениями. */
    deleteSubject: (id: number) => done(client.DELETE('/api/admin/subjects/{id}', byId(id))),
  };
}
