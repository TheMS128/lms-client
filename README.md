# lms-client

Общий код веб-версии LMS и мобильного приложения: запросы к API, хуки TanStack Query, логика прохождения
тестов, форматирование. Экраны, навигация и хранение токена остаются в самих приложениях.

## Подключение

Библиотека ставится архивом из релиза GitHub, npm-реестр не нужен:

```bash
npm install https://github.com/TheMS128/lms-client/releases/download/v0.9.0/lms-client-0.9.0.tgz
```

`react` и `@tanstack/react-query` берутся из приложения.

```tsx
const lms = createLmsApi({
  baseUrl: 'http://localhost:8080',
  timeout: 15_000,
  headers: () => ({ Authorization: `Bearer ${token}` }), // в браузере — CSRF-токен
  onUnauthorized: () => openLogin(),
})

<QueryClientProvider client={queryClient}>
  <LmsProvider value={lms}>…</LmsProvider>
</QueryClientProvider>

const course = useCourse(7)
```

Лекции и практические работы сохраняются вместе с файлами. Поля формы дают `formFields()`, файлы добавляет приложение:

```tsx
const save = useSaveLecture((form: FormData) => lms.createLecture(7, form))

const form = new FormData()
formFields({ title: 'Индексы', sectionId: null, published: true, removedFileIds: null })
  .forEach(([name, value]) => form.append(name, value))
form.append('files', file)
save.mutate(form)
```

Время сервера возвращает `lms.now()`: часы устройства могут идти неверно. Поправка берётся из заголовка `Date`
каждого ответа, по этим же часам идёт отсчёт в `useCountdown`.

## Разработка

```bash
npm install
npm run typecheck
npm run lint        # ошибки в коде (ESLint) и оформление (Prettier)
npm run format      # исправить оформление
npm test
npm pack            # собрать архив, чтобы проверить его в приложении до выпуска
```

Если изменился API, скопируйте `frontend/openapi.json` из репозитория сервера и выполните `npm run api:types`.

## Выпуск версии

```bash
npm version minor   # меняет package.json, создаёт коммит и тег
git push --follow-tags
```

По тегу GitHub Actions проверяет код, собирает архив и создаёт релиз. После этого в приложении меняется
ссылка на архив.
