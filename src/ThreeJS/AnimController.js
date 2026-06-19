import * as THREE from "three";
import { NombresAnimaciones } from "./Scene";

/**
 * Reproduce una animación con opciones avanzadas.
 * @param {number} i - Índice de la animación.
 * @param {object} options - Opciones de reproducción.
 * @param {number} [options.fadeDuration=0.3] - Duración de la transición (segundos).
 * @param {number} [options.loop=Infinity] - Cantidad de repeticiones (Infinity para bucle infinito).
 */

let animacionActual = null; // Guarda el índice de la animación activa

function PlaAnim(i, options = {}) {
  const { fadeDuration = 0.3, loop = Infinity } = options;

  // Validar índice y existencia de la animación
  if (
    typeof i !== "number" ||
    i < 0 ||
    i >= NombresAnimaciones.length ||
    !NombresAnimaciones[i]
  ) {
    console.warn(
      "Animación no encontrada o índice inválido:",
      i,
      NombresAnimaciones[i]
    );
    return;
  }

  // Si la animación ya está activa, no hacer nada
  if (animacionActual === i) {
    return;
  }

  if (animacionActual !== null && NombresAnimaciones[animacionActual]) {
    const anim = NombresAnimaciones[animacionActual];
    if (anim.isRunning()) {
      anim.fadeOut(fadeDuration);
    }
  }

  const action = NombresAnimaciones[i];

  // Configurar el loop
  if (loop === Infinity) {
    action.setLoop(THREE.LoopRepeat, Infinity);
  } else if (loop === 1) {
    action.setLoop(THREE.LoopOnce, 0);
    action.clampWhenFinished = true;
  } else {
    action.setLoop(THREE.LoopRepeat, loop);
  }

  // Iniciar la animación con transición suave
  action.reset().fadeIn(fadeDuration).play();

  // Actualizar el índice de la animación activa
  animacionActual = i;
}

// El GLB actual (robot.glb) trae 9 clips, pero varios son duplicados
// idénticos generados al combinar animaciones de Mixamo en Blender
// (Idle/.001/.002/.003 son la misma animación repetida; Talk1/Talk1.001 y
// Talk2/Talk2.001 también). Solo se referencian los índices únicos:
// 0=Idle, 4=Talk1, 6=Talk2, 8=Talk3. Si vuelves a exportar el modelo con
// otro set de clips, verifica los índices reales en
// https://gltf-viewer.donmccurdy.com/ antes de cambiar estas listas.
const IDLE_INDICES = [0];
const TALK_INDICES = [4, 6, 8];

export function PlayIdel() {
  const valor = IDLE_INDICES[Math.floor(Math.random() * IDLE_INDICES.length)];
  PlaAnim(valor, {
    fadeDuration: 0.5,
    loop: Infinity
  });
}

export function PlayTalk(){
  const valor = TALK_INDICES[Math.floor(Math.random() * TALK_INDICES.length)];
  PlaAnim(valor, {
    fadeDuration: 0.5,
    loop: Infinity
  });
}
window.PlayIdel = PlayIdel;
window.PlayTalk = PlayTalk;