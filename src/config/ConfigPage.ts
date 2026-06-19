/**
 * Página de configuración (/config.html).
 *
 * - Carga la config actual del server al montar.
 * - Mantiene un "draft" editable; los cambios se validan en vivo.
 * - Muestra diff entre current y draft antes de guardar.
 * - Save -> PUT -> refresh del cache de Ollama.ts (modelo usa la nueva config al instante).
 * - Health badge se actualiza via configApi.onHealthChange.
 */

import {
  AIConfig,
  CONFIG_SCHEMA,
  FieldDef,
  FieldErrors,
  FieldSection,
  LOCAL_DEFAULTS,
  SECTION_META,
  diffConfig,
  validateConfig,
} from './configTypes';
import {
  getConfig,
  updateConfig,
  resetConfig,
  startHealthPolling,
  isConfigApiHealthy,
  onHealthChange,
  recheckHealth,
} from './configApi';

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

const COLLAPSE_STORAGE_KEY = 'neo-config-collapsed-sections';
const ALL_SECTIONS: FieldSection[] = ['params', 'params-fixed', 'personality'];

function loadCollapsedFromStorage(): Set<FieldSection> {
  try {
    const raw = localStorage.getItem(COLLAPSE_STORAGE_KEY);
    if (!raw) return new Set(ALL_SECTIONS); // default: todas cerradas
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return new Set(arr.filter((s) => ALL_SECTIONS.includes(s)));
  } catch { /* noop */ }
  return new Set(ALL_SECTIONS);
}

function saveCollapsedToStorage(collapsed: Set<FieldSection>) {
  try {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(Array.from(collapsed)));
  } catch { /* noop */ }
}

const state = {
  current: null as AIConfig | null,     // última config confirmada por el server
  draft: {} as Record<string, unknown>, // edición en curso (mixed: string | number | boolean | string[])
  errors: {} as FieldErrors,
  isDirty: false,
  isLoading: true,
  isSaving: false,
  apiHealthy: isConfigApiHealthy(),
  collapsed: loadCollapsedFromStorage(),
  toast: { msg: '', kind: 'is-ok' as 'is-ok' | 'is-err', visible: false, timer: 0 },
};

function toggleSection(section: FieldSection) {
  if (state.collapsed.has(section)) {
    state.collapsed.delete(section);
  } else {
    state.collapsed.add(section);
  }
  saveCollapsedToStorage(state.collapsed);
  rerender();
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

export async function mountConfigPage(root: HTMLElement): Promise<void> {
  root.innerHTML = '';
  root.appendChild(renderShell());
  startHealthPolling();
  bindHealth();
  bindActions();
  bindTooltips();
  await loadInitial();
}

async function loadInitial() {
  state.isLoading = true;
  rerender();
  try {
    const cfg = await getConfig();
    state.current = cfg;
    state.draft = configToDraft(cfg);
    state.errors = {};
    state.isDirty = false;
  } catch (err) {
    showToast(`No se pudo cargar la config: ${(err as Error).message}`, 'is-err');
    // Aún así inicializamos con defaults locales para permitir edición offline.
    state.current = { ...LOCAL_DEFAULTS, source: 'fallback' } as AIConfig;
    state.draft = configToDraft(state.current);
  } finally {
    state.isLoading = false;
    rerender();
  }
}

function configToDraft(cfg: AIConfig): Record<string, unknown> {
  const d: Record<string, unknown> = {};
  for (const def of CONFIG_SCHEMA) {
    const v = (cfg as any)[def.key];
    if (def.type === 'stringList' && Array.isArray(v)) {
      d[def.key] = v.join('\n');
    } else {
      d[def.key] = v;
    }
  }
  return d;
}

function draftToPatch(draft: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const def of CONFIG_SCHEMA) {
    // Los campos readonly nunca viajan al server: el usuario no puede editarlos
    // y mandarlos podría pisar valores del configIA.json que solo cambian por
    // otros medios (cambio de modelo en el server LLM, etc.).
    if (def.readonly) continue;
    let v: unknown = draft[def.key];
    if (def.type === 'stringList' && typeof v === 'string') {
      v = v.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    }
    if (def.type === 'boolean' && typeof v !== 'boolean') {
      v = v === 'true' || v === true;
    }
    out[def.key] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

function renderShell(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'cfg-shell';
  wrap.id = 'cfg-root';
  // El contenido se reemplaza en rerender()
  wrap.innerHTML = `
    <div class="cfg-loading" id="cfg-loading-placeholder">Cargando configuración…</div>
  `;
  return wrap;
}

function rerender() {
  const root = document.getElementById('cfg-root');
  if (!root) return;

  if (state.isLoading) {
    root.innerHTML = `<div class="cfg-loading">Cargando configuración…</div>`;
    return;
  }

  const cfg = state.current!;
  const changedKeys = state.isDirty && cfg
    ? diffConfig(cfg, draftToPatch(state.draft) as Partial<AIConfig>)
    : [];

  root.innerHTML = `
    <header class="cfg-header">
      <div>
        <h1 class="cfg-title">Configuración de IA</h1>
        <div class="cfg-subtitle">Edita los parámetros que la app envía al modelo. Cambios aplican al instante.</div>
      </div>
      <div class="cfg-header-actions">
        <span id="cfg-health" class="cfg-health ${state.apiHealthy ? 'is-ok' : 'is-bad'}">
          <span class="cfg-health-dot"></span>
          <span class="cfg-health-text">${state.apiHealthy ? 'API OK' : 'API caída'}</span>
        </span>
        <a class="cfg-back-link" href="./">← Volver</a>
      </div>
    </header>

    <div class="cfg-source-banner ${cfg.source === 'server' ? 'is-server' : 'is-fallback'}">
      ${cfg.source === 'server'
        ? '✅ Config activa proviene de <code>Python/configIA.json</code> vía Flask (puerto 5002).'
        : '⚠️ Config en modo FALLBACK local. El server Flask no responde o devolvió error. Los cambios se podrán editar pero no se guardarán hasta que la API esté disponible.'}
    </div>

    ${changedKeys.length > 0 ? renderDiff(changedKeys) : ''}

    ${renderSection('params', 'params')}
    ${renderSection('params-fixed', 'params-fixed')}
    ${renderSection('personality', 'personality')}

    <div class="cfg-actions">
      <button class="cfg-btn" id="cfg-btn-revert" ${!state.isDirty || state.isSaving ? 'disabled' : ''}>Descartar cambios</button>
      <button class="cfg-btn cfg-btn-danger" id="cfg-btn-reset" ${state.isSaving ? 'disabled' : ''}>Restaurar defaults</button>
      <button class="cfg-btn cfg-btn-primary" id="cfg-btn-save" ${!state.isDirty || state.isSaving || Object.keys(state.errors).length > 0 ? 'disabled' : ''}>
        ${state.isSaving ? 'Guardando…' : 'Guardar cambios'}
      </button>
    </div>

    <div id="cfg-toast" class="cfg-toast ${state.toast.visible ? 'is-visible ' + state.toast.kind : ''}">
      <div class="cfg-toast-msg">${escapeHtml(state.toast.msg)}</div>
      ${state.toast.visible && state.toast.kind === 'is-err'
        ? '<button type="button" id="cfg-btn-retry" class="cfg-toast-btn">↻ Reintentar</button>'
        : ''}
    </div>
  `;

  bindFields();
}

function renderDiff(changedKeys: (keyof AIConfig)[]): string {
  const cfg = state.current!;
  const patch = draftToPatch(state.draft);
  const items = changedKeys.map((k) => {
    const from = (cfg as any)[k];
    const to = (patch as any)[k];
    return `<li><strong>${k}</strong>: <span class="from">${escapeHtml(formatVal(from))}</span> → <span class="to">${escapeHtml(formatVal(to))}</span></li>`;
  }).join('');
  return `
    <div class="cfg-diff">
      <h3>Cambios pendientes (${changedKeys.length})</h3>
      <ul>${items}</ul>
    </div>
  `;
}

function renderCard(def: FieldDef): string {
  const value = state.draft[def.key];
  const err = state.errors[def.key];
  const current = state.current ? (state.current as any)[def.key] : undefined;
  const isDirty = state.isDirty && JSON.stringify(value) !== JSON.stringify(current);
  const fullWidth = def.type === 'longtext' || def.key === 'system_prompt';

  const ro = !!def.readonly;
  const roAttr = ro ? 'disabled' : '';

  let input = '';
  switch (def.type) {
    case 'number':
      input = `<input
        class="cfg-input" type="number"
        data-key="${def.key}" data-type="number"
        value="${value ?? ''}"
        min="${def.min ?? ''}" max="${def.max ?? ''}" step="${def.step ?? 'any'}"
        ${roAttr} />`;
      break;
    case 'text':
      input = `<input
        class="cfg-input" type="text"
        data-key="${def.key}" data-type="text"
        value="${escapeAttr(String(value ?? ''))}"
        ${roAttr} />`;
      break;
    case 'longtext':
      input = `<textarea
        class="cfg-textarea"
        data-key="${def.key}" data-type="longtext"
        rows="${def.rows ?? 8}"
        ${roAttr}>${escapeHtml(String(value ?? ''))}</textarea>`;
      break;
    case 'boolean':
      input = `<label class="cfg-checkbox">
        <input type="checkbox" data-key="${def.key}" data-type="boolean" ${value ? 'checked' : ''} ${roAttr} />
        <span>${value ? 'Activado' : 'Desactivado'}</span>
      </label>`;
      break;
    case 'stringList':
      input = `<textarea
        class="cfg-textarea"
        data-key="${def.key}" data-type="stringList"
        rows="4"
        placeholder="${def.placeholder ?? ''}"
        ${roAttr}>${escapeHtml(String(value ?? ''))}</textarea>`;
      break;
  }

  const currentDisplay = isDirty
    ? `<div class="cfg-current-value">Actual: <strong>${escapeHtml(formatVal(current))}</strong></div>`
    : '';

  const lockBadge = ro
    ? `<span class="cfg-lock-badge" title="${escapeAttr(def.readonlyReason || 'Campo bloqueado')}">🔒 Fijo</span>`
    : '';

  const lockNote = ro && def.readonlyReason
    ? `<div class="cfg-lock-note">${escapeHtml(def.readonlyReason)}</div>`
    : '';

  return `
    <div class="cfg-card ${isDirty ? 'is-dirty' : ''} ${err ? 'is-error' : ''} ${ro ? 'is-locked' : ''} ${fullWidth ? 'cfg-card-full' : ''}">
      <label class="cfg-field-label" for="cfg-field-${def.key}">
        <span class="cfg-field-label-text">${escapeHtml(def.label)}</span>
        <span class="cfg-field-key">${def.key}</span>
        ${lockBadge}
        <span class="cfg-tooltip" tabindex="0" role="button" aria-label="Más información sobre ${escapeAttr(def.label)}">
          <span class="cfg-tooltip-icon" aria-hidden="true">i</span>
          <span class="cfg-tooltip-bubble" role="tooltip">${escapeHtml(def.tooltip)}</span>
        </span>
      </label>
      ${input}
      <div class="cfg-error-msg">${err ? escapeHtml(err) : ''}</div>
      ${currentDisplay}
      ${def.helper ? `<div class="cfg-field-helper">${escapeHtml(def.helper)}</div>` : ''}
      ${lockNote}
    </div>
  `;
}

function renderSection(section: FieldSection, domId: string): string {
  const meta = SECTION_META[section];
  const fields = CONFIG_SCHEMA.filter((f) => f.section === section);
  const isCollapsed = state.collapsed.has(section);
  const fieldsCount = fields.length;
  const sectionId = `cfg-toggle-${section}`;
  return `
    <section class="cfg-section cfg-section--${section} ${isCollapsed ? 'is-collapsed' : ''}" id="cfg-section-${domId}">
      <header class="cfg-section-header">
        <button
          type="button"
          class="cfg-section-toggle"
          id="${sectionId}"
          aria-expanded="${!isCollapsed}"
          aria-controls="cfg-section-body-${domId}"
          data-section="${section}"
        >
          <span class="cfg-section-chevron" aria-hidden="true">▸</span>
          <span class="cfg-section-titles">
            <h2 class="cfg-section-title">${escapeHtml(meta.title)}</h2>
            <p class="cfg-section-subtitle">${escapeHtml(meta.subtitle)}</p>
          </span>
          <span class="cfg-section-count">${fieldsCount} ${fieldsCount === 1 ? 'campo' : 'campos'}</span>
        </button>
      </header>
      <div class="cfg-section-body" id="cfg-section-body-${domId}" ${isCollapsed ? 'hidden' : ''}>
        <div class="cfg-grid">
          ${fields.map((def) => renderCard(def)).join('')}
        </div>
      </div>
    </section>
  `;
}

// ---------------------------------------------------------------------------
// Bindings
// ---------------------------------------------------------------------------

function bindFields() {
  const root = document.getElementById('cfg-root');
  if (!root) return;
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-key]').forEach((el) => {
    const key = el.dataset.key!;
    const type = el.dataset.type!;
    const event = (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'text' && (el as HTMLInputElement).type !== 'number') ? 'change' : 'input';
    el.addEventListener(event, () => {
      let v: unknown;
      if (type === 'boolean') {
        v = (el as HTMLInputElement).checked;
      } else if (type === 'number') {
        const raw = (el as HTMLInputElement).value;
        v = raw === '' ? NaN : parseFloat(raw);
      } else {
        v = (el as HTMLTextAreaElement | HTMLInputElement).value;
      }
      state.draft[key] = v;
      validateDraft();
      // Toggle del label del checkbox sin rerender completo
      if (type === 'boolean') {
        const span = el.parentElement?.querySelector('span');
        if (span) span.textContent = v ? 'Activado' : 'Desactivado';
      }
      // Marcar dirty y re-render para actualizar highlights (sin perder foco si es posible)
      const wasDirty = state.isDirty;
      const cfg = state.current!;
      state.isDirty = draftHasChanges(cfg, state.draft);
      if (state.isDirty !== wasDirty || true) {
        // Re-render pero preservando foco + caret
        const active = document.activeElement as HTMLElement | null;
        const key = active?.getAttribute?.('data-key');
        const selStart = (active as HTMLInputElement | HTMLTextAreaElement | null)?.selectionStart ?? null;
        const selEnd   = (active as HTMLInputElement | HTMLTextAreaElement | null)?.selectionEnd ?? null;
        rerender();
        if (key) {
          const newEl = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
          if (newEl) {
            newEl.focus();
            if (selStart != null && selEnd != null && 'setSelectionRange' in newEl) {
              try { (newEl as HTMLInputElement).setSelectionRange(selStart, selEnd); } catch { /* noop */ }
            }
          }
        }
      }
    });
  });
}

function bindActions() {
  document.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;

    // Botones de acción
    if (t.id === 'cfg-btn-save')   await onSave();
    if (t.id === 'cfg-btn-revert') onRevert();
    if (t.id === 'cfg-btn-reset')  await onReset();

    // Botón "Reintentar" en toast de error
    if (t.id === 'cfg-btn-retry') await onSave();

    // Toggle por sección (match por data-section o por id)
    const sectionBtn = t.closest('.cfg-section-toggle') as HTMLElement | null;
    if (sectionBtn) {
      const sec = sectionBtn.dataset.section as FieldSection | undefined;
      if (sec && ALL_SECTIONS.includes(sec)) {
        toggleSection(sec);
        return;
      }
    }
  });
}

/**
 * Toggle de tooltips en tap (kioskos sin hover).
 * - Click en el icono `i` alterna el estado abierto.
 * - Click fuera de cualquier tooltip cierra los abiertos.
 * - Hover sigue funcionando por CSS para usuarios con mouse.
 * - Escape también cierra.
 */
function bindTooltips() {
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const insideTooltip = target.closest('.cfg-tooltip') as HTMLElement | null;

    if (insideTooltip) {
      // Si el click fue dentro del icono/bubble, toggle
      e.stopPropagation();
      const wasOpen = insideTooltip.classList.contains('is-open');
      // Cerrar todos
      document.querySelectorAll('.cfg-tooltip.is-open').forEach((el) => el.classList.remove('is-open'));
      // Abrir el actual si no estaba abierto
      if (!wasOpen) insideTooltip.classList.add('is-open');
      return;
    }

    // Click fuera: cerrar todos
    document.querySelectorAll('.cfg-tooltip.is-open').forEach((el) => el.classList.remove('is-open'));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.cfg-tooltip.is-open').forEach((el) => el.classList.remove('is-open'));
    }
  });
}

function bindHealth() {
  onHealthChange((healthy) => {
    state.apiHealthy = healthy;
    const el = document.getElementById('cfg-health');
    if (el) {
      el.classList.toggle('is-ok', healthy);
      el.classList.toggle('is-bad', !healthy);
      const txt = el.querySelector('.cfg-health-text');
      if (txt) txt.textContent = healthy ? 'API OK' : 'API caída';
    }
  });
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function onSave(): Promise<void> {
  if (Object.keys(state.errors).length > 0) {
    showToast('Hay errores de validación. Corregilos antes de guardar.', 'is-err');
    return;
  }
  if (!state.isDirty) return;
  state.isSaving = true;
  rerender();

  const patch = draftToPatch(state.draft);

  // Primer intento
  let firstError: Error | null = null;
  try {
    const updated = await updateConfig(patch as any);
    await onSaveSuccess(updated);
    return;
  } catch (err) {
    firstError = err as Error;
  }

  // Falló. Hacer un recheck de salud (puede haber sido un blip transitorio)
  // y reintentar una vez antes de mostrar error al usuario.
  console.warn('[config] Save falló, reintentando tras health check…', firstError);
  const stillDown = !(await recheckHealth());
  if (stillDown) {
    state.isSaving = false;
    showErrorToast(firstError?.message || 'Error desconocido');
    rerender();
    return;
  }

  // El server responde ahora. Reintentar el save.
  try {
    const updated = await updateConfig(patch as any);
    await onSaveSuccess(updated);
  } catch (err) {
    state.isSaving = false;
    showErrorToast((err as Error).message);
    rerender();
  }
}

/** Avisa a otras pestañas (p.ej. el chat en index.html) que la config cambió. */
function notifyConfigUpdated(): void {
  try {
    localStorage.setItem('caldas_config_updated', String(Date.now()));
  } catch {
    /* localStorage puede fallar en modo privado; no es crítico. */
  }
}

async function onSaveSuccess(updated: AIConfig) {
  state.current = { ...updated, source: 'server' };
  state.draft = configToDraft(state.current);
  state.errors = {};
  state.isDirty = false;
  state.isSaving = false;
  // config.html es un documento aparte de index.html (el chat) — esta es
  // la señal para que, si el chat está abierto en otra pestaña, recargue
  // su config en caliente (ver el listener de "storage" en Ollama.ts).
  notifyConfigUpdated();
  showToast('Configuración guardada.', 'is-ok');
  rerender();
}

function onRevert() {
  if (!state.current) return;
  state.draft = configToDraft(state.current);
  state.errors = {};
  state.isDirty = false;
  rerender();
}

async function onReset() {
  if (!confirm('¿Restaurar todos los parámetros a los defaults? Esta acción no se puede deshacer.')) return;
  state.isSaving = true;
  rerender();
  try {
    const fresh = await resetConfig();
    state.current = { ...fresh, source: 'server' };
    state.draft = configToDraft(state.current);
    state.errors = {};
    state.isDirty = false;
    notifyConfigUpdated();
    showToast('Defaults restaurados.', 'is-ok');
  } catch (err) {
    showToast(`Error al restaurar: ${(err as Error).message}`, 'is-err');
  } finally {
    state.isSaving = false;
    rerender();
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function validateDraft() {
  const patch = draftToPatch(state.draft);
  const result = validateConfig(patch);
  state.errors = result.errors;
  return result;
}

function draftHasChanges(cfg: AIConfig, draft: Record<string, unknown>): boolean {
  for (const def of CONFIG_SCHEMA) {
    // Los readonly nunca pueden estar dirty (el input está disabled)
    if (def.readonly) continue;
    const a = (cfg as any)[def.key];
    let b: unknown = draft[def.key];
    if (def.type === 'stringList') {
      b = typeof b === 'string' ? b.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : b;
      if (Array.isArray(b) && Array.isArray(a)) {
        if (a.length !== (b as string[]).length) return true;
        for (let i = 0; i < a.length; i++) if (a[i] !== (b as string[])[i]) return true;
        continue;
      }
    }
    if (def.type === 'boolean') b = !!b;
    if (def.type === 'number' && typeof b === 'string') b = parseFloat(b as string);
    if (a !== b) return true;
  }
  return false;
}

function formatVal(v: unknown): string {
  if (v === undefined) return '—';
  if (v === null) return 'null';
  if (typeof v === 'string') return v.length > 80 ? v.slice(0, 77) + '…' : `"${v}"`;
  if (Array.isArray(v)) return `[${v.join(', ')}]`;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}

function showToast(msg: string, kind: 'is-ok' | 'is-err') {
  state.toast = { msg, kind, visible: true, timer: window.setTimeout(() => {
    state.toast.visible = false;
    rerender();
  }, 3000) };
  rerender();
}

function showErrorToast(message: string) {
  // Toast persistente (sin auto-hide) con botón "Reintentar"
  if (state.toast.timer) clearTimeout(state.toast.timer);
  state.toast = {
    msg: `${message} — Reintentá o verificá que el panel NEO siga ejecutándose.`,
    kind: 'is-err',
    visible: true,
    timer: 0,
  };
  rerender();
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s);
}
