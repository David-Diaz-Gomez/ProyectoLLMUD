"""
Servidor Flask para servir y persistir la configuración del modelo de IA.

Lee/escribe `configIA.json` (mismo directorio). Auto-crea el archivo con los
defaults embebidos si no existe. Pensado para correr en `127.0.0.1:5002`
arrancado por `Ejecutable.py` como los otros servidores locales (STT, TTS).

Rutas:
  GET  /api/config          -> devuelve la config actual
  PUT  /api/config          -> reemplaza la config (JSON body)
  POST /api/config/reset    -> restaura defaults
  GET  /api/config/health   -> healthcheck simple
"""

import json
import os
import threading
from copy import deepcopy

from flask import Flask, jsonify, request
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

# Ruta del JSON de config: junto a este script (compatible con PyInstaller frozen
# porque __file__ apunta dentro de _MEIPASS).
CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "configIA.json")

# Lock para serializar lecturas/escrituras concurrentes del archivo.
_lock = threading.Lock()

DEFAULTS = {
    "model": "qwen3.5:4b",
    "temperature": 0.7,
    "top_p": 0.95,
    "top_k": 20,
    "max_tokens": 1024,
    "repeat_penalty": 1.1,
    "stream": True,
    "include_usage": True,
    "stop": ["<|im_end|>", "<|endoftext|>"],
    "embeddings_model": "nomic-embed-text-v2-moe",
    "retrieval_top_k": 1,
    "system_prompt": "",
    "use_browser_speech": False,
}


def _load_from_disk() -> dict:
    """Lee el JSON de disco. Si no existe o está corrupto, devuelve defaults."""
    if not os.path.exists(CONFIG_PATH):
        return deepcopy(DEFAULTS)
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            return deepcopy(DEFAULTS)
        # Mezcla con defaults para tolerar claves faltantes tras actualizaciones.
        merged = deepcopy(DEFAULTS)
        merged.update(data)
        return merged
    except (json.JSONDecodeError, OSError) as e:
        print(f"[CONFIG] Archivo corrupto o ilegible ({e}). Usando defaults.")
        return deepcopy(DEFAULTS)


def _write_to_disk(data: dict) -> None:
    """Escribe el JSON de forma atómica (tmp + replace) para evitar cortes."""
    tmp_path = CONFIG_PATH + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, CONFIG_PATH)


def _bootstrap_if_missing() -> None:
    """Crea configIA.json con defaults la primera vez que arranca el server."""
    if not os.path.exists(CONFIG_PATH):
        print(f"[CONFIG] No existe {CONFIG_PATH}. Creando con defaults.")
        _write_to_disk(deepcopy(DEFAULTS))


@app.route("/api/config/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


@app.route("/api/config", methods=["GET"])
def get_config():
    with _lock:
        data = _load_from_disk()
    return jsonify(data)


@app.route("/api/config", methods=["PUT"])
def put_config():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Body debe ser un objeto JSON"}), 400

    # Validaciones mínimas. Si algo no encaja, devolvemos 400 sin tocar disco.
    numeric_fields = {
        "temperature": (0.0, 2.0),
        "top_p": (0.0, 1.0),
        "top_k": (1, 200),
        "max_tokens": (1, 32768),
        "repeat_penalty": (0.0, 2.0),
        "retrieval_top_k": (1, 10),
    }
    for key, (lo, hi) in numeric_fields.items():
        if key in payload:
            v = payload[key]
            if not isinstance(v, (int, float)) or not (lo <= float(v) <= hi):
                return jsonify({"error": f"{key} fuera de rango [{lo}, {hi}]"}), 400

    for key in ("model", "embeddings_model"):
        if key in payload and not isinstance(payload[key], str):
            return jsonify({"error": f"{key} debe ser string"}), 400

    if "system_prompt" in payload and not isinstance(payload["system_prompt"], str):
        return jsonify({"error": "system_prompt debe ser string"}), 400

    if "use_browser_speech" in payload and not isinstance(payload["use_browser_speech"], bool):
        return jsonify({"error": "use_browser_speech debe ser true o false"}), 400

    with _lock:
        current = _load_from_disk()
        current.update(payload)
        _write_to_disk(current)
    return jsonify(current)


@app.route("/api/config/reset", methods=["POST"])
def reset_config():
    with _lock:
        _write_to_disk(deepcopy(DEFAULTS))
    return jsonify(deepcopy(DEFAULTS))


if __name__ == "__main__":
    _bootstrap_if_missing()
    # Mismo patrón que stt_server/tts_server: 127.0.0.1, sin reloader, sin debug.
    app.run(host="127.0.0.1", port=5002, debug=False, use_reloader=False)
