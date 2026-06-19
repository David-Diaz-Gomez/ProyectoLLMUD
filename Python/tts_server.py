import os
import tempfile
import io
import re
import base64
import json
from flask import Flask, request, Response, stream_with_context
from flask_cors import CORS
import soundfile as sf
import warnings

from tts_model import get_tts_model

app = Flask(__name__)
CORS(app)

def split_text_into_chunks(text):
    # Separa el texto por puntos, signos de exclamación, interrogación o saltos de línea
    raw_sentences = re.split(r'(?<=[.!?])\s+|\n+', text)
    
    chunks = []
    current_chunk = ""
    
    for sentence in raw_sentences:
        sentence = sentence.strip()
        if not sentence:
            continue
            
        if not current_chunk:
            current_chunk = sentence
        else:
            current_chunk += " " + sentence
            
        # Unir oraciones muy cortas: esperamos hasta tener al menos 10 palabras
        # para enviar al modelo TTS y evitar baches con textos como "¡Hola!"
        if len(current_chunk.split()) >= 10:
            chunks.append(current_chunk)
            current_chunk = ""
            
    # Añadir remanente final al último chunk si quedó uno rezagado
    if current_chunk:
        chunks.append(current_chunk)
        
    return chunks

@app.route('/tts', methods=['POST'])
def generate_tts():
    # Parsear JSON
    data = request.get_json()
    if not data:
        return {"error": "JSON invalido o vacio"}, 400
        
    text = data.get("text", "")
    lang = data.get("lang", "es")

    if not text:
        return {"error": "Texto vacio"}, 400

    model = get_tts_model()

    def generate_audio_chunks():
        chunks = split_text_into_chunks(text)
        
        for piece in chunks:
            # Crear un archivo temporal para esta porción de audio
            fd, temp_path = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            
            try:
                # Sintetizar la porción de texto
                model.synthesize(piece, lang, temp_path)
                
                # Leer el audio
                with open(temp_path, "rb") as f:
                    audio_data = f.read()

                # Convertimos el archivo WAV completo a Base64 para que JSON no rompa los bytes
                b64_str = base64.b64encode(audio_data).decode('utf-8')
                
                # Devolvemos un String JSON delimitado por salto de línea (NDJSON)
                yield json.dumps({"audio": b64_str}) + "\n"
                
            except Exception as e:
                print(f"Error sintetizando fragmento '{piece}':", e)
            finally:
                # Borrar archivo temporal
                try:
                    os.remove(temp_path)
                except Exception:
                    pass

    # Usamos stream_with_context y definimos el tipo MIME adecuado para líneas JSON
    return Response(stream_with_context(generate_audio_chunks()), mimetype="application/x-ndjson")

if __name__ == "__main__":
    # Pre-cargar el modelo en memoria antes de iniciar el servidor
    print("Cargando modelo TTS...")
    get_tts_model()
    print("Modelo TTS cargado.")
    
    # Corre el servidor TTS en el puerto 5001
    app.run(host="127.0.0.1", port=5001, debug=False)
