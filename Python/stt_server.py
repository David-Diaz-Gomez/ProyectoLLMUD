import os
from datetime import datetime
import threading
from flask import Flask, request, jsonify
from flask_cors import CORS
from vosk import KaldiRecognizer
import wave
import io
import json

from stt_model import load_model

try:
    from flask_sock import Sock
except ImportError:
    Sock = None

app = Flask(__name__)
CORS(app)
sock = Sock(app) if Sock else None

if Sock is None:
    print("Warning: flask-sock is not installed; /stt websocket is disabled.")

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SAMPLE_RATE = 16000

USUARIOS_FILE = os.path.join(BASE_DIR, "src", "Json", "usuarios.json")
usuarios_lock = threading.Lock()


def _read_usuarios():
    try:
        with open(USUARIOS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except (FileNotFoundError, json.JSONDecodeError):
        return []


def _write_usuarios(data):
    os.makedirs(os.path.dirname(USUARIOS_FILE), exist_ok=True)
    with open(USUARIOS_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

# Descargar modelo al iniciar si no existe
model = None
try:
    model = load_model(BASE_DIR)
except Exception as e:
    print(f"Error al cargar el modelo offline de STT: {e}")

if sock:
    @sock.route('/stt')
    def stt_stream(ws):
        if model is None:
            ws.send(json.dumps({"type": "error", "message": "Modelo STT no cargado"}))
            return

        rec = KaldiRecognizer(model, SAMPLE_RATE)
        rec.SetWords(False)
        last_partial = ""

        while True:
            data = ws.receive()
            if data is None:
                break

            if isinstance(data, str):
                try:
                    msg = json.loads(data)
                except json.JSONDecodeError:
                    msg = {"event": data}

                if msg.get("event") == "end":
                    final_result = json.loads(rec.FinalResult())
                    final_text = final_result.get("text", "")
                    ws.send(json.dumps({"type": "final", "text": final_text}))
                    rec = KaldiRecognizer(model, SAMPLE_RATE)
                    rec.SetWords(False)
                    last_partial = ""
                    continue
                continue

            if isinstance(data, bytearray):
                data = bytes(data)

            if rec.AcceptWaveform(data):
                part_result = json.loads(rec.Result())
                text = part_result.get("text", "")
                if text:
                    ws.send(json.dumps({"type": "final", "text": text}))
                    last_partial = ""
            else:
                partial_result = json.loads(rec.PartialResult())
                partial = partial_result.get("partial", "")
                if partial and partial != last_partial:
                    last_partial = partial
                    ws.send(json.dumps({"type": "partial", "text": partial}))

@app.route('/transcribe', methods=['POST'])
def transcribe():
    if model is None:
        return jsonify({'error': 'Modelo STT no cargado'}), 500
    if 'audio' not in request.files:
        return jsonify({'error': 'No audio file'}), 400
    
    audio_file = request.files['audio']
    audio_data = audio_file.read()
    
    try:
        wf = wave.open(io.BytesIO(audio_data), "rb")
    except wave.Error as e:
        return jsonify({'error': f'Invalid WAV format: {e}'}), 400
        
    if wf.getnchannels() != 1 or wf.getsampwidth() != 2 or wf.getcomptype() != "NONE":
        return jsonify({'error': 'El audio debe ser WAV formato mono PCM 16-bit.'}), 400

    rec = KaldiRecognizer(model, wf.getframerate())
    rec.SetWords(False)
    
    results = []
    while True:
        data = wf.readframes(4000)
        if len(data) == 0:
            break
        if rec.AcceptWaveform(data):
            part_result = json.loads(rec.Result())
            results.append(part_result.get("text", ""))
    
    part_result = json.loads(rec.FinalResult())
    results.append(part_result.get("text", ""))
    
    text = " ".join([r for r in results if r]).strip()
    return jsonify({'text': text})

@app.route('/api/usuarios', methods=['GET'])
def get_usuarios():
    with usuarios_lock:
        return jsonify(_read_usuarios())


@app.route('/api/usuarios', methods=['POST'])
def add_usuario():
    body = request.get_json(silent=True) or {}
    nuevo = {
        "nombre": body.get("nombre", ""),
        "email": body.get("email", ""),
        "empresa": body.get("empresa", ""),
        "fecha": datetime.now().isoformat(),
    }

    with usuarios_lock:
        usuarios = _read_usuarios()
        usuarios.append(nuevo)
        _write_usuarios(usuarios)

    return jsonify(nuevo), 201


@app.route('/api/usuarios', methods=['DELETE'])
def delete_usuarios():
    with usuarios_lock:
        _write_usuarios([])
    return jsonify([])


if __name__ == '__main__':
    # Usar puerto 5000 de forma local
    app.run(host='127.0.0.1', port=5000, debug=False)
