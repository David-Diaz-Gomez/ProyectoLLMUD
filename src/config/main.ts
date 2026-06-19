/**
 * Entry point para /config.html
 * Carga estilos, monta la página de configuración.
 */
import './configStyles.css';
import { mountConfigPage } from './ConfigPage';

const root = document.getElementById('cfg-root');
if (root) {
  void mountConfigPage(root);
} else {
  console.error('[config] No se encontró #cfg-root en el DOM');
}
