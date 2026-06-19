/**
 * Tipos y esquema de validación para la config de IA.
 * Refleja el JSON servido por Python/config_server.py (puerto 5002).
 *
 * Mantener en sync: si agregás un campo a configIA.json, agregalo a AIConfig,
 * a CONFIG_SCHEMA, y al DEFAULTS_MAP de configApi.ts.
 */

export type AIConfigSource = 'server' | 'fallback';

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
  /** true = usar el reconocimiento de voz del navegador (rápido, necesita internet,
   *  solo Chrome/Edge); false = usar el STT local (Vosk, sin internet, más lento). */
  use_browser_speech: boolean;
  /** Metadato del cliente Ollama.ts: indica si la config vino del server o del fallback local. */
  source: AIConfigSource;
}

export type FieldType = 'number' | 'text' | 'longtext' | 'boolean' | 'stringList';
export type FieldSection = 'params' | 'params-fixed' | 'personality';

export interface FieldDef {
  key: keyof Omit<AIConfig, 'source'>;
  label: string;
  type: FieldType;
  section: FieldSection;
  /** Texto corto que se muestra debajo del input. */
  helper?: string;
  /** Texto largo que aparece en el tooltip al hacer hover. Explica qué pasa al modificar. */
  tooltip: string;
  /** Si true, el campo se muestra pero no se puede editar. */
  readonly?: boolean;
  /** Razón por la que está bloqueado (se muestra en el badge). */
  readonlyReason?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Para stringList: separador al parsear/pegar */
  placeholder?: string;
  /** Filas del textarea si es longtext */
  rows?: number;
}

export const SECTION_META: Record<FieldSection, { title: string; subtitle: string }> = {
  params: {
    title: 'Parámetros del modelo',
    subtitle: 'Ajustes de inferencia editables. Controlan cómo el LLM genera cada respuesta. Cambios aplican al siguiente mensaje.',
  },
  'params-fixed': {
    title: 'Parámetros del modelo (fijos)',
    subtitle: 'Valores que solo cambian a nivel de infraestructura (modelo, server LLM, embeddings). Se muestran a modo informativo.',
  },
  personality: {
    title: 'Personalidad del agente',
    subtitle: 'El system prompt define quién es Caldas y cómo responde. Cambios aplican al instante al guardar.',
  },
};

export const CONFIG_SCHEMA: FieldDef[] = [
  {
    key: 'model',
    label: 'Modelo (LLM)',
    type: 'text',
    section: 'params-fixed',
    readonly: true,
    readonlyReason: 'Cambiar el modelo requiere reiniciar el server LLM. Configuralo desde el panel de control.',
    helper: 'Identificador que la API OpenAI-compatible espera (ej. qwen3.5:4b).',
    tooltip: 'Cambiar el modelo afecta directamente la calidad, velocidad y estilo de las respuestas. Si el modelo nuevo no está cargado en el server LLM (puerto 8080), la app fallará al enviar el primer mensaje. Si bajás a un modelo más chico, las respuestas serán más rápidas pero menos precisas; si subís a uno más grande, mejor calidad a costa de VRAM y latencia.',
  },
  {
    key: 'temperature',
    label: 'Temperature',
    type: 'number',
    section: 'params',
    min: 0, max: 2, step: 0.05,
    helper: '0 = determinista, 2 = creativo. Rango [0, 2].',
    tooltip: 'Controla qué tan "atrevido" se vuelve el modelo al elegir la siguiente palabra. 0 = respuestas casi idénticas cada vez (ideal para datos exactos como precios, teléfonos, cifras). 0.7 = equilibrio conversacional. 1.5-2 = respuestas más variadas e imaginativas pero menos confiables. Si Caldas suena robótico, subilo. Si inventa datos, bajalo.',
  },
  {
    key: 'top_p',
    label: 'Top-p (nucleus)',
    type: 'number',
    section: 'params',
    min: 0, max: 1, step: 0.01,
    helper: 'Probabilidad acumulada. Rango [0, 1].',
    tooltip: 'Filtra la cola de palabras candidatas por probabilidad acumulada. 1.0 = considera todas las palabras posibles (más diverso). 0.5 = solo las palabras que suman el 50% de probabilidad (más enfocado). Funciona combinado con temperature: bajar ambos = respuestas más deterministas. Generalmente no necesitás tocarlo si temperature ya está bien.',
  },
  {
    key: 'top_k',
    label: 'Top-k',
    type: 'number',
    section: 'params',
    min: 1, max: 200, step: 1,
    helper: 'Top-k sampling. Rango [1, 200].',
    tooltip: 'Limita al modelo a las K palabras siguientes más probables. 1 = siempre la palabra más probable (modo greedy, respuestas repetitivas). 20-50 = buen balance para conversación natural. Valores altos (100+) = más variedad pero más riesgo de palabras raras. Si Caldas se traba en bucles, subilo; si dice cosas sin sentido, bajalo.',
  },
  {
    key: 'max_tokens',
    label: 'Max tokens (respuesta)',
    type: 'number',
    section: 'params',
    min: 1, max: 32768, step: 1,
    helper: 'Tokens máximos de la respuesta. Rango [1, 32768].',
    tooltip: 'Máximo de tokens que el modelo puede generar en UNA respuesta. Si Caldas se corta a mitad de frase, subí este valor. Si las respuestas son demasiado largas para tu caso de uso, bajalo. Como referencia: 1024 tokens ≈ 750 palabras en español. Cada token consume VRAM y tiempo; subir mucho = respuestas más lentas.',
  },
  {
    key: 'repeat_penalty',
    label: 'Repeat penalty',
    type: 'number',
    section: 'params',
    min: 0, max: 2, step: 0.05,
    helper: 'Penalización por repetición. Rango [0, 2].',
    tooltip: 'Penaliza al modelo cada vez que repite una palabra o frase. 1.0 = sin penalización (default). 1.1-1.3 = recomendado para evitar que Caldas se repita en respuestas largas. >1.5 puede degradar la coherencia y hacer que el modelo "esquive" palabras normales. Si ves que Caldas repite mucho, subilo gradualmente.',
  },
  {
    key: 'stream',
    label: 'Streaming',
    type: 'boolean',
    section: 'params-fixed',
    readonly: true,
    readonlyReason: 'El front espera respuestas en streaming. Modificarlo requiere cambios de código.',
    helper: 'Si está activo, la IA responde por chunks.',
    tooltip: 'Si está activo, la respuesta aparece palabra por palabra (como ChatGPT) y se muestra el efecto de typing. Si lo desactivás, esperás a que el modelo termine de generar antes de mostrar nada. Desactivar reduce CPU en el front y simplifica la lógica, pero empeora la experiencia del usuario porque la respuesta llega de golpe después de esperar.',
  },
  {
    key: 'include_usage',
    label: 'Incluir uso de tokens',
    type: 'boolean',
    section: 'params-fixed',
    readonly: true,
    readonlyReason: 'Solo se usa para logs de debug. Mantener activado para diagnóstico.',
    helper: 'Pide al server reportar tokens consumidos.',
    tooltip: 'Pide al server LLM que reporte cuántos tokens consumió cada mensaje (prompt + completion). Útil para debugging y métricas de costo/rendimiento — los logs del navegador mostrarán el desglose. Desactivá si querés reducir el overhead de la respuesta (los datos llegan en el último chunk del stream).',
  },
  {
    key: 'stop',
    label: 'Stop sequences',
    type: 'stringList',
    section: 'params-fixed',
    readonly: true,
    readonlyReason: 'Configurado a nivel del modelo. No modificar.',
    placeholder: 'Una por línea. Ej: <|im_end|>',
    helper: 'Secuencias que cortan la generación.',
    tooltip: 'Lista de secuencias de texto que cortan la generación cuando el modelo las emite. Útil para evitar que Caldas siga generando después de un cierre lógico. Una secuencia por línea. Ejemplo: "<|im_end|>" corta cuando el modelo emite ese token especial. Agregar stops innecesarias puede cortar respuestas válidas a mitad de frase.',
  },
  {
    key: 'embeddings_model',
    label: 'Modelo de embeddings',
    type: 'text',
    section: 'params-fixed',
    readonly: true,
    readonlyReason: 'Cambiar el modelo de embeddings requiere regenerar todos los embeddings.',
    helper: 'Modelo del server de embeddings (puerto 8082).',
    tooltip: 'Modelo que convierte las preguntas del usuario en vectores para buscar contexto relevante (RAG). Debe matchear EXACTAMENTE el identificador del modelo cargado en el server de embeddings (puerto 8082). Si lo cambiás, los embeddings precalculados quedan incompatibles y vas a tener que regenerarlos con la opción correspondiente del panel.',
  },
  {
    key: 'retrieval_top_k',
    label: 'Top-k retrieval (RAG)',
    type: 'number',
    section: 'params',
    min: 1, max: 10, step: 1,
    helper: 'Cantidad de chunks relevantes que se inyectan como contexto. Rango [1, 10].',
    tooltip: 'Cuántos chunks de contexto relevante se inyectan en el prompt antes de enviar la pregunta al modelo. 1 = más rápido y enfocado, pero puede perder información. 3-5 = mejor cobertura para la mayoría de preguntas. Subir >5 = más tokens consumidos en cada mensaje, respuestas más lentas y posible dilución del contexto (mucho texto irrelevante confunde al modelo).',
  },
  {
    key: 'use_browser_speech',
    label: 'Reconocimiento de voz del navegador',
    type: 'boolean',
    section: 'params',
    helper: 'Activado = usa el motor de voz de Chrome/Edge (rápido, necesita internet). Desactivado = usa el STT local (Vosk, sin internet, más lento en PCs modestas).',
    tooltip: 'Por defecto el reconocimiento de voz corre 100% local (Vosk, vía Python/stt_server.py) — funciona sin internet pero puede ser lento en equipos con poca CPU/GPU. Si activás esto, el navegador usa su propio motor de voz (Web Speech API) en vez del local: es mucho más rápido pero requiere conexión a internet y solo funciona bien en Chrome/Edge (no en Firefox). Cambialo si notás que transcribir tarda demasiado.',
  },
  {
    key: 'system_prompt',
    label: 'System prompt (personalidad)',
    type: 'longtext',
    section: 'personality',
    rows: 14,
    helper: 'Define la personalidad y reglas del agente. Cambiar = cambio de comportamiento inmediato.',
    tooltip: 'La "alma" de Caldas. Define cómo habla, qué sabe, qué reglas sigue, qué NO debe responder. Este texto se envía al modelo en CADA mensaje, así que prompts muy largos consumen más tokens en cada interacción. Cambios aplican al instante al guardar. Editá con cuidado: un system prompt mal escrito hace que Caldas suene genérico, contradictorio, o ignore sus reglas.',
  },
];

export type FieldErrors = Partial<Record<keyof Omit<AIConfig, 'source'>, string>>;

export interface ValidationResult {
  ok: boolean;
  errors: FieldErrors;
  /** Patch normalizado (tipos coercionados) listo para enviar al server. */
  patch: Partial<Omit<AIConfig, 'source'>>;
}

const NUMERIC_RANGES: Record<string, [number, number]> = {
  temperature:     [0, 2],
  top_p:           [0, 1],
  top_k:           [1, 200],
  max_tokens:      [1, 32768],
  repeat_penalty:  [0, 2],
  retrieval_top_k: [1, 10],
};

/**
 * Valida un patch parcial contra el schema. Devuelve errores por campo y
 * un patch normalizado (strings -> numbers, "true"/"false" -> boolean, etc).
 */
export function validateConfig(patch: Partial<Record<string, unknown>>): ValidationResult {
  const errors: FieldErrors = {};
  const out: Partial<Omit<AIConfig, 'source'>> = {};

  for (const def of CONFIG_SCHEMA) {
    if (!(def.key in patch)) continue;
    const raw = patch[def.key];

    try {
      switch (def.type) {
        case 'number': {
          const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
          if (!Number.isFinite(n)) {
            errors[def.key] = 'Debe ser un número.';
            break;
          }
          const range = NUMERIC_RANGES[def.key as string];
          if (range && (n < range[0] || n > range[1])) {
            errors[def.key] = `Fuera de rango [${range[0]}, ${range[1]}].`;
            break;
          }
          (out as any)[def.key] = n;
          break;
        }
        case 'boolean': {
          if (typeof raw === 'boolean') {
            (out as any)[def.key] = raw;
          } else if (raw === 'true' || raw === 1) {
            (out as any)[def.key] = true;
          } else if (raw === 'false' || raw === 0) {
            (out as any)[def.key] = false;
          } else {
            errors[def.key] = 'Debe ser true o false.';
          }
          break;
        }
        case 'text': {
          if (typeof raw !== 'string' || raw.trim().length === 0) {
            errors[def.key] = 'No puede estar vacío.';
            break;
          }
          (out as any)[def.key] = raw.trim();
          break;
        }
        case 'longtext': {
          if (typeof raw !== 'string') {
            errors[def.key] = 'Debe ser texto.';
            break;
          }
          (out as any)[def.key] = raw;
          break;
        }
        case 'stringList': {
          if (Array.isArray(raw)) {
            (out as any)[def.key] = raw.map(String).map((s) => s.trim()).filter(Boolean);
          } else if (typeof raw === 'string') {
            (out as any)[def.key] = raw
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
          } else {
            errors[def.key] = 'Debe ser una lista (array o líneas separadas por \\n).';
          }
          break;
        }
      }
    } catch (e) {
      errors[def.key] = `Valor inválido: ${(e as Error).message}`;
    }
  }

  return { ok: Object.keys(errors).length === 0, errors, patch: out };
}

/** Compara dos configs y devuelve las claves que difieren. */
export function diffConfig(a: AIConfig, b: Partial<AIConfig>): (keyof AIConfig)[] {
  const keys = Object.keys(b) as (keyof AIConfig)[];
  const out: (keyof AIConfig)[] = [];
  for (const k of keys) {
    if (k === 'source') continue;
    const av = a[k];
    const bv = b[k];
    if (Array.isArray(av) && Array.isArray(bv)) {
      if (av.length !== bv.length || av.some((v, i) => v !== bv[i])) out.push(k);
    } else if (av !== bv) {
      out.push(k);
    }
  }
  return out;
}

/** Defaults locales si el server no responde. Espejo de configIA.json. */
export const LOCAL_DEFAULTS: Omit<AIConfig, 'source'> = {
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
  system_prompt: '',
  use_browser_speech: false,
};
