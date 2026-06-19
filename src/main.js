import './CSS/style.css';
import { initScene } from './ThreeJS/Scene.js';
import { stopSpeech } from './speak';
import { loadAIConfig } from './Ollama';

// Pre-cargar la config de IA al inicio (idempotente). Garantiza que el primer
// mensaje del usuario use los parámetros del servidor sin esperar el roundtrip.
loadAIConfig().catch(() => { /* fallback ya manejado dentro de loadAIConfig */ });

window.addEventListener('load', () => {
  stopSpeech();
});

initScene(document.getElementById('app'));