# Manual técnico — Caldas (asistente IA Universidad Distrital)

> Demo de portafolio: chatbot 3D con voz e IA local. Este documento es para
> un programador que retoma el proyecto — explica arquitectura, cómo
> correrlo, y cómo modificar cada pieza sin romper las demás.

## 1. Arquitectura general

```
Frontend (Vite + TypeScript "vanilla", sin framework, DOM directo)
├── index.html              estructura completa de la UI
├── src/main.js              entry point: arranca la escena 3D
├── src/ui.ts                 wiring simple de UI (modal, CTA de entrada, "Nuevo chat")
├── src/ThreeJS/
│   ├── Scene.js               cámara, luces, ResizeObserver, carga el GLB
│   ├── LoadModel.js            loader GLTF/GLB genérico
│   └── AnimController.js       PlayIdel()/PlayTalk() — elige animación por índice
├── src/recorder.js           grabación de voz (STT), burbujas de chat persistentes
├── src/Ollama.ts             cliente OpenAI-compatible -> llama-server (LLM + embeddings)
├── src/Parametros.ts          *** el "alma" del bot: system prompt + datos de negocio ***
├── src/DataLoader.ts           embeddings precalculados para RAG (generado, no manual)
├── src/Json/Blogs.ts            contenido fuente de donde se generan los embeddings
├── src/Introduccion.ts         formulario de datos + arranque del tutorial
├── src/tutorial.js             tutorial guiado (intro.js) — máquina de estados
├── src/tooltips.js              tooltips contextuales reutilizables (fuera del tutorial)
├── src/CSS/                     un archivo por componente, ver sección 4
└── src/config/                  panel de configuración de IA (config.html, vía configIA.json)

Backend (Python, procesos locales lanzados por Ejecutable.py)
├── Python/Ejecutable.py      panel de control Tkinter, lanza todos los procesos
├── Python/process_utils.py    comandos para arrancar cada servidor
├── Python/stt_server.py       Flask, voz->texto (Vosk), puerto 5000
├── Python/tts_server.py       Flask, texto->voz, puerto 5001
├── Python/config_server.py    Flask, sirve/edita configIA.json, puerto 5002
└── LLM/                        llama-server.exe + modelos .gguf
    ├── Qwen3.5-4B.bat            arranca el LLM en puerto 8080
    └── nomic.bat                 arranca el modelo de embeddings en puerto 8082
```

El chatbot usa **llama.cpp** (`llama-server.exe`) sirviendo una API
compatible con OpenAI — no usa Ollama ni LM Studio (esos paquetes ya se
quitaron de `package.json` porque no se usaban). `src/Ollama.ts` es solo
el nombre histórico del archivo.

## 2. Cómo correr el proyecto

### Opción A — Desarrollo (recomendada para iterar)

1. Doble click en `iniciar.bat` (raíz del proyecto). Esto:
   - Instala dependencias Python (`pip install -r requirements.txt`).
   - Abre el panel de control Tkinter (`Python/Ejecutable.py`).
2. En el panel, pulsa **▶ Iniciar**. Con `DEV_MODE = True` (el valor por
   defecto en `Python/Ejecutable.py`, línea ~22), esto arranca TODO:
   frontend vía `npm run dev` (puerto 5173), STT (5000), TTS (5001), LLM
   (8080), embeddings (8082) y el servidor de config (5002).
3. Pulsa **🌐 Abrir Navegador** — abre `http://localhost:5173`.

**No hace falta correr `npm run dev` ni `npm run build` a mano** — el
panel ya lo hace. Si quieres iterar más rápido sin el panel, también
puedes simplemente correr `npm run dev` tú mismo en una terminal (el
frontend funciona igual, solo que sin voz/IA si no levantas los
servidores Python por separado).

### Opción B — "Producción" local (sirve el build estático)

Pensada para un despliegue tipo kiosko, sin terminal de Vite abierta:

1. Cambia `DEV_MODE = False` en `Python/Ejecutable.py` (línea ~22).
2. Corre `npm run build` (genera `dist/`).
3. Doble click en `iniciar.bat` → **▶ Iniciar**. Ahora el panel sirve
   `dist/` con `python -m http.server` en el puerto **3333** en vez de
   arrancar Vite.
4. **🌐 Abrir Navegador** abre `http://localhost:3333`.

Si cambias código y no ves el cambio reflejado en esta opción, es porque
falta correr `npm run build` de nuevo — `dist/` es una foto fija.

### Variables clave para recordar

| Cosa | Dónde |
|---|---|
| Modo dev/producción | `Python/Ejecutable.py`, constante `DEV_MODE` |
| Puerto frontend dev | 5173 (Vite) |
| Puerto frontend producción | 3333 (`python -m http.server`, solo si `DEV_MODE=False`) |
| STT / TTS / Config / LLM / Embeddings | 5000 / 5001 / 5002 / 8080 / 8082 |

### Modelos `.gguf` (no incluidos en el repo, hay que descargarlos)

Pesos abiertos públicos — no son del proyecto, los descargas tú de
Hugging Face:

- **LLM**: busca `Qwen3-4B GGUF` (o el modelo que prefieras, cualquier
  GGUF compatible con llama.cpp sirve) → colócalo en `LLM/Qwen3.5-4B/` y
  ajusta el nombre de archivo en `LLM/Qwen3.5-4B.bat` y
  `Python/process_utils.py` (`start_llm_server`) si cambia.
- **Embeddings**: busca `nomic-embed-text-v2-moe GGUF` → `LLM/nomic/`.

Si tu PC no tiene GPU o no quieres lidiar con llama.cpp, podés apuntar
`src/Ollama.ts` a un proveedor cloud compatible con la API de OpenAI
(cambiando `LLM_BASE_URL`/`EMBED_BASE_URL` y la `apiKey`) — el resto del
código no cambia porque ya usa el SDK de `openai`.

### Empaquetar todo para distribuir (frontend + `.bat` de Python)

Para dejar una carpeta lista que alguien más pueda correr sin tener Vite
ni Node instalados:

1. `npm run build` — genera `dist/` con el frontend ya compilado.
2. En `Python/Ejecutable.py`, poné `DEV_MODE = False` (línea ~22) — así
   `iniciar.bat` sirve `dist/` con un servidor HTTP simple en vez de
   levantar Vite.
3. Copiá a la carpeta de destino: `dist/`, `Python/` (con
   `requirements.txt`), `LLM/` (con los `.gguf` ya puestos en su lugar),
   `iniciar.bat`, `config.html`. **No** necesitás `node_modules`, `src/`,
   ni nada de TypeScript/Vite ahí — `dist/` ya es HTML/JS/CSS planos.
4. En la máquina destino: `pip install -r requirements.txt`, después
   doble click en `iniciar.bat` → **▶ Iniciar Caldas**.

Si más adelante cambiás código del frontend, repetís solo el paso 1
(`npm run build`) y reemplazás la carpeta `dist/` — no hace falta tocar
nada de Python.

## 3. Cómo cambia de personalidad el bot — y el bug que NO debe repetirse

El system prompt (quién es el bot, qué sabe, qué reglas sigue) vive en
**dos lugares que deben mantenerse sincronizados**:

1. **`src/Parametros.ts`** — el *fallback* que usa el frontend si el
   servidor de config (puerto 5002) no responde (ver `loadAIConfig()` en
   `src/Ollama.ts`).
2. **`Python/configIA.json`** — lo que realmente sirve `config_server.py`
   en producción/uso normal. **Si el servidor de config está corriendo,
   ESTE archivo gana siempre**, sin importar lo que diga `Parametros.ts`.

**Esto ya causó un bug real**: en una migración de contenido anterior se
actualizó `Parametros.ts` (pasó de hablar de un cliente anterior a hablar
de la Universidad Distrital) pero se olvidó actualizar
`Python/configIA.json` — el bot seguía respondiendo con la personalidad
vieja ("Neo") aunque el código fuente ya decía "Caldas" en todos lados,
porque el servidor de config nunca se tocó. **No fue un problema de
deploy ni de caché** — fue, literalmente, un archivo de datos con
contenido viejo.

**Regla para evitarlo**: cualquier cambio al system prompt /
personalidad del bot debe aplicarse en AMBOS archivos a la vez. También
se puede editar `configIA.json` en caliente desde el panel de
configuración (`config.html`, servido en `/config.html` sobre el mismo
puerto del frontend) sin tocar código — los cambios ahí pegan directo a
`config_server.py`, que escribe a `configIA.json`.

También existen textos del bot **hardcodeados fuera del system prompt**
(no se sincronizan solos): el mensaje de bienvenida en
`src/Introduccion.ts`, las frases de ejemplo del tutorial en
`src/tutorial.js`, y los tooltips de ayuda del panel de config en
`src/config/configTypes.ts`. Si vuelves a cambiar el nombre/personalidad
del asistente, búscalos también (`grep -rn "Caldas" src/` es un buen
punto de partida).

## 4. Arquitectura visual: grid + avatar 3D responsive

### 4.1. El shell de layout

Desde `index.html`, todo vive dentro de `.app-shell` (ver `base.css`):

```html
<div class="app-shell" id="appShell">
  <div class="app-content" id="appContent">
    <!-- las 3 "pantallas" del flujo, una visible a la vez -->
    <section id="entryScreen">...</section>            <!-- entrada -->
    <div id="introFormContainer">...</div>              <!-- formulario -->
    <section id="Transcripcion">...</section>           <!-- chat -->
  </div>
  <div class="three" id="app"></div>                     <!-- avatar 3D -->
</div>
```

- **Por debajo de 700px de ancho** (`src/CSS/Three.css` + `base.css`):
  `.app-shell` es `display:flex; flex-direction:column`. El avatar
  (`.three`) ocupa una franja fija de `38dvh` arriba (con `order:-1` para
  aparecer primero visualmente aunque el DOM lo tenga después);
  `.app-content` ocupa el resto.
- **Desde 700px de ancho** (`src/CSS/responsive.css`, único breakpoint
  estructural — ver el comentario al inicio del archivo): `.app-shell`
  pasa a `display:grid` de 2 columnas (contenido a la izquierda, avatar a
  la derecha, a toda la altura). Esta MISMA regla cubre tablet, desktop y
  el kiosko vertical de 1080px de ancho — no hay reglas separadas por
  orientación ni por dispositivo.

Las 3 pantallas dentro de `.app-content` son `position:absolute;
inset:0` (regla en `base.css`) — ocupan exactamente el espacio de la
columna, una a la vez, controlado por JS con `display:none/flex` (igual
que siempre). **Si agregas una pantalla nueva**, agrégala también a esa
regla de `base.css` o quedará con tamaño `auto` (probablemente colapsado
a 0 de alto).

### 4.2. El avatar 3D: cómo se redimensiona

`src/ThreeJS/Scene.js` ya NO mide contra `window.innerWidth/innerHeight`
— mide contra **el contenedor real** (`.three`) con un `ResizeObserver`:

```js
const resizeObserver = new ResizeObserver((entries) => {
  const { width, height } = entries[0].contentRect;
  if (width <= 0 || height <= 0) return;
  renderer.setSize(width, height);
  applyCameraFraming(width / height);
});
resizeObserver.observe(container);
```

Esto reacciona igual a un cambio de breakpoint que a que el contenido de
la columna izquierda cambie de alto — no hace falta un listener de
`window.resize` aparte (de hecho, ya no existe; si lo vuelves a agregar
vas a tener dos fuentes de verdad peleándose).

**Encuadre de cámara entre aspect ratios muy distintos**: en vez de un
solo valor fijo de zoom/posición (que solo se veía bien a pantalla
completa), hay 2 "anclas" calibradas a ojo en `Scene.js`:

```js
const FRAME_NARROW = { aspect: 0.3, zoom: 0.16, posX: -0.35, posY: 1.5, posZ: 3 };
const FRAME_WIDE   = { aspect: 1.2, zoom: 0.34, posX: -0.6,  posY: 1.45, posZ: 3 };
```

`applyCameraFraming(aspect)` interpola linealmente entre estas dos según
el aspect ratio REAL del contenedor en cada resize — así no hay "saltos"
visuales al cruzar el breakpoint de grid, y cualquier tamaño intermedio
de columna se ve razonable sin necesidad de una tercera ancla.

**Si cambias el modelo 3D** (otro `.glb`, otras proporciones):
1. Cambia la ruta en `loadModel("/models/tu-modelo.glb")` (`Scene.js`).
2. Ajusta `model.scale`/`model.position` (mismo bloque) a ojo.
3. Re-calibra `FRAME_NARROW`/`FRAME_WIDE` viendo el resultado en una
   ventana angosta (móvil, <700px) y una ancha (desktop, ≥700px) — usa
   las herramientas de devtools para simular distintos tamaños de
   ventana, o cambia el tamaño real de la ventana del navegador.
4. **Animaciones**: igual que antes, `src/ThreeJS/AnimController.js`
   tiene `IDLE_INDICES`/`TALK_INDICES` con los índices de clips que
   sirven del GLB (verifica los índices reales en
   https://gltf-viewer.donmccurdy.com/, restando 1 al número mostrado en
   el visor).

## 5. Chat persistente

`src/recorder.js` mantiene dos referencias a las burbujas del turno EN
CURSO (`currentUserBubble`, `currentAiBubble`). Mientras se reconoce voz
o llega una respuesta en streaming, esa burbuja se actualiza EN EL SITIO
(`bubble.querySelector("p").textContent = ...`). Al empezar un turno
nuevo (`startRecognition()`, o un nuevo click en "Enviar"), esas
referencias se reinician a `null` — la siguiente burbuja se agrega al
final de `#messageLabel` con `appendChild` en vez de reemplazar el
contenido.

- **Persistencia**: la conversación completa queda visible mientras la
  página no se recargue.
- **Limpiar todo**: el botón "Nuevo chat" (`#new`, wired en `src/ui.ts`)
  hace `window.location.reload()` — reinicio completo (UI + historial
  que mantiene el LLM en `messageHistory`, ver `src/Ollama.ts`).
- **Borrar el mensaje actual sin enviarlo**: el botón "borrar"
  (`#clearBtn`) dispara el evento `recorder:clear`, que solo quita la
  burbuja del turno en curso (no el historial) — ver el listener en
  `recorder.js`.

`src/CSS/chat.css`: `.cajaT` tiene `flex: 0 1 auto; min-height: 220px;
max-height: 60%` — arranca compacta (solo lo necesario para el
micrófono) y crece con el contenido real hasta el 60% de su columna,
momento en el que `.Text` (el contenedor interno) empieza a hacer scroll
(`overflow-y: auto`).

## 6. Tutorial guiado (intro.js)

El tutorial es una **máquina de estados dirigida por eventos reales** de
la app — nunca por clicks de "Siguiente". intro.js (`src/tutorial.js`)
solo calcula la posición/overlay/spotlight de cada paso; nunca decide
cuándo avanzar.

```
STATES.WAIT_MIC_START  → step 0 (resalta #micIcon)
STATES.WAIT_MIC_STOP   → step 1 (resalta #micIcon, otro texto)
STATES.WAIT_TRANSCRIPT → step 2 (resalta #micIcon, "Procesando...")
STATES.CHOOSE          → step 3 (resalta #sendBtn)
STATES.WAIT_AI_RESPONSE→ step 4 (resalta #micIcon, ahora como botón cancelar)
STATES.END             → step 5 (resalta #new)
```

La tabla `STATE_TO_INDEX` mapea cada estado al índice (0-based) del
array que devuelve `buildSteps()`. El avance real lo siguen disparando
los mismos eventos de siempre (`recorder:state`, `iaspeech:ended`, clicks
reales en enviar/borrar) — ver `onRecorderState`/`onClearClick`/
`onSendClick`/`onIaSpeechEnded`.

**Para cambiar el texto de un paso en caliente** (p. ej. agregar una
pista después de N segundos), usa el helper `refreshStep`:

```js
refreshStep(STATES.WAIT_AI_RESPONSE, { intro: "<strong>Nuevo texto</strong>" });
```

Esto reconstruye el array de steps (`introInstance.setOptions({steps})`)
y, si ese es el paso activo, fuerza un refresco visual
(`introInstance.goToStep(idx + 1)` — la API de intro.js es 1-indexada,
ojo con el +1).

**Para AGREGAR un paso nuevo**: agrega una entrada a `buildSteps()`,
añade su estado a `STATES`/`STATE_TO_INDEX`, y dispara `goToState(...)`
desde donde corresponda en la máquina de estados.

**Gotchas de CSS aprendidos al integrar intro.js** (ver comentarios en
`src/CSS/tutorial.css`):
- `.introjs-helperLayer` y `.introjs-overlay` tienen `pointer-events:
  none !important` a propósito. Sin esto, el usuario NO puede hacer
  click en el elemento real resaltado (mic/enviar) porque esas capas se
  lo roban — un bug fácil de reintroducir si se "limpia" ese CSS sin
  saber por qué está ahí. El control de qué se puede tocar durante el
  tutorial lo maneja `lockUI()`/`unlockUI()` en `tutorial.js`, no el
  overlay de intro.js.
- `#infoButton`/`#infoModal` tienen z-index `100000001`/`100000000` —
  por encima de TODAS las capas de intro.js (su z-index más alto es
  `100000000`, el `.introjs-tooltipReferenceLayer`) — para que el botón
  de info se pueda abrir incluso durante el tutorial.
- El botón "✕" (skip) de intro.js no tiene una opción dedicada para
  desactivarlo (`showButtons` solo cubre Next/Prev/Done) — se oculta con
  `.introjs-skipbutton { display: none !important; }`.

`src/tooltips.js` (tooltips contextuales tipo "Grabar"/"Enviar" que se
muestran la primera vez que se usa cada botón en el chat normal, FUERA
del tutorial) es un sistema independiente y no se tocó en esta
migración — sigue intacto.

## 7. RAG / embeddings — contenido real de la universidad

`src/Json/Blogs.ts` (`blog5`) es el texto fuente; `src/Parametros.ts`
(system prompt) tiene la versión completa/sin recortar de la misma
información (historia, facultades, sedes, **proceso de admisión y
contacto oficial**). Ambos deben mantenerse alineados si cambias el
contenido — igual que con `configIA.json` (sección 3).

**Límite importante**: el modelo de embeddings (`nomic-embed-text-v2-moe`,
`LLM/nomic.bat`) tiene un contexto máximo de **512 tokens**. Si
`blog5` crece más allá de eso, `embeddingInformation()` falla con un
error 400 ("input is larger than the max context size"). Mantén el
texto conciso o divide el contenido en varias entradas más cortas si
necesitas más volumen (ver siguiente sección).

### Cómo regenerar los embeddings tras cambiar Blogs.ts

1. Arranca el servidor de embeddings: `LLM/nomic.bat` (puerto 8082).
2. Arranca el frontend: `npm run dev`.
3. Abre la consola del navegador y ejecuta:
   ```js
   await window.embeddingInformation()
   ```
4. Copia el JSON que imprime ("Embedding generado: {...}") y reemplaza
   la entrada del array en `src/DataLoader.ts` (formato: `{ texto,
   embedding, modelo, fecha }`).

Si `DataLoader.ts` queda vacío (`embeddingData = []`), el chat sigue
funcionando igual — solo responde con el system prompt, sin contexto RAG
adicional (ver el `try/catch` en `obtenerContextoRelevante`,
`src/Ollama.ts`).

## 8.5. Selector de voz: local (Vosk) vs navegador (Chrome/Edge)

Implementado como un campo más del panel de configuración
(`config.html` → sección "Parámetros del modelo" → "Reconocimiento de
voz del navegador"):

- **Desactivado (default)**: STT 100% local vía WebSocket a
  `Python/stt_server.py` (Vosk) — funciona sin internet, pero puede ser
  lento en PCs sin GPU/CPU potente.
- **Activado**: usa la Web Speech API del propio navegador
  (`window.SpeechRecognition`/`webkitSpeechRecognition`) — mucho más
  rápido, pero necesita internet y solo funciona bien en Chrome/Edge (no
  Firefox).

El campo (`use_browser_speech: boolean`) vive en `configIA.json` igual
que el resto de la config. `src/recorder.js` lee
`getAIConfig().use_browser_speech` (función de `src/Ollama.ts`) al
iniciar cada grabación y bifurca a `startRecognitionBrowser()` o al
flujo local de siempre — ambos caminos llaman a las mismas funciones de
renderizado (`renderTranscriptBubble`, `handleSttPartial`,
`handleSttFinal`) y emiten los mismos eventos (`recorder:state`), así
que el resto de la app (tutorial, botón enviar, etc.) no nota la
diferencia.

## 9. Pendientes conocidos (fuera del alcance de este ciclo)

- **Direcciones exactas de cada sede**: se documentaron las sedes por
  nombre (Macarena, Aduanilla de Paiba, etc.) pero no se verificó la
  dirección postal exacta de cada una más allá de la ya existente
  (Carrera 8 con Calle 40 para Ingeniería). Si se necesita precisión
  total, conviene revisar `udistrital.edu.co/nuestra-universidad/campus`.
- **Code-splitting del bundle**: `vite build` advierte que el chunk
  principal supera 500kB (Three.js + OpenAI SDK + intro.js). No afecta
  funcionalidad, pero si se quiere optimizar el tiempo de carga inicial,
  candidatos para `import()` dinámico: el panel de tutorial (intro.js) y
  el cliente de embeddings (solo se usa si hay RAG).
