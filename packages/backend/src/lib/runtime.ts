import { assertProductionConfig } from './config';
import { loadSecretsFromSsm } from './secrets';

let runtimeConfigPromise: Promise<void> | null = null;

/**
 * Load SSM-backed configuration once per Lambda execution environment, then
 * run the production fail-fast checks before serving the first request.
 */
export function ensureRuntimeConfig(): Promise<void> {
  if (!runtimeConfigPromise) {
    runtimeConfigPromise = (async () => {
      await loadSecretsFromSsm();
      assertProductionConfig();
    })().catch((err) => {
      runtimeConfigPromise = null;
      throw err;
    });
  }
  return runtimeConfigPromise;
}

export function resetRuntimeConfigForTests(): void {
  runtimeConfigPromise = null;
}
