const SECOND = 1000;

/**
 * Часы сервера. Поправка к часам устройства считается по заголовку Date каждого ответа,
 * поэтому перевод часов исправится со следующим запросом.
 */
export function createServerClock() {
  let offset = 0;

  return {
    /** Сколько сейчас миллисекунд на сервере. До первого ответа — по часам устройства. */
    now: () => Date.now() + offset,

    /** @param sentAt время отправки запроса по часам устройства */
    sync(date: string | null, sentAt: number) {
      const serverTime = Date.parse(date ?? '');
      if (Number.isNaN(serverTime)) {
        return;
      }
      // Сервер указал время с точностью до секунды и где-то между отправкой и получением.
      const least = serverTime - Date.now();
      const most = serverTime + SECOND - sentAt;
      // Пока поправка укладывается в эти границы, её не трогаем, иначе таймер дёргался бы.
      if (offset < least || offset > most) {
        offset = (least + most) / 2;
      }
    },
  };
}
