/* Types for bridge.mjs, so vite.config.ts can use it (kept free of Node's types, which this project doesn't install) */
export const VERSION: number;
export function defaultRoot(): string;
export function keyOf(transcriptPath: string): string;
export function findRoots(): Promise<string[]>;
export function rootLabel(root: string): string;
export function createBridge(o?: { roots?: string[] }): {
  getRoots(): Promise<string[]>;
  list(): Promise<{ roots: string[]; total: number; skipped: number; sessions: unknown[] }>;
  handle(req: unknown, res: unknown, next?: () => void): Promise<void>;
  close(): void;
};
export function sendFile(res: unknown, file: string, type: string): void;
