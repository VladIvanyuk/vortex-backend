export type BusinessErrorKind =
  'invalidInput' | 'unauthenticated' | 'forbidden' | 'conflict';

export abstract class BusinessError extends Error {
  // Сообщение и код доступны клиенту. Не включать в них данные запроса.
  protected constructor(
    readonly kind: BusinessErrorKind,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}
