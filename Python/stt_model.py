import os
import zipfile
import urllib.request
from vosk import Model

MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip"
MODEL_DIR_NAME = "vosk-model-small-es-0.42"


def ensure_model(base_dir):
    model_dir = os.path.join(base_dir, MODEL_DIR_NAME)
    if not os.path.exists(model_dir):
        print("Downloading offline model (Vosk) approx 40MB...")
        zip_path = os.path.join(base_dir, "model.zip")
        urllib.request.urlretrieve(MODEL_URL, zip_path)
        print("Extracting model...")
        with zipfile.ZipFile(zip_path, "r") as zip_ref:
            zip_ref.extractall(base_dir)

        try:
            os.remove(zip_path)
        except OSError:
            pass
        print("Model ready.")
    return model_dir


def load_model(base_dir):
    model_dir = ensure_model(base_dir)
    return Model(model_dir)
