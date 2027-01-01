import { skipToken, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useLms } from './hooks.js';
import type { AccountForm, AccountRole, GroupForm, SubjectForm } from './types.js';

// Хуки администратора: учётные записи, учебные группы и реестр предметов.

const keys = {
  account: (id: string | undefined) => ['admin', 'account', id],
  group: (id: number | undefined) => ['admin', 'group', id],
  subject: (id: number | undefined) => ['admin', 'subject', id],
};

/**
 * Записи связаны между собой: группа видна у студента и предмета, преподаватель — у предмета.
 * Поэтому устаревает всё сразу.
 */
function refreshRecords(queryClient: QueryClient) {
  const names = [
    'admin',
    'subjects',
    'course',
    'access',
    'gradebook',
    'subject-statistics',
    'test-results',
    'report-options',
  ];
  for (const name of names) {
    void queryClient.invalidateQueries({ queryKey: [name] });
  }
}

const searchOf = (search: string) => search.trim() || undefined;

/** @param search часть ФИО или адреса почты. Пока идёт поиск, на экране остаются прежние результаты. */
export function useAccounts(role: AccountRole, search = '') {
  const lms = useLms();
  const text = searchOf(search);
  return useQuery({
    queryKey: ['admin', 'accounts', role, text],
    queryFn: () => lms.accounts(role, text),
    // Список другой роли показывать нельзя.
    placeholderData: (previous, query) => (query?.queryKey[2] === role ? previous : undefined),
  });
}

/** @param id без него запрос не отправляется: запись ещё не создана */
export function useAccount(id: string | undefined) {
  const lms = useLms();
  return useQuery({ queryKey: keys.account(id), queryFn: id === undefined ? skipToken : () => lms.account(id) });
}

/** @param search часть названия. Пока идёт поиск, на экране остаются прежние результаты. */
export function useGroups(search = '') {
  const lms = useLms();
  const text = searchOf(search);
  return useQuery({
    queryKey: ['admin', 'groups', text],
    queryFn: () => lms.groups(text),
    placeholderData: (previous) => previous,
  });
}

/** @param id без него запрос не отправляется: группа ещё не создана */
export function useGroup(id: number | undefined) {
  const lms = useLms();
  return useQuery({ queryKey: keys.group(id), queryFn: id === undefined ? skipToken : () => lms.group(id) });
}

/** @param search часть названия или описания. Пока идёт поиск, на экране остаются прежние результаты. */
export function useSubjectRecords(search = '') {
  const lms = useLms();
  const text = searchOf(search);
  return useQuery({
    queryKey: ['admin', 'subjects', text],
    queryFn: () => lms.subjectRecords(text),
    placeholderData: (previous) => previous,
  });
}

/** @param id без него запрос не отправляется: предмет ещё не создан */
export function useSubjectRecord(id: number | undefined) {
  const lms = useLms();
  return useQuery({ queryKey: keys.subject(id), queryFn: id === undefined ? skipToken : () => lms.subjectRecord(id) });
}

/** @param id без него создаётся новая запись */
export function useSaveAccount(id?: string) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form: AccountForm) => (id === undefined ? lms.createAccount(form) : lms.updateAccount(id, form)),
    onSuccess: (account) => {
      refreshRecords(queryClient);
      queryClient.setQueryData(keys.account(account.id), account);
    },
  });
}

/** Закрывает пользователю вход или открывает снова. */
export function useBlockAccount(id: string) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (blocked: boolean) => lms.blockAccount(id, blocked),
    onSuccess: (account) => {
      refreshRecords(queryClient);
      queryClient.setQueryData(keys.account(id), account);
    },
  });
}

/** @param id без него создаётся новая группа */
export function useSaveGroup(id?: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form: GroupForm) => (id === undefined ? lms.createGroup(form) : lms.updateGroup(id, form)),
    onSuccess: (group) => {
      refreshRecords(queryClient);
      queryClient.setQueryData(keys.group(group.id), group);
    },
  });
}

/** @param id без него создаётся новый предмет */
export function useSaveSubject(id?: number) {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form: SubjectForm) => (id === undefined ? lms.createSubject(form) : lms.updateSubject(id, form)),
    onSuccess: (subject) => {
      refreshRecords(queryClient);
      queryClient.setQueryData(keys.subject(subject.id), subject);
    },
  });
}

export type AdminRecord = { kind: 'account'; id: string } | { kind: 'group' | 'subject'; id: number };

/** Удаляет запись. Если с ней связаны оценки или результаты, сервер откажет и объяснит причину. */
export function useDeleteRecord() {
  const lms = useLms();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (record: AdminRecord) => {
      switch (record.kind) {
        case 'account':
          return lms.deleteAccount(record.id);
        case 'group':
          return lms.deleteGroup(record.id);
        case 'subject':
          return lms.deleteSubject(record.id);
      }
    },
    onSuccess: (_, { kind, id }) => {
      // Иначе открытый экран запросил бы удалённую запись и показал ошибку.
      queryClient.removeQueries({ queryKey: ['admin', kind, id] });
      if (kind === 'subject') {
        for (const name of ['course', 'access', 'gradebook', 'subject-statistics']) {
          queryClient.removeQueries({ queryKey: [name, id] });
        }
      }
      refreshRecords(queryClient);
    },
  });
}
