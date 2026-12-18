# Mesa de Estudio

Entrenador de Texas Hold'em No-Limit para Windows. Cargás una mano, la app estima tu equidad contra un rango rival y te recomienda una sola acción (PASAR, IGUALAR, RETIRARTE, APOSTAR o SUBIR) con un monto concreto, según el perfil de estrategia que elijas. Funciona sin conexión.

---

## Para usar la app (sin tocar código)

### Instalar
1. Abrí `release\MesaDeEstudio-Setup.exe`.
2. Windows puede mostrar **«Windows protegió su PC»** porque el instalador no tiene firma digital (ver [Estado de la firma](#estado-de-la-firma)). Tocá **Más información → Ejecutar de todas formas**.
3. Elegí la carpeta (por defecto `%LOCALAPPDATA%\Programs\Mesa de Estudio`; se instala solo para tu usuario y no pide permisos de administrador) y tocá **Instalar**.
4. En la última pantalla, dejá marcada o desmarcá **Crear un acceso directo en el escritorio** y tocá **Terminar**.
5. Abrila desde el acceso directo del escritorio o desde el menú Inicio («Mesa de Estudio»).

La instalación silenciosa (`MesaDeEstudio-Setup.exe /S`) crea siempre los dos accesos directos.

**Sin instalar:** abrí `release\MesaDeEstudio-Portable.exe` con doble clic. Tarda unos segundos más en arrancar porque se descomprime cada vez.

**Desinstalar:** Configuración de Windows → Aplicaciones → Aplicaciones instaladas → Mesa de Estudio → Desinstalar.
Tu historial y tus preferencias quedan en `%APPDATA%\Mesa de Estudio`, así que si reinstalás siguen ahí. Para borrarlos del todo, eliminá esa carpeta.

### Empezar
1. En el menú **Escenarios…** elegí **Ejemplo interactivo** (o apretá `Ctrl+E`).
2. Para una mano propia: tocá un casillero (Tus cartas, Flop, Turn, River) y elegí la carta en el selector de 52 cartas. Tocá un casillero lleno para reemplazar su carta.
3. Completá rivales, posición, bote y cuánto te falta pagar. Indicá si **podés pasar**, si **enfrentás una apuesta** o si **enfrentás un all-in**.
4. Elegí una estrategia y tocá **Analizar mano** (`Ctrl+Enter`). Con **Comparar estrategias** ves qué haría cada perfil.

Atajos: `F1` muestra la ayuda. Para cargar una carta escribí el rango y el palo: `A` `P` = A♠ (palos: **P**icas, **C**orazones, **D**iamantes, **T**réboles; `T` o `0` = 10).

---

## Para desarrolladores

Requisitos: Node.js 20 o superior (probado con 24.14) y Windows 10/11 x64 para empaquetar.

```bash
npm ci                 # instala exactamente las versiones de package-lock.json
npm run dev            # compila y abre la app
npm test               # pruebas unitarias del motor (Vitest)
npm run test:e2e       # compila y prueba la app Electron real (Playwright)
npm run test:all       # typecheck + unitarias + e2e
npm run dist           # genera release/MesaDeEstudio-Setup.exe y release/MesaDeEstudio-Portable.exe
npm run dist:setup     # solo el instalador
npm run dist:portable  # solo el portable
npm run icon           # regenera build/icon.png y build/icon.ico desde build/icon.svg
```

Para probar una instalación real:
```bash
MESA_EXE="$LOCALAPPDATA/Programs/Mesa de Estudio/Mesa de Estudio.exe" npx playwright test installed
```

> La terminal integrada de VS Code define `ELECTRON_RUN_AS_NODE=1`, lo que hace que Electron arranque como Node. Los scripts `dev`, `start`, `icon` y las pruebas e2e lo quitan solos. Si llamás a `electron` directamente, quitala antes.

### Estructura

```
src/core/            Motor puro, sin dependencias de Electron ni del DOM (todo testeable)
  cards.ts             Cartas 0..51 (rango = n % 13, palo = n / 13), etiquetas y parseo
  evaluator.ts         Mejor mano de 5 entre 5–7 cartas: kickers, escalera al cinco, doble trío → full
  ranges.ts            Rangos rivales predefinidos y parser de notación (88+, AJs+, KQo, 22-55…)
  equity.ts            Monte Carlo con semilla; exacto en el river contra un rival
  draws.ts             Proyectos de color y escalera
  betting.ts           Umbral para igualar, all-in por menos, legalidad y tamaños
  strategy/profiles.ts PERFILES EDITABLES (Conservadora, Equilibrada, Agresiva)
  decision.ts          Reglas de decisión: acción principal, decisión ajustada, alternativa
  validation.ts        Validación de la mano y etapa (preflop/flop/turn/river)
  scenarios.ts         Escenarios precargados
  persistence.ts       Formato y validación del historial y las preferencias
  jobs.ts              Invalidación de cálculos viejos
src/main/            Proceso principal de Electron (ventana, protocolo app://, IPC, archivos)
src/renderer/        Interfaz (TypeScript sin framework) + worker de simulación
src/shared/api.ts    Contrato de la API expuesta por el preload
tests/unit/          Pruebas del motor
tests/e2e/           Pruebas de la app Electron
build/               Ícono y script NSIS
```

### Cómo decide

- **Equidad**: tu parte esperada del bote si todos llegan al showdown, sumando la parte proporcional de los empates. Cada reparto elige manos rivales del rango y completa la mesa sin repetir cartas (los repartos con choques se descartan, así el muestreo es uniforme). La semilla sale de los datos de la mano: con los mismos datos, la misma equidad.
- **Umbral para igualar** = costo de igualar ÷ (bote que podés disputar antes de pagar + costo). Si igualás all-in por menos, se excluyen las fichas rivales que no podés cubrir. Si hay botes secundarios con distintos rivales elegibles, el umbral se marca **No disponible** y se usa una referencia aproximada del perfil, avisándolo.
- **Aplicación directa** del umbral solo cuando igualar cierra la acción y ya no puede haber más apuestas (river, o all-in sin nadie más con fichas). Si quedan apuestas, la equidad es una referencia y el perfil suma su margen (y descuenta pagos implícitos con proyectos fuertes, si corresponde).
- **Legalidad**: PASAR solo si se puede seguir gratis; SUBIR solo si te alcanzan las fichas para superar lo que hay que igualar, la acción está abierta y otro jugador puede responder. Se contempla igualar all-in por menos. Si falta el stack o la apuesta mínima, la acción principal sigue siendo legal y se explica qué dato falta.
- **Montos**: las apuestas indican las fichas que ponés; las subidas, **el total al que sube la apuesta** y además las fichas que agregás.
- **Estrategia vs. rango**: cambiar de estrategia recalcula solo la decisión, con la misma equidad. Cambiar cartas, rivales, rango o precisión obliga a recalcular la equidad; un cálculo en curso se cancela (el worker se termina) y su resultado nunca se muestra.

### Rangos rivales (supuestos editables)

| Rango | Notación | Combinaciones |
|---|---|---|
| Aleatorio | cualquier mano | 1326 (100 %) |
| Intermedio | 22+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s, 76s, ATo+, KTo+, QTo+, JTo | 298 (≈ 22 %) |
| Fuerte | 88+, AJs+, KQs, AQo+ | 82 (≈ 6 %) |

Se editan en `src/core/ranges.ts` o desde la app eligiendo **Personalizado**. Todos los rivales usan el mismo rango.

### Perfiles

Editables en `src/core/strategy/profiles.ts`. La exigencia para apostar o subir por valor con N rivales es `1/(N+1) + K·(1 − 1/(N+1))` más ajustes por posición y por cantidad de rivales.

| | Conservadora | Equilibrada | Agresiva |
|---|---|---|---|
| K para apostar por valor | 0,42 | 0,28 | 0,16 |
| K para subir | 0,55 | 0,42 | 0,30 |
| Margen al igualar si quedan apuestas | +8 pts | +3 pts | +1 pt |
| Posición | ignora | ±3 pts | ±2 pts |
| Pagos implícitos con proyectos | no | 4 pts | 6 pts |
| Semifarol | no | no | proyectos con 8+ salidas, un solo rival que no esté all-in |

Escenarios donde los perfiles difieren: **Ejemplo interactivo** (Agresiva sube como semifarol), **Semifarol** (Conservadora y Equilibrada pasan, Agresiva apuesta) y **Valor fino en el turn** (Conservadora pasa, las otras apuestan).

### Datos y seguridad

- Preferencias, última configuración e historial en `%APPDATA%\Mesa de Estudio\` (`preferences.json`, `history.json`). El `appId` es fijo (`ar.mesadeestudio.app`) y el desinstalador no borra esa carpeta, así que una reinstalación los conserva.
- Exportar/importar historial en JSON. El proceso principal valida todo lo que recibe antes de escribirlo y descarta las entradas inválidas.
- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`. El preload expone solo siete operaciones (`window.mesa`). La interfaz se sirve con un protocolo propio `app://` y una CSP sin orígenes externos. La navegación y las ventanas nuevas están bloqueadas, y se rechazan los pedidos de permisos.

### Estado de la firma

Los ejecutables **no tienen firma digital** (`Get-AuthenticodeSignature` → `NotSigned`). Windows SmartScreen va a avisar al abrirlos por primera vez. Para firmarlos, configurá un certificado de firma de código en `build.win` (variables `CSC_LINK` / `CSC_KEY_PASSWORD`) y volvé a correr `npm run dist`.
