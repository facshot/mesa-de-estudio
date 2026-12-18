import type { EquityRequest, EquityResult } from '../core/equity';
import type { WorkerOut } from './engine.worker';

/**
 * Cliente del worker de simulación. `cancel()` termina el worker en el acto (la simulación vieja deja de consumir CPU)
 * y crea uno nuevo; los mensajes de trabajos viejos se descartan por id.
 */
export class EngineClient {
  private worker: Worker;
  private pending = new Map<number, { resolve: (r: EquityResult) => void; reject: (e: Error) => void; progress?: (f: number) => void }>();

  constructor() {
    this.worker = this.spawn();
  }

  private spawn(): Worker {
    const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<WorkerOut>) => {
      const msg = ev.data;
      const p = this.pending.get(msg.id);
      if (!p) return; // trabajo cancelado o vencido
      if (msg.type === 'progress') p.progress?.(msg.done / msg.total);
      else {
        this.pending.delete(msg.id);
        if (msg.type === 'done') p.resolve(msg.result);
        else p.reject(new Error(msg.message));
      }
    };
    w.onerror = (ev) => {
      for (const [, p] of this.pending) p.reject(new Error(ev.message || 'Error en el motor de simulación.'));
      this.pending.clear();
    };
    return w;
  }

  run(id: number, req: EquityRequest, progress?: (fraction: number) => void): Promise<EquityResult> {
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, progress });
      this.worker.postMessage({ id, req });
    });
  }

  /** Cancela todo lo pendiente. Las promesas canceladas quedan sin resolver a propósito: su resultado nunca se usa. */
  cancel(): void {
    if (this.pending.size === 0) return;
    this.pending.clear();
    this.worker.terminate();
    this.worker = this.spawn();
  }
}
