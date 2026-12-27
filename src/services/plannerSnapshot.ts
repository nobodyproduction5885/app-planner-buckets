/** Capture the actual JSON bytes before any persistence side effect. */
export interface JsonSnapshot<T> {
  value: T;
  serialized: string;
}

export const captureValidatedJson = <T>(
  input: T,
  validate: (value: unknown) => boolean,
): JsonSnapshot<T> => {
  try {
    if (!validate(input)) throw new Error();
    const serialized = JSON.stringify(input);
    if (typeof serialized !== 'string') throw new Error();
    const value: unknown = JSON.parse(serialized);
    if (!validate(value)) throw new Error();
    return { value: value as T, serialized };
  } catch {
    // JSON errors and validator exceptions can contain task text or local paths.
    throw new Error('Planner data could not be safely serialized. Nothing was written.');
  }
};
