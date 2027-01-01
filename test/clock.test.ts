import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createServerClock } from '../src/clock.js';
import { createLmsApi } from '../src/index.js';

const SERVER = Date.parse('2027-01-25T15:00:00Z');
const HOUR = 60 * 60 * 1000;
const header = (time: number) => new Date(time).toUTCString();

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('до первого ответа и без заголовка время берётся с устройства', () => {
  vi.setSystemTime(SERVER);
  const clock = createServerClock();

  clock.sync(null, Date.now());
  clock.sync('не дата', Date.now());

  expect(clock.now()).toBe(SERVER);
});

test('отстающие часы исправляются по серверу с точностью до секунды', () => {
  vi.setSystemTime(SERVER - HOUR);
  const clock = createServerClock();

  clock.sync(header(SERVER), Date.now());

  expect(Math.abs(clock.now() - SERVER)).toBeLessThan(1000);
});

test('ответы в пределах точности не сдвигают время', () => {
  vi.setSystemTime(SERVER - HOUR);
  const clock = createServerClock();
  clock.sync(header(SERVER), Date.now());
  const before = clock.now();

  // 400 мс спустя сервер назовёт ту же секунду, а медленный ответ сообщит уже прошедшую.
  vi.advanceTimersByTime(400);
  clock.sync(header(SERVER), Date.now());
  const sentAt = Date.now();
  vi.advanceTimersByTime(5000);
  clock.sync(header(SERVER + 1000), sentAt);

  expect(clock.now() - before).toBe(5400);
});

test('перевод часов исправляется следующим ответом', async () => {
  vi.stubGlobal('fetch', async () => Response.json({}, { headers: { Date: header(SERVER) } }));
  vi.setSystemTime(SERVER);
  const lms = createLmsApi({ baseUrl: 'http://lms.test' });
  await lms.session();

  vi.setSystemTime(SERVER - HOUR);
  await lms.session();

  expect(Math.abs(lms.now() - SERVER)).toBeLessThan(1000);
});
