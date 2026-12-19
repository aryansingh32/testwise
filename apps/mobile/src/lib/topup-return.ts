// Keep payment return paths inside the learner app.
export const isSafeTopUpReturnTo = (raw: unknown): raw is string =>
  typeof raw === 'string' &&
  !raw.includes('..') &&
  /^\/(?:arena|store|wallet(?:\/rewards(?:\/[a-zA-Z0-9_%.-]+)?)?|(?:series|tournament)\/[a-zA-Z0-9_%.-]+)(?:\?[a-zA-Z0-9_=&.%-]*)?$/.test(
    raw,
  );
