/**
 * Cliente HTTP para el servidor Flask de config (puerto 5002).
 * Maneja:
 *   - CRUD de config
 *   - Health flag con polling y event emitter
 *   - Window globals para inspección desde devtools
 */

import { AIConfig, LOCAL_DEFAULTS } from './configTypes';

const CONFIG_BASE_URL = 'http://127.0.0.1:5002';
const HEALTH_POLL_MS = 5000;
const HEALTH_POLL_MAX_MS = 30000;     // backoff cap
const REQUEST_TIMEOUT_MS = 6000;     // tolerancia a respuestas lentas
const FAIL_TOLERANCE = 2;             // fallos consecutivos para marcar "caída"

// ---------------------------------------------------------------------------
// Health flag
// ---------------------------------------------------------------------------

type HealthListener = (healthy: boolean) => void;

const healthListeners = new Set<HealthListener>();
let lastHealthy = false;
let consecutiveFailures = 0;
let currentBackoff = HEALTH_POLL_MS;
let pollTimer: number | null = null;
let inFlightController: AbortController | null = null;

function setHealthy(v: boolean) {
  if (v === lastHealthy) return;
  lastHealthy = v;
  for (const l of healthListeners) {
    try { l(v); } catch (e) { console.error('[configApi] health listener error', e); }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('config-api-health', { detail: { healthy: v } }));
  }
}

async function checkHealth(): Promise<boolean> {
  // Cancelar cualquier check previo en vuelo (evita race conditions y
  // requests huérfanos cuando se hace un check manual tipo "reintentar").
  if (inFlightController) inFlightController.abort();
  const controller = new AbortController();
  inFlightController = controller;
  const t = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${CONFIG_BASE_URL}/api/config/health`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
    if (inFlightController === controller) inFlightController = null;
  }
}

function scheduleNextTick() {
  if (pollTimer != null) clearTimeout(pollTimer);
  pollTimer = window.setTimeout(async () => {
    const ok = await checkHealth();
    if (ok) {
      consecutiveFailures = 0;
      currentBackoff = HEALTH_POLL_MS;
      setHealthy(true);
    } else {
      consecutiveFailures += 1;
      if (consecutiveFailures >= FAIL_TOLERANCE) {
        setHealthy(false);
      }
      // Backoff exponencial hasta el cap
      currentBackoff = Math.min(currentBackoff * 2, HEALTH_POLL_MAX_MS);
    }
    scheduleNextTick();
  }, currentBackoff);
}

/** Inicia el polling de health. Idempotente. */
export function startHealthPolling(): void {
  if (pollTimer != null) return;
  // Primer check inmediato
  void (async () => {
    const ok = await checkHealth();
    if (ok) {
      consecutiveFailures = 0;
      setHealthy(true);
    } else {
      // Falló el primer check: programar el segundo (sin flipear todavía)
      consecutiveFailures = 1;
      scheduleNextTick();
      return;
    }
    scheduleNextTick();
  })();
}

/** Detiene el polling de health. */
export function stopHealthPolling(): void {
  if (pollTimer != null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (inFlightController) {
    inFlightController.abort();
    inFlightController = null;
  }
}

/** Re-check inmediato (usado al reintentar un save). Reinicia el backoff si vuelve. */
export async function recheckHealth(): Promise<boolean> {
  const ok = await checkHealth();
  if (ok) {
    consecutiveFailures = 0;
    currentBackoff = HEALTH_POLL_MS;
    setHealthy(true);
  } else {
    consecutiveFailures += 1;
    if (consecutiveFailures >= FAIL_TOLERANCE) {
      setHealthy(false);
    }
  }
  return ok;
}

/** Suscribirse a cambios de health. Devuelve función de unsubscribe. */
export function onHealthChange(listener: HealthListener): () => void {
  healthListeners.add(listener);
  // Emite el estado actual al suscribirse
  try { listener(lastHealthy); } catch (e) { console.error(e); }
  return () => healthListeners.delete(listener);
}

/** Snapshot sincrónico del estado. */
export function isConfigApiHealthy(): boolean {
  return lastHealthy;
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${CONFIG_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(init.headers || {}),
      },
    });
    if (!res.ok) {
      let detail = '';
      try { detail = JSON.stringify(await res.json()); } catch { /* noop */ }
      throw new Error(`HTTP ${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

export async function getConfig(): Promise<AIConfig> {
  const data = await request<Partial<AIConfig>>('/api/config', { method: 'GET' });
  return { ...LOCAL_DEFAULTS, ...data, source: 'server' } as AIConfig;
}

export async function updateConfig(patch: Partial<Omit<AIConfig, 'source'>>): Promise<AIConfig> {
  return request<AIConfig>('/api/config', { method: 'PUT', body: JSON.stringify(patch) });
}

export async function resetConfig(): Promise<AIConfig> {
  return request<AIConfig>('/api/config/reset', { method: 'POST' });
}

// ---------------------------------------------------------------------------
// Window globals (devtools + compatibilidad con el resto del front)
// ---------------------------------------------------------------------------

declare global {
  interface Window {
    configApi: {
      getConfig: typeof getConfig;
      updateConfig: typeof updateConfig;
      resetConfig: typeof resetConfig;
      isHealthy: typeof isConfigApiHealthy;
      onHealthChange: typeof onHealthChange;
      recheckHealth: typeof recheckHealth;
    };
  }
}

if (typeof window !== 'undefined') {
  window.configApi = {
    getConfig,
    updateConfig,
    resetConfig,
    isHealthy: isConfigApiHealthy,
    onHealthChange,
    recheckHealth,
  };
}
