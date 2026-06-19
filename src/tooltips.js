// tooltips.js
const shownTooltips = new Set();
const activeTooltipElements = [];
const tooltipAnimationFrames = new Map();
const tooltipTimeouts = new Map();
const persistentTooltips = new Set();
const tooltipTextMap = new Map();

// --- Funciones de show existentes ---
export function showTooltip(targetEl, text, position = 'bottom') {
    if (shownTooltips.has(text)) {
        console.log(`[showTooltip] Tooltip ya mostrado para "${text}". Ignorando.`);
        return;
    }
    shownTooltips.add(text);

    const tip = document.createElement('div');
    tip.className = `tooltip tooltip-${position}`;
    tip.textContent = text;
    document.body.appendChild(tip);

    tip.style.zIndex = '1050';

    activeTooltipElements.push(tip);
    tooltipTextMap.set(text, tip);

    function updatePosition() {
        if (!document.body.contains(tip)) {
            console.log("[updatePosition] Tooltip ya no está en el DOM, cancelando animación.", text);
            cancelAnimationFrame(tooltipAnimationFrames.get(tip));
            tooltipAnimationFrames.delete(tip);
            return;
        }
        const tipRect = tip.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();

        let left, top;

        switch (position) {
            case 'top':
                left = elRect.left + (elRect.width - tipRect.width) / 2;
                top = elRect.top - tipRect.height - 12;
                break;
            case 'right':
                left = elRect.right + 12;
                top = elRect.top + (elRect.height - tipRect.height) / 2;
                break;
            case 'left':
                left = elRect.left - tipRect.width - 12;
                top = elRect.top + (elRect.height - tipRect.height) / 2;
                break;
            case 'bottom':
            default:
                left = elRect.left + (elRect.width - tipRect.width) / 2;
                top = elRect.bottom + 12;
                break;
        }

        tip.style.left = `${left}px`;
        tip.style.top = `${top}px`;
    }

    let animationFrameId;
    function loop() {
        animationFrameId = requestAnimationFrame(loop);
        tooltipAnimationFrames.set(tip, animationFrameId);
        updatePosition();
    }

    loop();

    requestAnimationFrame(() => tip.classList.add('show'));

    if (!persistentTooltips.has(text)) {
        const timeoutId = setTimeout(() => {
            console.log(`[showTooltip] Timeout activado para ocultar tooltip: "${text}"`);
            _hideTooltipElement(tip, text);
        }, 3000);
        tooltipTimeouts.set(tip, timeoutId);
    }
}

export function showPersistentTooltip(targetEl, text, position = 'bottom') {
    persistentTooltips.add(text);
    showTooltip(targetEl, text, position);
}

function _hideTooltipElement(tip, text) {
    console.log(`[_hideTooltipElement] Intentando ocultar tooltip "${text}". Elemento:`, tip);

    if (!tip || !tip.parentNode || !tip.classList.contains('show')) {
        console.warn(`[_hideTooltipElement] Tooltip "${text}" ya oculto o no en el DOM. Limpiando referencias.`, tip);
        if (tip && tip.parentNode) {
            tip.parentNode.removeChild(tip);
            console.log(`[_hideTooltipElement] REMOCIÓN FORZADA exitosa para tooltip.`, text);
        }
        _cleanTooltipReferences(tip, text);
        return;
    }

    tip.classList.remove('show');
    tip.style.opacity = '0';
    tip.style.pointerEvents = 'none';

    _cleanTooltipReferences(tip, text);

    setTimeout(() => {
        if (tip && tip.parentNode) {
            tip.parentNode.removeChild(tip);
            console.log(`[_hideTooltipElement] Tooltip "${text}" removido del DOM.`);
        } else {
            console.warn(`[_hideTooltipElement] Tooltip "${text}" ya no está en el DOM o no tiene padre al intentar remover (setTimeout).`);
        }
    }, 300);
}

// Helper para limpiar las referencias de un tooltip
function _cleanTooltipReferences(tip, text) {
    if (!tip) return;

    if (tooltipAnimationFrames.has(tip)) {
        cancelAnimationFrame(tooltipAnimationFrames.get(tip));
        tooltipAnimationFrames.delete(tip);
        console.log(`[_cleanTooltipReferences] requestAnimationFrame cancelado para "${text}"`);
    }
    if (tooltipTimeouts.has(tip)) {
        clearTimeout(tooltipTimeouts.get(tip));
        tooltipTimeouts.delete(tip);
        console.log(`[_cleanTooltipReferences] setTimeout cancelado para "${text}"`);
    }
    shownTooltips.delete(text);
    const index = activeTooltipElements.indexOf(tip);
    if (index > -1) {
        activeTooltipElements.splice(index, 1);
    }
    tooltipTextMap.delete(text);
    persistentTooltips.delete(text);
}

/**
 * Función principal para ocultar todos los tooltips.
 * Esta función consolida toda la limpieza.
 */
export function hideAllTooltips() {
  // 1. Elimina cualquier tooltip que siga en el DOM
  document.querySelectorAll('.tooltip').forEach(tip => {
    if (tip.parentNode) tip.parentNode.removeChild(tip);
  });

  // 2. Resetea las colecciones internas
  shownTooltips.clear();
  activeTooltipElements.length = 0;
  tooltipAnimationFrames.clear();
  tooltipTimeouts.clear();
  tooltipTextMap.clear();
  persistentTooltips.clear();
}
