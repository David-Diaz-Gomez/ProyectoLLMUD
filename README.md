# Caldas — Asistente Virtual 3D con IA Conversacional Local

Demo de portafolio: un asistente virtual con avatar 3D animado, entrada y
salida por voz, y un modelo de lenguaje (LLM) corriendo **100% en local**
—sin depender de ninguna API en la nube—, construido sobre un stack
TypeScript + Three.js en el frontend y Python en el backend.

El contenido de ejemplo (nombre "Caldas", Universidad Distrital Francisco
José de Caldas) es **ficticio**, usado únicamente para mostrar el
funcionamiento técnico del sistema.

![Stack](https://img.shields.io/badge/TypeScript-007ACC?style=flat&logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-black?style=flat&logo=three.js&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white)
![Python](https://img.shields.io/badge/Python-3776AB?style=flat&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-000000?style=flat&logo=flask&logoColor=white)

---

## Características

- **Avatar 3D animado** (Three.js) con animaciones de espera y habla,
  encuadre de cámara responsive (móvil, tablet, desktop, kiosko).
- **Voz de entrada (STT)**: reconocimiento de voz local (Vosk, sin
  internet) o, alternativamente, el motor de voz del navegador
  (Web Speech API de Chrome/Edge) — configurable desde un panel propio.
- **Voz de salida (TTS)**: síntesis de voz local en streaming.
- **LLM 100% local**: inferencia con [llama.cpp](https://github.com/ggml-org/llama.cpp)
  sobre un modelo Qwen cuantizado — sin enviar datos a terceros.
- **RAG (Retrieval-Augmented Generation)**: embeddings locales (nomic-embed)
  para enriquecer las respuestas con contenido propio.
- **Chat persistente**: la conversación se acumula turno a turno en una
  burbuja que crece con el contenido.
- **Tutorial guiado interactivo** (intro.js) que resalta los controles
  reales de la interfaz y avanza solo con acciones reales del usuario.
- **Panel de configuración** en vivo para ajustar los parámetros del
  modelo (temperatura, top-p, system prompt, etc.) sin tocar código.
- **Layout responsive real**: grid de 2 columnas en desktop, apilado en
  móvil y en kiosko vertical (mismo diseño, distinta escala).

## Stack técnico

| Capa | Tecnología |
|---|---|
| Frontend | TypeScript + Vite (sin framework de UI), Three.js |
| Tour guiado | [intro.js](https://introjs.com/) |
| Backend | Python 3 + Flask (servidores independientes por función) |
| Voz → texto | [Vosk](https://alphacephei.com/vosk/) (offline) o Web Speech API |
| Texto → voz | Modelo TTS local servido vía Flask |
| LLM | [llama.cpp](https://github.com/ggml-org/llama.cpp) (`llama-server`), modelo Qwen GGUF |
| Embeddings / RAG | `nomic-embed-text` GGUF vía llama.cpp |

## Arquitectura

```
Frontend (Vite + TypeScript, sin framework)
├── src/ThreeJS/        Escena 3D, cámara, animaciones (Three.js)
├── src/recorder.js     Captura de voz, integración STT (local o navegador)
├── src/Ollama.ts       Cliente HTTP hacia el LLM (API compatible OpenAI)
├── src/Parametros.ts   System prompt y configuración del agente
├── src/tutorial.js     Tutorial guiado (máquina de estados + intro.js)
├── src/config/         Panel de configuración del modelo (config.html)
└── src/CSS/            Estilos, organizados por componente

Backend (Python, procesos locales independientes)
├── Python/Ejecutable.py     Panel de control (arranca/detiene todo)
├── Python/stt_server.py     Voz → texto (Vosk), puerto 5000
├── Python/tts_server.py     Texto → voz, puerto 5001
├── Python/config_server.py  Configuración del modelo, puerto 5002
└── LLM/                     llama-server.exe + modelos .gguf (LLM + embeddings)
```

Documentación técnica completa (cómo modificar cada pieza, decisiones de
diseño, troubleshooting) en **[MANUAL_TECNICO.md](MANUAL_TECNICO.md)**.

## Requisitos previos

- [Node.js](https://nodejs.org/) 18 o superior
- [Python](https://www.python.org/) 3.10 o superior
- Windows (el panel de control y los scripts `.bat` están pensados para
  Windows; el frontend en sí es multiplataforma)
- ~3.5 GB de espacio en disco libre para los modelos de IA (ver siguiente
  sección)
- Opcional pero recomendado: GPU NVIDIA con drivers CUDA, para que el LLM
  responda más rápido (también funciona en CPU, más lento)

## Instalación

```bash
git clone https://github.com/David-Diaz-Gomez/ProyectoLLMUD.git
cd ProyectoLLMUD
npm install
pip install -r requirements.txt
```

### Obtener los modelos de IA (no incluidos en este repositorio)

Por límites de tamaño de GitHub, **los modelos de IA no están incluidos**
en este repositorio. Hay que descargarlos manualmente (son pesos
públicos y abiertos, no son código de este proyecto) y colocarlos en las
rutas indicadas:

| Modelo | Para qué sirve | Dónde buscarlo | Dónde colocarlo |
|---|---|---|---|
| LLM (Qwen, cuantizado `.gguf`, formato `Q4_K_M` o similar) | Generar las respuestas del chat | Busca `Qwen GGUF` en [Hugging Face](https://huggingface.co/models) (cualquier modelo Qwen en formato GGUF compatible con llama.cpp sirve) | `LLM/Qwen3.5-4B/` |
| Embeddings (`nomic-embed-text` en formato `.gguf`) | Búsqueda de contexto (RAG) | Busca `nomic-embed-text GGUF` en Hugging Face | `LLM/nomic/` |
| Vosk (reconocimiento de voz español) | Voz a texto local, sin internet | Modelo `vosk-model-small-es` en la [página oficial de modelos de Vosk](https://alphacephei.com/vosk/models) | Raíz del proyecto, carpeta `vosk-model-small-es-0.42/` |
| `llama-server.exe` + DLLs de llama.cpp | Motor de inferencia | [Releases de llama.cpp](https://github.com/ggml-org/llama.cpp/releases) (build para Windows con soporte CUDA si tienes GPU NVIDIA) | `LLM/` (junto a los `.bat` ya incluidos) |

> Si tu PC no tiene GPU o prefieres no lidiar con llama.cpp, podés apuntar
> `src/Ollama.ts` a un proveedor de IA compatible con la API de OpenAI
> (cambiando `LLM_BASE_URL`/`EMBED_BASE_URL`/`apiKey`) — el resto del
> código no cambia. Ver detalles en `MANUAL_TECNICO.md`.

Después de colocar los modelos, ajustá el nombre exacto de archivo en
`LLM/Qwen3.5-4B.bat` y `LLM/nomic.bat` si no coincide con el que
descargaste.

## Cómo correrlo

**Opción rápida (recomendada):**

1. Doble clic en `iniciar.bat`.
2. En el panel que se abre, pulsa **▶ Iniciar Caldas**.
3. Pulsa **🌐 Abrir Navegador**.

**Manual (para desarrollo):**

```bash
npm run dev
```

Y por separado, los servidores Python que necesites (`python Python/stt_server.py`, etc.) — ver `MANUAL_TECNICO.md` para el detalle de cada puerto.

## Documentación

- **[MANUAL_TECNICO.md](MANUAL_TECNICO.md)** — arquitectura a fondo, cómo
  modificar cada componente, cómo regenerar el RAG, cómo empaquetar para
  distribución, y decisiones de diseño documentadas.

## Licencia

Proyecto de portafolio personal — uso libre con fines de aprendizaje. El
contenido institucional ("Caldas", Universidad Distrital) es ficticio y
se usa solo como demo.

## Autor

**David Díaz Gómez**
