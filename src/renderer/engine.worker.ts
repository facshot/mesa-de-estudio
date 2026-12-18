/// <reference lib="webworker" />
import { simulateEquity, EquityRequest } from '../core/equity';

export type WorkerIn = { id: number; req: EquityRequest };
export type WorkerOut =
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'done'; result: ReturnType<typeof simulateEquity> }
  | { id: number; type: 'error'; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const { id, req } = ev.data;
  try {
    const result = simulateEquity(req, (done) => ctx.postMessage({ id, type: 'progress', done, total: req.samples } satisfies WorkerOut));
    ctx.postMessage({ id, type: 'done', result } satisfies WorkerOut);
  } catch (e) {
    ctx.postMessage({ id, type: 'error', message: (e as Error).message } satisfies WorkerOut);
  }
};
