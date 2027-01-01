import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createLmsApi,
  LmsProvider,
  useAccount,
  useAccounts,
  useBlockAccount,
  useDeleteRecord,
  useSaveAccount,
  useSaveGroup,
  useSaveSubject,
  type AccountForm,
  type AccountRole,
  type GroupForm,
  type SubjectForm,
} from '../src/index.js';

const lms = createLmsApi({ baseUrl: 'http://lms.test', timeout: 15_000 });

const ACCOUNT: AccountForm = {
  role: 'ROLE_STUDENT',
  fullName: 'Иванова Анна',
  email: 'a@test.com',
  password: null,
  description: null,
  groupId: 5,
  subjectIds: null,
};
const GROUP: GroupForm = { name: 'ПРИ-123', studentIds: ['ab-1'] };
const SUBJECT: SubjectForm = {
  title: 'Сети',
  description: null,
  subjectType: 'STANDARD',
  assessmentType: 'EXAM',
  teacherIds: ['t-1'],
  groupIds: [5],
};

let queryClient: QueryClient;

const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={queryClient}>
    <LmsProvider value={lms}>{children}</LmsProvider>
  </QueryClientProvider>
);

/** Подменяет сервер и записывает запросы с параметрами и телом. */
function respond(answer: (path: string) => unknown) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname, search } = new URL(request.url);
    const path = `${request.method} ${pathname}${decodeURIComponent(search)}`;
    sent.push([path, await request.text()].filter(Boolean).join(' '));
    const body = await answer(path);
    return body === undefined
      ? new Response(null, { status: 204 })
      : body instanceof Response
        ? body
        : Response.json(body);
  });
  return sent;
}

const isStale = (...queryKey: unknown[]) => queryClient.getQueryState(queryKey)?.isInvalidated;

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(cleanup);

test('каждый метод администратора обращается к своему адресу', async () => {
  const sent = respond((path) => (path.startsWith('DELETE') ? undefined : {}));

  await lms.accounts('ROLE_TEACHER');
  await lms.accounts('ROLE_STUDENT', 'анна');
  await lms.account('ab-1');
  await lms.createAccount(ACCOUNT);
  await lms.updateAccount('ab-1', ACCOUNT);
  await lms.blockAccount('ab-1', true);
  await lms.deleteAccount('ab-1');
  await lms.groups();
  await lms.groups('при');
  await lms.group(5);
  await lms.createGroup(GROUP);
  await lms.updateGroup(5, GROUP);
  await lms.deleteGroup(5);
  await lms.subjectRecords('сети');
  await lms.subjectRecord(7);
  await lms.createSubject(SUBJECT);
  await lms.updateSubject(7, SUBJECT);
  await lms.deleteSubject(7);

  expect(sent).toEqual([
    'GET /api/admin/users?role=ROLE_TEACHER',
    'GET /api/admin/users?role=ROLE_STUDENT&search=анна',
    'GET /api/admin/users/ab-1',
    `POST /api/admin/users ${JSON.stringify(ACCOUNT)}`,
    `PUT /api/admin/users/ab-1 ${JSON.stringify(ACCOUNT)}`,
    'PUT /api/admin/users/ab-1/blocked {"blocked":true}',
    'DELETE /api/admin/users/ab-1',
    'GET /api/admin/groups',
    'GET /api/admin/groups?search=при',
    'GET /api/admin/groups/5',
    `POST /api/admin/groups ${JSON.stringify(GROUP)}`,
    `PUT /api/admin/groups/5 ${JSON.stringify(GROUP)}`,
    'DELETE /api/admin/groups/5',
    'GET /api/admin/subjects?search=сети',
    'GET /api/admin/subjects/7',
    `POST /api/admin/subjects ${JSON.stringify(SUBJECT)}`,
    `PUT /api/admin/subjects/7 ${JSON.stringify(SUBJECT)}`,
    'DELETE /api/admin/subjects/7',
  ]);
});

test('при поиске остаются прежние результаты, а при смене роли — нет', async () => {
  // Ответ приходит только на первый запрос: остальные экран видит в ожидании.
  const sent = respond((path) => (path.endsWith('role=ROLE_STUDENT') ? [{ id: 'ab-1' }] : new Promise(() => {})));
  const { result, rerender } = renderHook(({ role, search }) => useAccounts(role, search), {
    wrapper,
    initialProps: { role: 'ROLE_STUDENT' as AccountRole, search: '  ' },
  });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(sent).toEqual(['GET /api/admin/users?role=ROLE_STUDENT']);

  rerender({ role: 'ROLE_STUDENT', search: ' анна ' });
  expect(result.current.data).toEqual([{ id: 'ab-1' }]);
  expect(result.current.isPlaceholderData).toBe(true);

  rerender({ role: 'ROLE_TEACHER', search: '' });
  expect(result.current.data).toBeUndefined();
});

test('сохранённые записи попадают в кэш, а связанные данные устаревают', async () => {
  respond((path) => ({ id: path.includes('users') ? 'ab-1' : 5, blocked: path.endsWith('blocked') }));
  const related = [
    ['admin', 'groups', undefined],
    ['subjects'],
    ['course', 7],
    ['access', 7],
    ['gradebook', 7],
    ['report-options'],
  ];
  const { result } = renderHook(
    () => ({
      account: useSaveAccount(),
      block: useBlockAccount('ab-1'),
      group: useSaveGroup(5),
      subject: useSaveSubject(),
    }),
    { wrapper },
  );
  const saves: (() => Promise<unknown>)[] = [
    () => result.current.account.mutateAsync(ACCOUNT),
    () => result.current.block.mutateAsync(true),
    () => result.current.group.mutateAsync(GROUP),
    () => result.current.subject.mutateAsync(SUBJECT),
  ];

  for (const save of saves) {
    related.forEach((key) => queryClient.setQueryData(key, {}));
    await act(save);
    expect(related.map((key) => isStale(...key))).toEqual(related.map(() => true));
  }

  expect(queryClient.getQueryData(['admin', 'account', 'ab-1'])).toMatchObject({ blocked: true });
  expect(queryClient.getQueryData(['admin', 'group', 5])).toMatchObject({ id: 5 });
  expect(queryClient.getQueryData(['admin', 'subject', 5])).toMatchObject({ id: 5 });
});

test('удалённая запись больше не запрашивается', async () => {
  const sent = respond((path) => (path.startsWith('DELETE') ? undefined : { id: 'ab-1' }));
  queryClient.setQueryData(['admin', 'groups', undefined], []);
  queryClient.setQueryData(['course', 7], {});
  const { result } = renderHook(() => ({ account: useAccount('ab-1'), remove: useDeleteRecord() }), { wrapper });
  await waitFor(() => expect(result.current.account.isSuccess).toBe(true));

  await act(() => result.current.remove.mutateAsync({ kind: 'account', id: 'ab-1' }));
  expect(sent).toEqual(['GET /api/admin/users/ab-1', 'DELETE /api/admin/users/ab-1']);
  expect(isStale('admin', 'groups', undefined)).toBe(true);

  await act(() => result.current.remove.mutateAsync({ kind: 'subject', id: 7 }));
  expect(queryClient.getQueryData(['course', 7])).toBeUndefined();
});

test('отказ в удалении доходит с объяснением и ничего не обновляет', async () => {
  respond(() => Response.json({ detail: 'Удалить предмет нельзя' }, { status: 409 }));
  queryClient.setQueryData(['admin', 'subject', 7], {});
  const { result } = renderHook(() => useDeleteRecord(), { wrapper });

  await act(() =>
    expect(result.current.mutateAsync({ kind: 'subject', id: 7 })).rejects.toMatchObject({
      detail: 'Удалить предмет нельзя',
    }),
  );

  expect(isStale('admin', 'subject', 7)).toBe(false);
});
