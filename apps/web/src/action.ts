import { useState } from "react";

/**
 * Something the visitor starts with a button: `busy` while it runs, and `failed`, the sentence to show if it didn't work
 * out, until it does. What went wrong goes to the console only.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  async function run(work: () => Promise<void>, otherwise: string) {
    setBusy(true);
    try {
      await work();
      setFailed(undefined);
    } catch (e) {
      console.warn(e);
      setFailed(otherwise);
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, run };
}
