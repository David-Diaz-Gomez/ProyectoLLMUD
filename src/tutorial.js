// src/tutorial.js
//
// El tutorial es una máquina de estados dirigida por eventos REALES de la
// app (recorder:state, iaspeech:ended, clicks reales en enviar/borrar) — no
// por botones "Siguiente" de ningún tour genérico. intro.js solo se encarga
// de CÓMO se ve el resaltado/tooltip (calcula posición vía
// getBoundingClientRect internamente, dibuja el overlay/spotlight); nunca
// decide cuándo avanzar. Por eso sus botones nativos están apagados
// (showButtons:false) y cada paso apunta a un elemento REAL del chat
// (micIcon/sendBtn/new) que sigue siendo 100% funcional durante el tour —
// no hay una tarjeta sintética paralela como en la versión anterior.
import introJs from "intro.js";
import "intro.js/introjs.css";

import { hideAllTooltips, showPersistentTooltip } from "./tooltips.js";

// --- Referencias a elementos del DOM ---
const cajaD = document.querySelector(".cajaD");
const micIcon = document.getElementById("micIcon");
const envCont = document.getElementById("envCont");
const sendBtn = document.getElementById("sendBtn");
const clearBtn = document.getElementById("clearBtn");
const otherNewButton = document.getElementById("new");

// Botón "Siguiente" del paso final. Se crea UNA sola vez, oculto, igual que
// el resto de elementos reales — si en cambio se crea recién al entrar a
// STATES.END (después de que intro.js ya arrancó con sus pasos), intro.js
// no lo toma como elemento real del paso (cae a su placeholder interno
// ".introjsFloatingElement" en vez de resaltarlo), porque sus _introItems
// ya quedaron resueltos desde el primer start().
const seguirBtn = document.createElement("img");
seguirBtn.src = "next.png";
seguirBtn.alt = "Continuar";
seguirBtn.className = "tutorial-seguir-btn";
seguirBtn.style.display = "none";
document.body.appendChild(seguirBtn);

const CLEAR_BTN_DEFAULT_SRC = "borrar.png";

// --- Estados del tutorial interactivo ---
const STATES = {
  WAIT_MIC_START: "WAIT_MIC_START",
  WAIT_MIC_STOP: "WAIT_MIC_STOP",
  WAIT_TRANSCRIPT: "WAIT_TRANSCRIPT",
  CHOOSE: "CHOOSE",
  WAIT_AI_RESPONSE: "WAIT_AI_RESPONSE",
  END: "END",
};

// Índice (0-based) del paso de intro.js que corresponde a cada estado.
const STATE_TO_INDEX = {
  [STATES.WAIT_MIC_START]: 0,
  [STATES.WAIT_MIC_STOP]: 1,
  [STATES.WAIT_TRANSCRIPT]: 2,
  [STATES.CHOOSE]: 3,
  [STATES.WAIT_AI_RESPONSE]: 4,
  [STATES.END]: 5,
};

let tutorialActive = false;
let currentState = null;
let introInstance = null;
let introSteps = [];
let transcriptTimeout = null;

// El backend (TTS/LLM) puede responder/fallar casi instantáneamente, lo que
// dispararía 'iaspeech:ended' antes de que la persona llegue a ver el paso
// de WAIT_AI_RESPONSE. Forzamos un tiempo mínimo en pantalla antes de
// permitir el paso a END.
const AI_RESPONSE_MIN_DISPLAY_MS = 4000;
let aiResponseMinDisplayTimeout = null;
let aiResponseReadyForEnd = false;
let aiResponseEndPending = false;

// Elementos cuyo acceso se bloquea/desbloquea según el estado del tutorial
// (infoButton queda fuera: debe poder abrirse en cualquier momento, incluso
// durante el tutorial — su z-index lo deja por encima del overlay de
// intro.js, ver modal.css).
const lockableElements = [otherNewButton, cajaD, envCont, clearBtn].filter(Boolean);

function lockUI(exceptions = []) {
  lockableElements.forEach((el) => {
    el.style.pointerEvents = exceptions.includes(el) ? "auto" : "none";
  });
}

function unlockUI() {
  lockableElements.forEach((el) => {
    el.style.pointerEvents = "auto";
  });
}

// --- Contenido de cada paso (el elemento real que se resalta + el texto) ---
function buildSteps() {
  return [
    {
      element: micIcon,
      position: "top",
      intro: `<strong>Paso 1 · Activar micrófono</strong><br>Pulsa el botón una vez para que <strong>Caldas</strong> te escuche.`,
    },
    {
      element: micIcon,
      position: "top",
      intro: `<strong>Paso 2 · Hablar</strong><br>Cuando termines de hablar, pulsa el botón para pausar. Prueba decir:<br><em>"Caldas, ¿qué facultades tiene la Universidad Distrital?"</em>`,
    },
    {
      element: micIcon,
      position: "top",
      intro: `Procesando tu mensaje...`,
    },
    {
      element: sendBtn,
      position: "top",
      intro: `<strong>Paso 3 · Enviar</strong><br>Revisa tu mensaje en el chat y pulsa <strong>enviar</strong>. Si quieres corregirlo, usa el botón de borrar.`,
    },
    {
      element: micIcon,
      position: "top",
      intro: `<strong>¡Y listo!</strong><br>Caldas te está respondiendo. Puedes esperar a que termine de hablar, o pulsar este botón para <strong>cancelar</strong> y volver a grabar.`,
    },
    {
      element: seguirBtn,
      position: "top",
      intro: `Para terminar, di <strong>"Adiós Caldas"</strong>, <strong>"Gracias"</strong> o <strong>"Finalizar"</strong>.<br>O pulsa <strong>Siguiente</strong> para seguir usando el chat.`,
    },
  ];
}

// Recalcula posición de overlay/tooltip un frame después de navegar. Es
// necesario porque el elemento real de un paso (p.ej. #sendBtn) a veces
// recién se vuelve visible (display:none -> flex) en el MISMO instante en
// que se navega a su paso — si intro.js mide el elemento antes de que el
// navegador termine ese reflow, el resaltado calcula mal su posición (se
// ve "en una esquina" en vez de sobre el botón). Forzar un refresh() en el
// siguiente frame garantiza que el elemento ya esté en su posición final.
function ensureCorrectPosition() {
  requestAnimationFrame(() => {
    if (introInstance) introInstance.refresh();
  });
}

// Actualiza el texto/elemento de UN paso y, si es el paso activo, fuerza a
// intro.js a re-renderizar overlay+tooltip en el sitio (en vez de depender
// de un click de "Siguiente" que aquí no existe).
function refreshStep(stateKey, overrides) {
  const idx = STATE_TO_INDEX[stateKey];
  introSteps[idx] = { ...introSteps[idx], ...overrides };
  introInstance.setOptions({ steps: introSteps });
  if (currentState === stateKey) {
    introInstance.goToStep(idx + 1); // goToStep es 1-indexado
    ensureCorrectPosition();
  }
}

function goToState(stateKey) {
  const idx = STATE_TO_INDEX[stateKey];
  introInstance.goToStep(idx + 1);
  ensureCorrectPosition();
}

function setState(state) {
  currentState = state;
  hideAllTooltips();

  if (transcriptTimeout) {
    clearTimeout(transcriptTimeout);
    transcriptTimeout = null;
  }
  if (aiResponseMinDisplayTimeout) {
    clearTimeout(aiResponseMinDisplayTimeout);
    aiResponseMinDisplayTimeout = null;
  }
  aiResponseReadyForEnd = false;
  aiResponseEndPending = false;
  if (clearBtn) clearBtn.src = CLEAR_BTN_DEFAULT_SRC;

  // END es especial: el botón "Siguiente" debe estar VISIBLE (no
  // display:none) antes de navegar a su paso, para que intro.js calcule
  // bien su posición real al resaltarlo.
  if (state === STATES.END) {
    showSeguirButton();
  }
  goToState(state);

  switch (state) {
    case STATES.WAIT_MIC_START:
      lockUI();
      if (micIcon) micIcon.style.pointerEvents = "auto";
      break;

    case STATES.WAIT_MIC_STOP:
      break;

    case STATES.WAIT_TRANSCRIPT:
      transcriptTimeout = setTimeout(() => {
        if (currentState === STATES.WAIT_TRANSCRIPT) {
          refreshStep(STATES.WAIT_TRANSCRIPT, { intro: "No te escuché, intenta de nuevo." });
          setTimeout(() => {
            if (currentState === STATES.WAIT_TRANSCRIPT) setState(STATES.WAIT_MIC_START);
          }, 1200);
        }
      }, 1500);
      break;

    case STATES.CHOOSE:
      if (micIcon) micIcon.style.pointerEvents = "none";
      lockUI([envCont, sendBtn, clearBtn].filter(Boolean));
      if (clearBtn) clearBtn.src = "cancelR.gif";
      break;

    case STATES.WAIT_AI_RESPONSE:
      lockUI();
      // El usuario puede cancelar en cualquier momento de este paso (no solo
      // después de un tiempo) — por eso micIcon debe quedar interactivo de
      // nuevo (CHOOSE lo había dejado en pointer-events:none).
      if (micIcon) micIcon.style.pointerEvents = "auto";
      // Tiempo mínimo antes de avanzar a END
      aiResponseMinDisplayTimeout = setTimeout(() => {
        aiResponseReadyForEnd = true;
        if (aiResponseEndPending && currentState === STATES.WAIT_AI_RESPONSE) {
          goToEnd();
        }
      }, AI_RESPONSE_MIN_DISPLAY_MS);
      break;

    case STATES.END:
      lockUI();
      showPersistentTooltip(seguirBtn, "Continuar", "top");
      break;
  }
}

// Botón "Siguiente" (next.png) que el usuario pulsa para cerrar el
// tutorial — a diferencia del resto del recorrido, esta acción SÍ es un
// cierre explícito y deliberado, no un evento real del chat. El elemento
// ya existe (creado oculto al cargar el módulo, ver arriba); solo se
// muestra/oculta y se conecta su listener.
function showSeguirButton() {
  seguirBtn.style.display = "block";
  seguirBtn.addEventListener("click", endTutorial);
}

function hideSeguirButton() {
  seguirBtn.style.display = "none";
  seguirBtn.removeEventListener("click", endTutorial);
}

// --- Listeners de eventos del recorder/IA ---
function onRecorderState(e) {
  if (!tutorialActive) return;
  const { isRecognizing, hasTranscript } = e.detail || {};

  switch (currentState) {
    case STATES.WAIT_MIC_START:
      if (isRecognizing) setState(STATES.WAIT_MIC_STOP);
      break;

    case STATES.WAIT_MIC_STOP:
      if (!isRecognizing) {
        setState(hasTranscript ? STATES.CHOOSE : STATES.WAIT_TRANSCRIPT);
      }
      break;

    case STATES.WAIT_TRANSCRIPT:
      if (hasTranscript) setState(STATES.CHOOSE);
      break;
  }
}

function onClearClick() {
  if (!tutorialActive || currentState !== STATES.CHOOSE) return;
  setState(STATES.WAIT_MIC_START);
}

function onSendClick() {
  if (!tutorialActive || currentState !== STATES.CHOOSE) return;
  setState(STATES.WAIT_AI_RESPONSE);
}

// Pasa al estado END. El usuario cierra el tutorial pulsando el botón "Seguir".
function goToEnd() {
  setState(STATES.END);
}

function onIaSpeechEnded() {
  if (!tutorialActive || currentState !== STATES.WAIT_AI_RESPONSE) return;
  if (!aiResponseReadyForEnd) {
    // La IA ya "terminó" (o falló) casi de inmediato, pero el paso de
    // respuesta debe quedar visible un mínimo de tiempo. Pasamos a END en
    // cuanto se cumpla ese mínimo (ver aiResponseMinDisplayTimeout).
    aiResponseEndPending = true;
    return;
  }
  goToEnd();
}

// --- Ciclo de vida del tutorial ---
export function startTutorial() {
  if (tutorialActive) return;
  tutorialActive = true;

  if (cajaD) {
    cajaD.classList.add("tutorial-hide-caja-d");
  }

  introSteps = buildSteps();
  introInstance = introJs();
  introInstance.setOptions({
    steps: introSteps,
    showButtons: false,
    showBullets: false,
    showProgress: false,
    exitOnEsc: false,
    exitOnOverlayClick: false,
    keyboardNavigation: false,
    disableInteraction: false,
    tooltipClass: "tutorial-introjs-tooltip",
  });
  introInstance.start();

  window.addEventListener("recorder:state", onRecorderState);
  window.addEventListener("iaspeech:ended", onIaSpeechEnded);
  if (clearBtn) clearBtn.addEventListener("click", onClearClick);
  if (sendBtn) sendBtn.addEventListener("click", onSendClick);

  setState(STATES.WAIT_MIC_START);
}

function endTutorial() {
  console.log("Tutorial finalizado.");
  tutorialActive = false;
  currentState = null;

  hideAllTooltips();
  hideSeguirButton();
  if (transcriptTimeout) {
    clearTimeout(transcriptTimeout);
    transcriptTimeout = null;
  }
  if (aiResponseMinDisplayTimeout) {
    clearTimeout(aiResponseMinDisplayTimeout);
    aiResponseMinDisplayTimeout = null;
  }

  if (introInstance) {
    introInstance.exit(true);
    introInstance = null;
  }

  if (cajaD) cajaD.classList.remove("tutorial-hide-caja-d");
  unlockUI();
  if (micIcon) micIcon.style.pointerEvents = "auto";
  if (clearBtn) clearBtn.src = CLEAR_BTN_DEFAULT_SRC;

  window.removeEventListener("recorder:state", onRecorderState);
  window.removeEventListener("iaspeech:ended", onIaSpeechEnded);
  if (clearBtn) clearBtn.removeEventListener("click", onClearClick);
  if (sendBtn) sendBtn.removeEventListener("click", onSendClick);
}
