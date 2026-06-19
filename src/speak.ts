import { PlayTalk, PlayIdel } from "./ThreeJS/AnimController";

export let isIASpeaking = false;
let audioContext: AudioContext | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let abortController: AbortController | null = null;

let isPaused = false;
let audioQueue: AudioBuffer[] = [];
let isPlayingQueue = false;
let isStreamFinished = false;

export async function readText(
        text: string,
        lang: string = "es"
) {
        if (!text.trim()) {
                console.warn('El texto está vacío. No se puede leer.');
                return;
        }

        // No notificamos 'iaspeech:ended' aquí: esto solo limpia una
        // reproducción anterior antes de empezar la nueva. El evento real de
        // "la IA terminó de hablar" se dispara cuando stopSpeech() se llama
        // más adelante (fin del audio, error o cancelación).
        stopSpeech(false);
        abortController = new AbortController();
        audioQueue = [];
        isStreamFinished = false;

        if (!audioContext) {
                audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
        }

        try {
                // Notificamos inicio de síntesis
                console.log('Lectura iniciada (Modelo Inteligencia Artificial).');
                isIASpeaking = true;
                window.dispatchEvent(new CustomEvent('toggleAnimation', { detail: true }));
                

                const response = await fetch('http://127.0.0.1:5001/tts', {
                        method: 'POST',
                        headers: {
                                'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({ text, lang }),
                        signal: abortController.signal
                });
                if (!response.body) throw new Error("No hay cuerpo en la respuesta.");
                PlayTalk();

                const reader = response.body.getReader();
                const decoder = new TextDecoder("utf-8");
                let buffer = "";

                // Función recursiva para leer los chunks desde el server HTTP Chunked
                async function processStream() {
                        while (true) {
                                const { done, value } = await reader.read();
                                if (done) break;

                                // Añadimos el nuevo pedazo de texto decodificado al buffer
                                buffer += decoder.decode(value, { stream: true });

                                // Separamos por saltos de línea (NDJSON)
                                let newlineIdx;
                                while ((newlineIdx = buffer.indexOf('\n')) >= 0) {
                                        // Extraemos una línea JSON completa
                                        const jsonStr = buffer.slice(0, newlineIdx);
                                        buffer = buffer.slice(newlineIdx + 1);

                                        if (jsonStr.trim()) {
                                                try {
                                                        const parsed = JSON.parse(jsonStr);
                                                        
                                                        // Decodificar Base64 a Uint8Array
                                                        const binaryStr = window.atob(parsed.audio);
                                                        const len = binaryStr.length;
                                                        const bytes = new Uint8Array(len);
                                                        for (let i = 0; i < len; i++) {
                                                                bytes[i] = binaryStr.charCodeAt(i);
                                                        }

                                                        // Convertir el buffer de bytes (un archivo WAV completo) a AudioBuffer
                                                        if (audioContext) {
                                                                const audioBuffer = await audioContext.decodeAudioData(bytes.buffer);
                                                                audioQueue.push(audioBuffer);
                                                                
                                                                if (!isPlayingQueue) {
                                                                        playNextInQueue();
                                                                }
                                                        }
                                                } catch (err) {
                                                        console.error("Error al procesar chunk de audio JSON:", err);
                                                }
                                        }
                                }
                        }
                }

                await processStream();
                isStreamFinished = true;
                
                // Si la reproducción de la cola se quedó vacía y el stream recién termina
                if (!isPlayingQueue && audioQueue.length === 0 && (!abortController || abortController.signal.aborted === false)) {
                        stopSpeech();
                }

        } catch (error: any) {
                if (error.name === 'AbortError') {
                        console.log('Generación de audio cancelada.');
                } else {
                        console.error('Error al generar la síntesis de voz con el servidor local:', error);
                }
                stopSpeech();
        }
}

function playNextInQueue() {
        if (audioQueue.length === 0 || !audioContext) {
                isPlayingQueue = false;
                currentSource = null;
                // Si la generación terminó y ya no hay cola, detener habla
                if (isStreamFinished && (!abortController || abortController.signal.aborted === false)) {
                        stopSpeech();
                }
                return;
        }

        isPlayingQueue = true;
        
        // Extraemos el primer fragmento
        const nextBuffer = audioQueue.shift()!;
        currentSource = audioContext.createBufferSource();
        currentSource.buffer = nextBuffer;
        currentSource.connect(audioContext.destination);

        currentSource.onended = () => {
                currentSource = null;
                if (!isPaused) {
                        playNextInQueue();
                }
        };

        if (!isPaused) {
                currentSource.start();
        }
}

export function stopSpeech(notify: boolean = true) {
        if (abortController) {
                abortController.abort();
                abortController = null;
        }
        if (currentSource) {
                currentSource.stop();
                currentSource.disconnect();
                currentSource = null;
        }
        audioQueue = [];
        isPlayingQueue = false;
        isStreamFinished = false;
        isIASpeaking = false;

        window.dispatchEvent(new CustomEvent('toggleAnimation', { detail: false }));
        if (notify) {
                window.dispatchEvent(new CustomEvent('iaspeech:ended'));
        }
        PlayIdel();
}

export function pauseSpeech() {
        if (audioContext && audioContext.state === 'running') {
                audioContext.suspend();
                isPaused = true;
        }
}

export function resumeSpeech() {
        if (audioContext && audioContext.state === 'suspended') {
                audioContext.resume();
                isPaused = false;
        }
}

export function isSpeechPaused() {
        return isPaused;
}

export function listVoices() {
        console.log("Usando modelo TTS local (Supertonic) con Web Audio API Streaming");
}

declare global { interface Window { listVoices: () => void; } }
window.listVoices = listVoices;