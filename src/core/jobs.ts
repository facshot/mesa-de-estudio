/**
 * Control de trabajos en curso: cada cambio de datos invalida el trabajo anterior,
 * de modo que un resultado viejo nunca se muestra.
 */
export class JobTracker {
  private current = 0;
  private running: number | null = null;

  /** Inicia un trabajo nuevo y devuelve su id. */
  start(): number {
    this.current++;
    this.running = this.current;
    return this.current;
  }

  /** Invalida cualquier trabajo en curso (p. ej. el usuario cambió una carta). Devuelve true si había uno. */
  invalidate(): boolean {
    const was = this.running !== null;
    this.current++;
    this.running = null;
    return was;
  }

  /** ¿El resultado del trabajo `id` sigue siendo vigente? */
  isCurrent(id: number): boolean {
    return id === this.current && this.running === id;
  }

  finish(id: number): boolean {
    if (!this.isCurrent(id)) return false;
    this.running = null;
    return true;
  }

  get busy(): boolean {
    return this.running !== null;
  }
}

/** Clave de la equidad: si cambia, hay que volver a simular. Bote y estrategia NO forman parte. */
export function equityKey(hero: number[], board: number[], rivals: number, rangeNotation: string, samples: number): string {
  return [hero.join('.'), board.join('.'), rivals, rangeNotation.replace(/\s+/g, ''), samples].join('|');
}
