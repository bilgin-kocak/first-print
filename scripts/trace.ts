/**
 * An error with the place it comes from, for the log of a run that nobody watches. One that stands
 * for several shows each of them.
 */
export function trace(e: unknown): string {
  if (e instanceof AggregateError) return e.errors.map(trace).join("\n");
  if (!(e instanceof Error)) return String(e);
  const own = e.stack ?? e.message;
  return e.cause === undefined ? own : `${own}\ncaused by ${trace(e.cause)}`;
}
