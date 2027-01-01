export class ApiError extends Error {
  readonly status: number;

  /** Объяснение для пользователя, если сервер его прислал. */
  readonly detail?: string;

  constructor(status: number, detail?: string) {
    super(`Сервер ответил кодом ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

/** Повтор поможет при сбое сети или сервера, но не при отказе. */
export const retryFailure = (count: number, error: Error) =>
  count < 2 && !(error instanceof ApiError && error.status < 500);

/** Текст из ответа ProblemDetail. */
export function detailOf(error: unknown) {
  return typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string'
    ? error.detail
    : undefined;
}
