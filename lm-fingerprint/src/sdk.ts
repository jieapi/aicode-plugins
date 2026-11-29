import { homedir } from 'node:os';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import { loadDetector, generateChallenges } from 'lmfpd-sdk';
import type { Analysis, Challenge, Output } from 'lmfpd-sdk';

type CryptoLike = { getRandomValues<T extends ArrayBufferView>(array: T): T };

// Node 18 has no global WebCrypto; the SDK's challenge generator reads it lazily.
const globals = globalThis as unknown as { crypto?: CryptoLike };
if (!globals.crypto?.getRandomValues) {
  globals.crypto = webcrypto as unknown as CryptoLike;
}

export type Detector = Awaited<ReturnType<typeof loadDetector>>;

export type ScoredAnalysis = Analysis & { results: NonNullable<Analysis['results']> };

function cacheFile(): string {
  const base = process.env.AICODE_DATA_DIR || join(homedir(), '.aicode');
  return join(base, 'lmfpd', 'data.bin');
}

// lmfpd's downloader keeps a stale-while-revalidate cache: an hour-old cache answers
// immediately and refreshes in the background, so new bank builds arrive on the next call.
const TTL_SECONDS = 3600;

export async function loadReference(refresh = false): Promise<Detector> {
  if (refresh) await rm(cacheFile(), { force: true });
  return loadDetector({ cache: cacheFile(), ttl: TTL_SECONDS });
}

export function makeChallenges(count: number): Challenge[] {
  return generateChallenges(count);
}

export function score(detector: Detector, outputs: Output[], strict: boolean): ScoredAnalysis {
  const analysis = detector.analyze(outputs, { strict });
  return { ...analysis, results: analysis.results ?? [] };
}

export { parseNumbers } from 'lmfpd-sdk';