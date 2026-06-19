import { messageHistory as fallbackMessageHistory, fallbackResponse } from './Parametros';
import { readText } from './speak';
import { marked } from 'marked';
import { blog5 } from './Json/Blogs';
import { embeddingData } from './DataLoader';

import OpenAI from 'openai';

// Comentarios actualizados de "Ollama" a "llama.cpp": la URL/puerto (8080,
// 8082) son las de llama-server, no de Ollama. La apiKey puede ser
// cualquier string, llama.cpp la ignora igual que lo hacía Ollama.
const LLM_BASE_URL = 'http://127.0.0.1:8080/v1';
const EMBED_BASE_URL = 'http://127.0.0.1:8082/v1';
const CONFIG_BASE_URL = 'http://127.0.0.1:5002';

const openai = new OpenAI({
  baseURL: LLM_BASE_URL, // llama-server (LLM principal, Qwen3.5-4B)
  apiKey: 'llama.cpp',
  dangerouslyAllowBrowser: true,
});

const openaiembeddings = new OpenAI({
  baseURL: EMBED_BASE_URL, // llama-server (embeddings, nomic-embed-text-v2-moe)
  apiKey: 'llama.cpp',
  dangerouslyAllowBrowser: true,
});

// ---------------------------------------------------------------------------
// Config de la IA
// ---------------------------------------------------------------------------
// Una sola carga al inicio, cache en memoria. Cero roundtrip por mensaje.
// Si el servidor Flask no responde, se usan los defaults hardcoded.

export interface AIConfig {
  model: string;
  temperature: number;
  top_p: number;
  top_k: number;
  max_tokens: number;
  repeat_penalty: number;
  stream: boolean;
  include_usage: boolean;
  stop: string[];
  embeddings_model: string;
  retrieval_top_k: number;
  system_prompt: string;
  /** 'server' = vino de configIA.json via Flask (5002). 'fallback' = defaults locales (Parametros.ts o hardcoded). */
  source: 'server' | 'fallback';
}

const DEFAULT_CONFIG: AIConfig = {
  model: 'qwen3.5:4b',
  temperature: 0.7,
  top_p: 0.95,
  top_k: 20,
  max_tokens: 1024,
  repeat_penalty: 1.1,
  stream: true,
  include_usage: true,
  stop: ['<|im_end|>', '<|endoftext|>'],
  embeddings_model: 'nomic-embed-text-v2-moe',
  retrieval_top_k: 1,
  // Si el server no responde, se usa el system prompt de Parametros.ts
  // (se rellena en runtime desde fallbackMessageHistory para mantener una sola fuente).
  system_prompt: '',
  source: 'fallback',
};

let configCache: AIConfig | null = null;
let configPromise: Promise<AIConfig> | null = null;

function withSystemPromptFallback(cfg: AIConfig): AIConfig {
  if (cfg.system_prompt && cfg.system_prompt.trim().length > 0) return cfg;
  // Fallback: usar el system prompt empaquetado en Parametros.ts
  const sysContent = fallbackMessageHistory[0]?.content ?? '';
  return { ...cfg, system_prompt: sysContent };
}

/**
 * Carga la config del servidor Flask. Idempotente: llamadas concurrentes
 * comparten la misma promesa. Llamadas posteriores devuelven la cache.
 */
export function loadAIConfig(): Promise<AIConfig> {
  if (configCache) return Promise.resolve(configCache);
  if (configPromise) return configPromise;

  configPromise = (async () => {
    let source: 'server' | 'fallback' = 'fallback';
    let raw: Partial<AIConfig> = {};
    try {
      const res = await fetch(`${CONFIG_BASE_URL}/api/config`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      raw = (await res.json()) as Partial<AIConfig>;
      source = 'server';
    } catch (err) {
      console.warn('[AI-CONFIG] Servidor 5002 no disponible, usando fallback (Parametros.ts / defaults).', err);
    }

    // Merge: defaults <- servidor. `source` indica de dónde vino realmente.
    const merged: AIConfig = { ...DEFAULT_CONFIG, ...raw, source } as AIConfig;
    // Si el system_prompt del server viene vacío, rellenar desde Parametros.ts
    // (no cambia `source` — la config es del server, solo completamos un campo).
    if (!merged.system_prompt || !merged.system_prompt.trim()) {
      merged.system_prompt = fallbackMessageHistory[0]?.content ?? '';
    }
    configCache = merged;

    if (source === 'server') {
      console.log('%c[AI-CONFIG] ✅ Cargada desde servidor (configIA.json)', 'color:#50fa7b;font-weight:bold', merged);
    } else {
      console.warn('%c[AI-CONFIG] ⚠️ Usando FALLBACK local (Parametros.ts / defaults)', 'color:#ffb86c;font-weight:bold', merged);
    }
    return merged;
  })().finally(() => {
    // Liberar la promesa para permitir reintentos manuales si hace falta.
    configPromise = null;
  });

  return configPromise;
}

/** Devuelve la config cacheada. Si no se cargó aún, devuelve defaults. */
export function getAIConfig(): AIConfig {
  return configCache ?? { ...DEFAULT_CONFIG, system_prompt: fallbackMessageHistory[0]?.content ?? '' };
}

/** Atajo: de dónde viene la config activa. */
export function getAIConfigSource(): 'server' | 'fallback' {
  return (configCache ?? getAIConfig()).source;
}

/** Permite refrescar manualmente la config (por si la UI la edita en vivo). */
export async function refreshAIConfig(): Promise<AIConfig> {
  configCache = null;
  configPromise = null; // si no se resetea, loadAIConfig() devuelve la promesa vieja ya resuelta
  return loadAIConfig();
}

// El panel de configuración (config.html) es un documento APARTE de
// index.html — no comparten `window`, así que un simple `window.x = fn`
// no alcanza para que el chat se entere de un cambio guardado ahí. Usamos
// localStorage como señal entre pestañas: ConfigPage.ts escribe una marca
// al guardar, y esta pestaña (si está abierta) la recibe vía el evento
// "storage" (que el navegador SOLO dispara en las OTRAS pestañas, nunca en
// la que escribió) y refresca su config en caliente.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'caldas_config_updated') {
      refreshAIConfig().catch(() => { /* ya logueado dentro de loadAIConfig */ });
    }
  });
}

/** Construye el messageHistory inicial a partir del system_prompt de la config. */
function buildInitialHistory(cfg: AIConfig): { role: string; content: string }[] {
  return [{ role: 'system', content: cfg.system_prompt }];
}

// Historial inicial (se reasigna cuando llega la config del servidor)
let messageHistory: { role: string; content: string }[] = buildInitialHistory(
  withSystemPromptFallback({ ...DEFAULT_CONFIG })
);

// Cuando llegue la config del servidor, reconstruir el historial con el system_prompt
// remoto, pero solo si todavía no hay mensajes de usuario/asistente (primer arranque).
loadAIConfig().then((cfg) => {
  if (messageHistory.length <= 1) {
    messageHistory = buildInitialHistory(cfg);
  }
}).catch(() => { /* ya manejado en loadAIConfig */ });

// Flag de cancelación
let cancelSendMensaje = false;

// Nueva función para detener la ejecución
export function StopSendMensaje() {
  cancelSendMensaje = true;
}

// Modifica la función principal para chequear el flag
export async function sendMensajeIANormal(
  userText: string,
  onChunk: (chunk: string) => void,
  onComplete: () => void,
  onError: () => void
): Promise<void> {
  cancelSendMensaje = false; // Reinicia el flag al inicio
  try {
    const cfg = getAIConfig();

    const contextos = await obtenerContextoRelevante(userText, cfg.retrieval_top_k);
    const contexto = contextos.join('\n\n');

    messageHistory.push({ role: 'user', content: userText });

    const messagesToSend = [...messageHistory];
    // Si el servidor de embeddings estaba caído, contexto es "" y mandamos solo
    // la pregunta sin prefijo RAG para que el prompt sea natural para el modelo.
    messagesToSend[messagesToSend.length - 1] = {
      role: 'user',
      content: contexto
        ? `Contexto relevante:\n${contexto}\n\nPregunta: ${userText}`
        : userText,
    };
    console.log(messagesToSend);

    // Tipamos como `Streaming` para que `.create()` resuelva a `Stream<ChatCompletionChunk>`
    // (async iterable). Si `stream: boolean`, TS cae al overload no-streaming y
    // `for await` rompe con TS2504.
    const requestBody: OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming = {
      model: cfg.model,
      messages: messagesToSend as OpenAI.Chat.Completions.ChatCompletionMessageParam[],
      temperature: cfg.temperature,
      top_p: cfg.top_p,
      max_tokens: cfg.max_tokens,
      stream: true,
    };
    if (cfg.stop && cfg.stop.length > 0) requestBody.stop = cfg.stop;
    if (cfg.include_usage) {
      requestBody.stream_options = { include_usage: true };
    }

    const stream = await openai.chat.completions.create(requestBody);

    let respuestaCompleta = '';

    console.log('--- Iniciando stream de lectura de la IA ---');

    for await (const chunk of stream) {
      if (cancelSendMensaje) {
        console.log('Ejecución cancelada por el usuario.');
        onError();
        return;
      }

      // Mostrar datos de uso (tokens de prompt, de completado, etc) cuando los reporte la API (usualmente el último chunk)
      if (chunk.usage) {
        console.log('📊 Estadísticas de la API (Uso de Tokens):', chunk.usage);
      }

      // Mostrar datos extras de rendimiento si están expuestos en la variante de OpenAI (como llama.cpp a veces hace)
      if ((chunk as any).metrics || (chunk as any).total_duration) {
        console.log('⏱️ Rendimiento reportado por el servidor:', chunk);
      }

      const delta = chunk.choices?.length > 0 ? chunk.choices[0].delta : null;
      if (delta) {
        // En algunos modelos recientes el razonamiento viene en una propiedad dedicada en vez del string raw
        if ((delta as any).reasoning_content) {
           console.log('🧠 IA Razonando:', (delta as any).reasoning_content);
        }

        const content = delta.content || '';
        if (content) {
          respuestaCompleta += content;
          // Limpiar el texto antes de enviarlo al HTML
          let textoLimpio = respuestaCompleta
            .replace(/<think>[\s\S]*?<\/think>/g, '')
            .replace(/^Asistente:\s*/i, ''); // Elimina "Asistente:" al inicio
          const cleanedChunkForDisplay = marked.parse(textoLimpio) as string;
          onChunk(cleanedChunkForDisplay);
        }
      }
    }

    // Extraer y mostrar por consola el razonamiento si el modelo usó la etiqueta <think> en su texto
    const thinkMatch = respuestaCompleta.match(/<think>([\s\S]*?)<\/think>/);
    if (thinkMatch) {
      console.log('💭 Lo que pensó la IA internamente (Extraído de <think>):\n', thinkMatch[1].trim());
    }

    // Limpieza final
    respuestaCompleta = respuestaCompleta
      .replace(/<think>[\s\S]*?<\/think>/g, '')
      .replace(/<[^>]*>/g, '') // Elimina cualquier otra etiqueta HTML/XML
      .replace(/^Asistente:\s*/i, ''); // Elimina "Asistente:" al inicio

    console.log('Respuesta completa:', respuestaCompleta);

    messageHistory.push({ role: 'assistant', content: respuestaCompleta.trim() || '[Respuesta vacía]' });
    let t = textoLimpioString(respuestaCompleta);

    // *** ¡Aquí está el cambio! Agrega 'await' ***
    await readText(t);

    console.log(t);
    onComplete(); // Llama al callback de completado
    console.log(messageHistory);
  } catch (error) {
    console.error('Error en sendMensajeIANormal:', error);

    // El backend (embeddings/LLM) no respondió: en vez de dejar la
    // conversación (y el tutorial) colgados, mostramos una respuesta
    // genérica y seguimos el flujo normal (incluye 'iaspeech:ended').
    if (!messageHistory.some((m) => m.role === 'user' && m.content === userText)) {
      messageHistory.push({ role: 'user', content: userText });
    }
    messageHistory.push({ role: 'assistant', content: fallbackResponse });

    onChunk(fallbackResponse);

    await readText(fallbackResponse);
    onComplete();
  }
}

/**
 * Genera y guarda el embedding de un texto o de un archivo JSON con texto.
 * @param input Puede ser un string de texto o la ruta a un archivo JSON que contenga el texto.
 * @param outputFile Ruta donde guardar el embedding generado (por defecto: embedding_output.json)
 */
export async function embeddingInformation(): Promise<void> {
  const cfg = getAIConfig();
  const texto = blog5;

  // CAMBIO 5: Nombre de modelo actualizado al nombre real del .gguf cargado.
  // llama.cpp ignora este campo, pero dejarlo correcto evita confusión en logs.
  // IMPORTANTE: los embeddings en DataLoader.ts se generaron con "nomic-embed-text"
  // (v1). Si ahora el servidor corre v2-moe, los vectores están en espacios distintos
  // y la similitud coseno es incorrecta. Solución: regenerar DataLoader.ts llamando
  // a embeddingInformation() con el servidor de embeddings activo.
  const response = await openaiembeddings.embeddings.create({
    model: cfg.embeddings_model,
    input: texto,
  });

  const embeddingData = {
    texto,
    embedding: response.data[0].embedding,
    modelo: response.model,
    fecha: new Date().toISOString()
  };

  console.log('Embedding generado:', JSON.stringify(embeddingData, null, 2));
}

// Función para calcular la similitud coseno entre dos vectores
function cosineSimilarity(a: number[], b: number[]): number {
  const dot = a.reduce((sum, val, i) => sum + val * b[i], 0);
  const normA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
  const normB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
  return dot / (normA * normB);
}

/**
 * Busca el texto más relevante en la base de embeddings para una pregunta dada.
 * Si el servidor de embeddings (8082) no está disponible, retorna [] en vez de
 * lanzar excepción: así sendMensajeIANormal sigue con el LLM sin contexto RAG
 * en lugar de caer al fallback genérico hardcodeado.
 */
export async function obtenerContextoRelevante(
  pregunta: string,
  topK?: number
): Promise<string[]> {
  try {
    const cfg = getAIConfig();
    const k = topK ?? cfg.retrieval_top_k;

    // Mismo modelo que embeddingInformation() para que los vectores de
    // query y los de DataLoader sean comparables (mismo espacio vectorial).
    const response = await openaiembeddings.embeddings.create({
      model: cfg.embeddings_model,
      input: pregunta,
    });

    const preguntaEmbedding = response.data[0].embedding;

    const resultados = embeddingData
      .map(item => ({
        ...item,
        similitud: cosineSimilarity(preguntaEmbedding, item.embedding)
      }))
      .sort((a, b) => b.similitud - a.similitud)
      .slice(0, k);

    return resultados.map(r => r.texto);
  } catch (embError) {
    // El servidor de embeddings (8082) no está disponible. Caldas responde igualmente
    // usando solo el prompt de sistema, sin contexto RAG adicional de blogs.
    console.warn('[embeddings] Servidor no disponible, Caldas responde sin contexto RAG:', embError);
    return [];
  }
}

function textoLimpioString(texto: string) {
  const reemplazos: Record<string, string> = {
    'RV': 'realidad virtual',
    'VR': 'realidad virtual',
    'RA': 'realidad aumentada',
    'AR': 'realidad aumentada',
    'IA': 'inteligencia artificial',
    'Encantado/a': 'Encantado o Encantada',
    'Asistente:': '',
  };

  let textoLimpio = texto
    .replace(/\*\*(.*?)\*\*/g, '$1') // Elimina ** negritas **
    .replace(/`(.*?)`/g, '$1')     // Elimina `código`
    .replace(/\*/g, '')            // Elimina asteriscos individuales
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '') // Elimina emojis
    .replace(/\$/g, ''); // Elimina signo de dollar

  // Reemplazos dinámicos
  for (const [clave, valor] of Object.entries(reemplazos)) {
    const regex = new RegExp(`\\b${clave}\\b`, 'g');
    textoLimpio = textoLimpio.replace(regex, valor);
  }

  return textoLimpio;
}

// Declara la función en la interfaz Window para evitar errores de TS
declare global {
  interface Window {
    sendMensajeIANormal: (
      userText: string,
      onChunk: (chunk: string) => void,
      onComplete: () => void,
      onError: () => void
    ) => Promise<void>;
    embeddingInformation: (input: string) => Promise<void>;
    loadAIConfig: () => Promise<AIConfig>;
    refreshAIConfig: () => Promise<AIConfig>;
    getAIConfig: () => AIConfig;
    getAIConfigSource: () => 'server' | 'fallback';
  }
}

// Asigna las funciones al objeto global window
if (typeof window !== 'undefined') {
  window.sendMensajeIANormal = sendMensajeIANormal;
  window.embeddingInformation = embeddingInformation;
  window.loadAIConfig = loadAIConfig;
  window.refreshAIConfig = refreshAIConfig;
  window.getAIConfig = getAIConfig;
  window.getAIConfigSource = getAIConfigSource;
}
