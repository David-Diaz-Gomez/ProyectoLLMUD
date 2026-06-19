// recorder.js
import { sendMensajeIANormal, StopSendMensaje, getAIConfig } from "./Ollama";
import { stopSpeech, isIASpeaking } from "./speak";
import { PlayIdel } from "./ThreeJS/AnimController";
import { showTooltip, hideAllTooltips} from "./tooltips.js";
import {
  DEFAULT_SAMPLE_RATE,
  DEFAULT_PROCESSOR_SIZE,
  floatToPcm16,
  encodeWav,
} from "./recorder/audio.js";
import { createSttSocket } from "./recorder/sttSocket.js";
let firstMic = true,
  firstStop = true,
  firstCancel = true,
  firstSend    = true,
    firstNewChat = true;

const STT_PORT = 5000;
const MAX_OFFLINE_SECONDS = 120;
const MAX_PCM_SAMPLES = DEFAULT_SAMPLE_RATE * MAX_OFFLINE_SECONDS;
// ——————————————————————————————————————————————————————————————————————————
// Variables globales y estados
// ——————————————————————————————————————————————————————————————————————————
let audioContext = null;
let mediaStream = null;
let processor = null;
let pcmChunks = [];
let pcmSampleCount = 0;
let finalTranscript = "";
let partialTranscript = "";
let sttSocket = null;
let browserRecognition = null; // instancia de SpeechRecognition del navegador (modo "use_browser_speech")
let isRecognizing = false;
let avisador = false;
let isIAThinking = false;
let isIAResponding = false;
let iaQuestionCount = 0; // NUEVA VARIABLE: Contador de preguntas de IA

// La conversación persiste en #messageLabel turno tras turno (solo se
// borra del todo con "Nuevo chat", ver ui.ts). Estas dos burbujas son las
// del turno EN CURSO: se actualizan en el sitio mientras se reconoce voz
// o llega la respuesta en streaming; al empezar un turno nuevo se
// reinician a null para que la siguiente burbuja se agregue al final en
// vez de reemplazar el historial.
let currentUserBubble = null;
let currentAiBubble = null;

// ——————————————————————————————————————————————————————————————————————————
// Referencias al DOM
// ——————————————————————————————————————————————————————————————————————————
const micIcon = document.getElementById("micIcon");
const sendButton = document.getElementById("sendBtn");
const envCont = document.getElementById("envCont");
const messageLabel = document.getElementById("messageLabel");
// NUEVAS REFERENCIAS DOM (aunque no se usan directamente en este script para la animación, se mantienen)
const supDialog = document.getElementById("supDialog"); // Referencia al h2
const cajaD = document.querySelector(".cajaD"); // Referencia al div.cajaD
const cajaT = document.querySelector(".cajaT"); // Referencia al div.cajaT

// --- Listener para el evento de voz finalizada naturalmente ---
window.addEventListener("iaspeech:ended", () => {
  console.log("La IA terminó de hablar de forma natural, reiniciando estado.");
  if (isIAResponding && !isIASpeaking) {
    resetAfterIA();
  }
});

// --- Listener para que el tutorial pueda limpiar la transcripción actual ---
// Solo descarta la burbuja del mensaje EN CURSO (aún no enviado), no el
// historial de la conversación — para borrar todo existe "Nuevo chat".
window.addEventListener("recorder:clear", () => {
  finalTranscript = "";
  partialTranscript = "";
  if (currentUserBubble && currentUserBubble.parentNode) {
    currentUserBubble.remove();
  }
  currentUserBubble = null;
  updateSendButtonState();
});

function emitRecorderState() {
  window.dispatchEvent(new CustomEvent("recorder:state", {
    detail: {
      isRecognizing,
      hasTranscript: finalTranscript.trim() !== "",
      isIAThinking,
      isIAResponding,
    },
  }));
}

function resetPcmBuffer() {
  pcmChunks = [];
  pcmSampleCount = 0;
}

function pushPcmChunk(chunk) {
  pcmChunks.push(chunk);
  pcmSampleCount += chunk.length;
  while (pcmSampleCount > MAX_PCM_SAMPLES && pcmChunks.length > 0) {
    const removed = pcmChunks.shift();
    pcmSampleCount -= removed.length;
  }
}

function stopAudioCapture() {
  if (processor) processor.disconnect();
  if (mediaStream) mediaStream.getTracks().forEach(track => track.stop());
  if (audioContext) audioContext.close();
}

function buildSttWsUrl() {
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const host = window.location.hostname || "127.0.0.1";
  return `${protocol}://${host}:${STT_PORT}/stt`;
}

// IMPORTANTE: no usar una ruta relativa ("/transcribe") acá. En `npm run dev`
// funciona porque Vite la redirige a 127.0.0.1:5000 (ver server.proxy en
// vite.config.js), pero esa redirección NO existe cuando se sirve el build
// de producción (dist/ con otro servidor estático) — la ruta relativa
// resolvería contra ESE servidor, que no tiene `/transcribe`, y falla en
// silencio (por eso el primer intento de voz parecía no funcionar nunca
// solo en producción).
function buildSttHttpUrl(path) {
  const protocol = window.location.protocol === "https:" ? "https" : "http";
  const host = window.location.hostname || "127.0.0.1";
  return `${protocol}://${host}:${STT_PORT}${path}`;
}

function renderTranscriptBubble(text, className) {
  if (!text) return;
  if (currentUserBubble && currentUserBubble.parentNode) {
    const p = currentUserBubble.querySelector("p");
    p.className = className;
    p.textContent = text;
    return;
  }
  const bubble = document.createElement("div");
  bubble.className = "messageBubble";
  const p = document.createElement("p");
  p.className = className;
  p.textContent = text;
  bubble.appendChild(p);
  messageLabel.appendChild(bubble);
  currentUserBubble = bubble;
}

function updateStreamingTranscript() {
  const combined = [finalTranscript, partialTranscript].filter(Boolean).join(" ").trim();
  if (combined) {
    renderTranscriptBubble(combined, "interim");
  }
}

function appendFinalSegment(text) {
  if (!text) return;
  finalTranscript = finalTranscript ? `${finalTranscript} ${text}` : text;
}

function handleSttPartial(text) {
  partialTranscript = (text || "").trim();
  if (partialTranscript) {
    updateStreamingTranscript();
  }
}

function handleSttFinal(text) {
  // El "final" en tiempo real llegó a tiempo: cancelar el timeout de
  // seguridad para no disparar también el fallback offline por las dudas.
  if (sttFinalTimeout) {
    clearTimeout(sttFinalTimeout);
    sttFinalTimeout = null;
  }
  const cleanText = (text || "").trim();
  if (cleanText) {
    appendFinalSegment(cleanText);
  }
  partialTranscript = "";
  if (finalTranscript) {
    renderTranscriptBubble(finalTranscript, "final");
    envCont.style.display = "flex";
  }
  if (!isRecognizing) {
    updateSendButtonState();
  }
}

function handleSttError(message) {
  console.error("Error STT en tiempo real:", message);
  renderTranscriptBubble("Error STT en tiempo real.", "interim");
}

// ——————————————————————————————————————————————————————————————————————————
// Modo "use_browser_speech" (panel de config): usa el motor de voz del
// propio navegador (Web Speech API) en vez del STT local — más rápido pero
// necesita internet y solo funciona bien en Chrome/Edge. Emite las MISMAS
// burbujas/eventos que el modo local para que el resto de la app (tutorial,
// botón enviar, etc.) no note la diferencia.
// ——————————————————————————————————————————————————————————————————————————
function isBrowserSpeechMode() {
  try {
    return !!getAIConfig().use_browser_speech;
  } catch {
    return false;
  }
}

function startRecognitionBrowser() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    console.error("SpeechRecognition no está disponible en este navegador.");
    alert("El reconocimiento de voz del navegador no está disponible aquí. Desactiva esa opción en el panel de configuración para usar el STT local.");
    resetAfterIA();
    return;
  }

  renderTranscriptBubble("Grabando audio... (Habla ahora)", "interim");

  browserRecognition = new SpeechRec();
  browserRecognition.lang = "es-ES";
  browserRecognition.continuous = true;
  browserRecognition.interimResults = true;

  browserRecognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const text = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        appendFinalSegment(text.trim());
      } else {
        interim += text;
      }
    }
    handleSttPartial(interim);
    if (finalTranscript && !interim.trim()) {
      renderTranscriptBubble(finalTranscript, "final");
    }
  };

  browserRecognition.onerror = (event) => {
    handleSttError(event.error);
  };

  browserRecognition.start();
  isRecognizing = true;
  updateSendButtonState();
  emitRecorderState();
}

function stopRecognitionBrowser() {
  isRecognizing = false;
  emitRecorderState();
  if (browserRecognition) {
    browserRecognition.onresult = null;
    browserRecognition.onerror = null;
    browserRecognition.stop();
    browserRecognition = null;
  }
  if (finalTranscript) {
    renderTranscriptBubble(finalTranscript, "final");
  }
  updateSendButtonState();
}

// ——————————————————————————————————————————————————————————————————————————
// startRecognition: abre SpeechRecognition y muestra burbujas de dictado
// ——————————————————————————————————————————————————————————————————————————
function startRecognition() {
  if (isIASpeaking) {
    console.log("IA estaba hablando, pero el usuario inició el reconocimiento. Cancelando voz de IA.");
    const valor = Math.floor(Math.random() * 2) + 1;
    PlayIdel();
    stopSpeech();
  }

  avisador = false;
  finalTranscript = "";
  partialTranscript = "";
  currentUserBubble = null; // turno nuevo: la próxima burbuja se agrega al final, no reemplaza la anterior

  if (isBrowserSpeechMode()) {
    startRecognitionBrowser();
    return;
  }

  if (sttSocket && sttSocket.hasError()) {
    sttSocket.close();
    sttSocket = null;
  }
  resetPcmBuffer();
  renderTranscriptBubble("Grabando audio... (Habla ahora)", "interim");

  navigator.mediaDevices.getUserMedia({ audio: true })
    .then(stream => {
      mediaStream = stream;
      audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: DEFAULT_SAMPLE_RATE });
      const source = audioContext.createMediaStreamSource(stream);
      processor = audioContext.createScriptProcessor(DEFAULT_PROCESSOR_SIZE, 1, 1);

      if (!sttSocket || !sttSocket.isReady()) {
        sttSocket = createSttSocket({
          url: buildSttWsUrl(),
          onPartial: handleSttPartial,
          onFinal: handleSttFinal,
          onError: handleSttError,
        });
        sttSocket.connect();
      }

      processor.onaudioprocess = (e) => {
        const inputData = e.inputBuffer.getChannelData(0);
        const pcm16 = floatToPcm16(inputData);
        pushPcmChunk(pcm16);
        if (sttSocket && sttSocket.isReady()) {
          sttSocket.sendPcm(pcm16.buffer);
        }
      };
      
      source.connect(processor);
      processor.connect(audioContext.destination);
      
      isRecognizing = true;
      updateSendButtonState();
      emitRecorderState();
      console.log("Grabación iniciada");
    })
    .catch(e => {
      console.error("Error al acceder al micrófono:", e);
      alert("No se pudo acceder al micrófono para grabación offline.");
      resetAfterIA();
    });
}

// ——————————————————————————————————————————————————————————————————————————
// stopRecognition: envia el audio offline
// ——————————————————————————————————————————————————————————————————————————
// Si el servidor STT en tiempo real no contesta con un "final" dentro de
// este margen (cold start, server ocupado, etc.), no nos quedamos
// colgados para siempre: caemos al fallback offline igual.
const STT_FINAL_TIMEOUT_MS = 4000;
let sttFinalTimeout = null;

async function stopRecognition() {
  if (!isRecognizing) return;

  if (isBrowserSpeechMode()) {
    stopRecognitionBrowser();
    return;
  }

  isRecognizing = false;
  emitRecorderState();
  stopAudioCapture();

  if (sttSocket && sttSocket.end()) {
    // El server tiene el WS abierto y le pedimos el "final" — espera con
    // un timeout de seguridad en vez de quedar a la espera para siempre.
    renderTranscriptBubble("Procesando tu mensaje...", "interim");
    sttFinalTimeout = setTimeout(() => {
      sttFinalTimeout = null;
      console.warn("Timeout esperando 'final' del STT en tiempo real, usando fallback offline.");
      if (sttSocket) {
        sttSocket.close();
        sttSocket = null;
      }
      runOfflineFallback();
    }, STT_FINAL_TIMEOUT_MS);
    return;
  }

  if (sttSocket) {
    sttSocket.close();
    sttSocket = null;
  }

  await runOfflineFallback();
}

async function runOfflineFallback() {
  renderTranscriptBubble("Procesando voz (Offline)...", "interim");

  let length = pcmChunks.reduce((acc, chunk) => acc + chunk.length, 0);
  let pcmData = new Int16Array(length);
  let offset = 0;
  for (let chunk of pcmChunks) {
    pcmData.set(chunk, offset);
    offset += chunk.length;
  }
  let wavBlob = encodeWav(pcmData, DEFAULT_SAMPLE_RATE);

  const formData = new FormData();
  formData.append('audio', wavBlob, 'audio.wav');

  try {
    const res = await fetch(buildSttHttpUrl('/transcribe'), { method: 'POST', body: formData });
    const data = await res.json();
    finalTranscript = data.text;

    if (finalTranscript && finalTranscript.trim() !== "") {
      renderTranscriptBubble(finalTranscript, "final");
      envCont.style.display = "flex";
    }
    updateSendButtonState();
  } catch (e) {
    console.error("Error STT offline:", e);
    renderTranscriptBubble("Error al procesar offline.", "interim");
    resetAfterIA();
  }
}

// ——————————————————————————————————————————————————————————————————————————
// updateSendButtonState: habilita/deshabilita “Enviar” si no hay texto
// ——————————————————————————————————————————————————————————————————————————
function updateSendButtonState() {
  if (isRecognizing) {
    sendButton.disabled = true;
    envCont.style.display = "none";
    emitRecorderState();
    return;
  }
  if (avisador == true) {
    envCont.style.display = "none";
  } else {
    sendButton.disabled = finalTranscript.trim() === "";
    if (!isIAThinking && !isIAResponding && finalTranscript.trim() !== "") {
      envCont.style.display = "flex";
      if (firstSend) {
        showTooltip(sendButton, 'Enviar', 'bottom');
        firstSend = false;
      }
    } else {
      envCont.style.display = "none";
    }
  }
  emitRecorderState();
}

// ——————————————————————————————————————————————————————————————————————————
// toggleRecognition: maneja los 2 estados del micrófono:
// 1) idle -> startRecognition
// 2) listening -> stopRecognition
// 3) thinking/responding -> CANCELAR IA
// ——————————————————————————————————————————————————————————————————————————
function toggleRecognition() {
  // Si la IA está pensando o respondiendo, este clic SIEMPRE CANCELA LA INTERACCIÓN
  if (isIAThinking || isIAResponding) {
    console.log("Usuario cancela interacción con IA por completo."); // Forzar la cancelación de cualquier síntesis de voz en curso o en cola
    stopSpeech(); // Limpiar las burbujas de la IA inmediatamente // Restablecer todo el estado de la IA
    //     messageLabel.innerHTML = "";
    resetAfterIA();
    return; // Terminar la función aquí, ya se ha manejado la cancelación
  }

  if (!isRecognizing) {
    micIcon.src = "stopR.gif";
    startRecognition();
    if (firstStop) {
      showTooltip(micIcon, "Escuchando", 'bottom');
      firstStop = false;
    }
    envCont.style.display = "none";
    return;
  }

  stopRecognition();
  micIcon.src = "micro.gif";
  if (firstMic) {
    showTooltip(micIcon, 'Grabar', 'down');
    firstMic = false;
  }
}

// ——————————————————————————————————————————————————————————————————————————
// EventListeners iniciales
// ——————————————————————————————————————————————————————————————————————————
micIcon.addEventListener("click", toggleRecognition);
micIcon.addEventListener(
  "touchend",
  (e) => {
    e.preventDefault();
    toggleRecognition();
  },
  { passive: false }
);

// ——————————————————————————————————————————————————————————————————————————
// sendButton 'click': LLAMA A IA
// ——————————————————————————————————————————————————————————————————————————
sendButton.addEventListener("click", () => {
  hideAllTooltips();
  if (finalTranscript.trim() === "") return;
  console.log(`Texto enviado:`, finalTranscript);
  const userText = finalTranscript.trim();
  envCont.style.display = "none"; // IA pensando

  isIAThinking = true;
  micIcon.src = "cancelR.gif"; // Micrófono con "X" de cancelar // Mostrar ícono “pensar.gif”
  currentAiBubble = null; // turno nuevo: la respuesta se agrega al final, no reemplaza el historial

  if (firstCancel) {
    showTooltip(micIcon, 'Cancelar pregunta', 'bottom');
    firstCancel = false;
  }
  const thinkingWrapper = document.createElement("div");
  thinkingWrapper.style.width = "90%";
  thinkingWrapper.style.display = "flex";
  thinkingWrapper.style.justifyContent = "flex-end";
  const thinkImg = document.createElement("img");
  thinkImg.src = "Think.gif";
  thinkImg.alt = "IA Pensando...";
  thinkImg.style.width = "5rem";
  thinkImg.style.height = "5rem";
  thinkImg.style.objectFit = "contain";
  thinkingWrapper.appendChild(thinkImg);
  messageLabel.appendChild(thinkingWrapper); // Invocar IA con streaming y pasar callbacks para UI

  sendMensajeIANormal(
    userText,
    (chunk) => {
      if (isIAThinking) {
        isIAThinking = false;
        isIAResponding = true;
        thinkingWrapper.remove(); // solo el spinner, el historial de la conversación se mantiene
      }
      if (!currentAiBubble) {
        currentAiBubble = document.createElement("div");
        currentAiBubble.className = "messageIA";
        const p = document.createElement("p");
        p.innerHTML = chunk;
        currentAiBubble.appendChild(p);
        messageLabel.appendChild(currentAiBubble);
      } else {
        const p = currentAiBubble.querySelector("p");
        p.innerHTML = chunk;
      }
    },
    () => {
      // Callback cuando la IA termina de responder (ya sea texto o voz)
      avisador = true;
      iaQuestionCount++; // Incrementa el contador de preguntas de IA
      checkAndShowNewChatButton(); // Llama a la función para verificar el botón // Aquí no llamamos a resetAfterIA() directamente. // El evento 'iaspeech:ended' (desde speak.ts) se encargará de resetear // cuando la voz termine su reproducción natural.
    },
    () => {
      // IA cancelada o error
      thinkingWrapper.remove();
      avisador = true;
      resetAfterIA(); // Si hay un error, reseteamos manualmente.
    }
  );
});

// ——————————————————————————————————————————————————————————————————————————
// Función auxiliar: resetAfterIA()
//   Restaurar estado micrófono y banderas IA cuando la IA finaliza o se cancela
// ——————————————————————————————————————————————————————————————————————————
function resetAfterIA() {
  // IMPORTANTE: NO LLAMAR stopSpeech() AQUÍ.
  // La cancelación explícita la maneja toggleRecognition().
  isIAThinking = false;
  isIAResponding = false;
  micIcon.src = "micro.gif"; // Volver al icono de micrófono normal
  micIcon.style.marginLeft = "auto";
  //   finalTranscript = ""; // También limpia el finalTranscript al resetear
  envCont.style.display = "none";
  PlayIdel();
  StopSendMensaje();
  updateSendButtonState();
}

// ——————————————————————————————————————————————————————————————————————————
// NUEVA FUNCIÓN: checkAndShowNewChatButton()
//   Verifica el contador de preguntas de IA y muestra el botón si es necesario
// ——————————————————————————————————————————————————————————————————————————
function checkAndShowNewChatButton() {
  if (iaQuestionCount >= 3) {
    let newChatButton = document.getElementById("newChatButton");
    if (!newChatButton) {
      // Si el botón no existe, lo creamos
      newChatButton = document.createElement("img");
      newChatButton.id = "newChatButton";
      newChatButton.src = "nuevoC.png";
      newChatButton.alt = "Nuevo Chat"; // Estilos CSS para posicionamiento
      newChatButton.style.position = "absolute";
      newChatButton.style.top = "6.7vh";
      newChatButton.style.right = "7vw";
      newChatButton.style.width = "auto"; // O un tamaño fijo si lo prefieres
      newChatButton.style.height = "3vh"; // Ajusta el tamaño del botón
      newChatButton.style.cursor = "pointer"; // Indica que es clickeable
      newChatButton.style.zIndex = "1000"; // Asegura que esté por encima de otros elementos
      newChatButton.style.display = "block"; // Asegúrate de que esté visible // Event Listener para recargar la página

      newChatButton.addEventListener("click", () => {
        location.reload(); // Recarga la página
      });

      document.body.appendChild(newChatButton); // Añade el botón al body
      console.log("Botón 'Nuevo Chat' creado y mostrado.");
    } else {
      newChatButton.style.display = "block"; // Si ya existe, asegúrate de que esté visible
      console.log("Botón 'Nuevo Chat' mostrado.");
    }
    if (firstNewChat) {
    showTooltip(newChatButton, 'Nuevo chat', 'bottom');
    firstNewChat = false;
  }
  }
}
