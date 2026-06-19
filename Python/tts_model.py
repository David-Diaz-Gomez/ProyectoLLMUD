from supertonic import TTS

class ModelTTS:
    def __init__(self):
        self.tts = TTS(auto_download=True)
        self.style = self.tts.get_voice_style("M1")

    def synthesize(self, text, lang="es", output_path="output.wav",  speed=1.3):
        res = self.tts.synthesize(
            text,
            voice_style=self.style,
            lang=lang,
            speed=speed
        )
        wav = res[0] if isinstance(res, tuple) else res
        self.tts.save_audio(wav, output_path)
        return output_path

_model = None

def get_tts_model():
    global _model
    if _model is None:
        _model = ModelTTS()
    return _model