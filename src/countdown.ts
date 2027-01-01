import { useEffect, useEffectEvent, useState } from 'react';
import { useLms } from './hooks.js';

const MINUTE = 60;

/**
 * Отсчитывает остаток, который прислал сервер, по его же часам: часы студента могут идти неверно.
 *
 * @param onEnd вызывается один раз, когда время вышло
 * @returns сколько секунд осталось
 */
export function useCountdown(secondsLeft: number, onEnd: () => void) {
  const lms = useLms();
  const [end] = useState(() => lms.now() + secondsLeft * 1000);
  const [left, setLeft] = useState(secondsLeft);

  /** Возвращает false, когда время вышло. */
  const tick = useEffectEvent(() => {
    const rest = Math.max(0, Math.ceil((end - lms.now()) / 1000));
    setLeft(rest);
    if (rest === 0) {
      onEnd();
    }
    return rest > 0;
  });

  useEffect(() => {
    const interval = setInterval(() => {
      if (!tick()) {
        clearInterval(interval);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  return left;
}

/** Остаток времени: 05:09 или 01:05:09. */
export function formatTimeLeft(seconds: number) {
  const parts = [Math.floor(seconds / MINUTE) % MINUTE, seconds % MINUTE];
  const hours = Math.floor(seconds / MINUTE / MINUTE);
  return (hours > 0 ? [hours, ...parts] : parts).map((part) => String(part).padStart(2, '0')).join(':');
}
