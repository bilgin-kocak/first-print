import { useState } from "react";

/**
 * Something the visitor starts with a button: `busy` while it runs, and `failed`, the sentence to
 * show if it didn't work out, until it does. `work` returns that sentence if it managed only a
 * part. For an error it is `otherwise`, and what went wrong goes to the console only.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  async function run(
    work: () => Promise<string | void>,
    otherwise = "That didn’t work. Try again.",
  ) {
    setBusy(true);
    try {
      setFailed((await work()) ?? undefined);
    } catch (e) {
      console.warn(e);
      setFailed(otherwise);
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, run };
}
