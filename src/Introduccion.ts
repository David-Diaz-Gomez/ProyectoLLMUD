import { readText } from './speak';
import { hideAllTooltips } from './tooltips.js';
import { startTutorial } from './tutorial';
import Keyboard from './keyboard.js'

// NUEVAS REFERENCIAS DOM para el formulario
const introFormContainer = document.getElementById('introFormContainer') as HTMLDivElement;
const introForm = document.getElementById('introForm') as HTMLFormElement;

// Referencias DOM existentes
const supDialog = document.getElementById("supDialog") as HTMLHeadingElement;
const cajaD = document.querySelector(".cajaD") as HTMLDivElement;
const cajaT = document.querySelector(".cajaT") as HTMLDivElement;
const transcripcion = document.getElementById("Transcripcion") as HTMLDivElement;
const micIcon = document.getElementById('micIcon') as HTMLImageElement;
const infoButton = document.getElementById('infoButton') as HTMLButtonElement;
const envCont = document.getElementById("envCont") as HTMLDivElement;

let hasAnimationRun = false; 

// Listeners para los eventos del DOM
document.addEventListener('DOMContentLoaded', () => {
  // El listener del formulario para manejar el envío
  if (introForm) {
    introForm.addEventListener('submit', handleFormSubmit);
  }

  const nameInput = document.getElementById('nameInput') as HTMLInputElement;
  const emailInput = document.getElementById('emailInput') as HTMLInputElement;
  const empresaInput = document.getElementById('empresaInput') as HTMLInputElement;
  if (nameInput) {
    nameInput.addEventListener("focus", () => {
      if (!shouldUseOnScreenKeyboard()) return;
      Keyboard.open(nameInput.value, (currentValue: string) => {
        nameInput.value = currentValue;
      });
    });
  }

  // Lógica para el input de correo electrónico
  if (emailInput) {
    emailInput.addEventListener("focus", () => {
      if (!shouldUseOnScreenKeyboard()) return;
      Keyboard.open(emailInput.value, (currentValue: string) => {
        emailInput.value = currentValue;
      });
    });
  }

  // Lógica para el input de empresa
  if (empresaInput) {
    empresaInput.addEventListener("focus", () => {
      if (!shouldUseOnScreenKeyboard()) return;
      Keyboard.open(empresaInput.value, (currentValue: string) => {
        empresaInput.value = currentValue;
      });
    });
  }
});

// El teclado en pantalla solo tiene sentido en kioskos verticales grandes
// (pantalla táctil sin teclado físico, referencia 1080x1920 — vertical y
// ancha). En celulares Y en desktop/laptop (con teclado físico) usamos el
// teclado nativo del sistema y evitamos desplegar este encima.
function shouldUseOnScreenKeyboard(): boolean {
  const isLargePortrait = window.innerHeight > window.innerWidth
    && window.innerWidth >= 1000
    && window.innerHeight >= 1600;
  return isLargePortrait;
}

// Función que se encarga de manejar el envío del formulario
async function handleFormSubmit(event: Event) {
  event.preventDefault(); // Evita que la página se recargue

  // Validación básica del formulario (opcional, pero recomendable)
  const form = event.target as HTMLFormElement;
  if (!form.checkValidity()) {
    return;
  }

  // Ocultar el formulario
  if (introFormContainer) {
    introFormContainer.style.display = 'none';
  }

  // Recoger los datos del formulario
  const nameInput = document.getElementById('nameInput') as HTMLInputElement;
  const emailInput = document.getElementById('emailInput') as HTMLInputElement;
  const empresaInput = document.getElementById('empresaInput') as HTMLInputElement;

  const datos = {
    nombre: nameInput.value,
    email: emailInput.value,
    empresa: empresaInput.value,
  };

  // Guardar los datos en el servidor local (no bloquea el flujo si falla)
  const protocol = window.location.protocol === 'https:' ? 'https' : 'http';
  const host = window.location.hostname || '127.0.0.1';
  const usuariosUrl = `${protocol}://${host}:5000/api/usuarios`;
  fetch(usuariosUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(datos),
  })
    .then((response) => {
      if (!response.ok) {
        console.warn(`El servidor STT respondió con error al guardar el usuario (${usuariosUrl}):`, response.status);
      }
    })
    .catch((error) => {
      console.warn(`No se pudo conectar con el servidor STT para guardar el usuario (${usuariosUrl}). ¿Está corriendo Python/stt_server.py?`, error);
    });

  activateNormalChat();
  startTutorial();
}

// NUEVA FUNCIÓN: Centraliza la activación del chat normal
function activateNormalChat() {
  console.log("Activando interfaz de chat normal.");

  // Ocultamos overlays si es que aún existen
  const loaderStart = document.getElementById('loaderStart');
  if (loaderStart) {
      loaderStart.style.display = 'none';
  }

  // Ahora, habilitamos los elementos del chat que se usarán
  if (transcripcion) {
    transcripcion.style.display = 'flex';
  }
  if (cajaT) {
    cajaT.style.display = 'flex';
    cajaT.style.minHeight = "240px";
  }
  if (micIcon) {
    micIcon.style.display = 'block';
    micIcon.src = 'micro.gif';
    micIcon.style.zIndex = 'auto';
  }
  if (infoButton) {
    infoButton.style.display = 'block';
    infoButton.style.zIndex = '99999';
  }
  if (envCont) {
    envCont.style.display = 'none'; // El recorder.js se encarga de mostrarlo
    envCont.style.zIndex = 'auto';
  }

  // Lógica de animación
  if (!hasAnimationRun) {
    readText('¡Perfecto! Ahora puedes preguntarme lo que desees.');
    if (supDialog) {
      supDialog.textContent = "¿En qué te puedo ayudar?";
    }
    if (cajaD) {
      cajaD.style.display = "flex";
      setTimeout(() => {
        cajaD.style.display = "none";
      }, 3000);
    }
    hasAnimationRun = true;
  }
}

// Función principal que se llama para iniciar el flujo de introducción
export function presentIntroduction() {
  console.log("Iniciando fase de formulario de introducción.");
  
  // Ocultar elementos de chat que no deben aparecer aún
  if (transcripcion) {
    transcripcion.style.display = 'none';
  }
  if (cajaT) {
    cajaT.style.display = 'none';
  }
  hideAllTooltips(); 

  // Actualizar el texto de bienvenida
  if (supDialog) {
    supDialog.textContent = "Por favor, ingresa tus datos.";
  }
  readText('¡Hola! Soy Caldas, el asistente virtual de la Universidad Distrital, y estoy aquí para ayudarte, necesito que me proporciones algunos datos.');

  // Mostrar el contenedor del formulario después del mensaje de bienvenida
  setTimeout(() => {
    if (introFormContainer) {
      introFormContainer.style.display = 'flex';
    }
  }, 1500); // Esperamos un poco para que el usuario escuche el inicio del mensaje.
}