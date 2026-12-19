/**
 * F1.3: remove the fresh data dirs the playwright config created for the run. Each run otherwise leaves its mkdtemp
 * dir (~200 MB) in the OS temp dir forever — /tmp filled up mid-session and a server start failed with ENOSPC.
 * Only dirs the config itself created are removed (E2E_DATA_DIR_CREATED); a caller-supplied dir is never touched,
 * and external servers (E2E_BASE) have empty dirs.
 */
import { rmSync } from 'node:fs';

export default async function globalTeardown(): Promise<void> {
  for (const [dir, created] of [
    [process.env.E2E_DATA_DIR, process.env.E2E_DATA_DIR_CREATED],
    [process.env.E2E_PHONE_DATA_DIR, process.env.E2E_PHONE_DATA_DIR_CREATED],
  ]) {
    if (dir && created === '1') rmSync(dir, { recursive: true, force: true });
  }
}
