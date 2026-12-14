from io import BytesIO
import os
from threading import BoundedSemaphore

import av
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from faster_whisper import WhisperModel

app = FastAPI()


cpu_threads = min(6, os.cpu_count() or 1)
model = WhisperModel(os.environ.get("WHISPER_MODEL", "small"),
                     device="cpu", compute_type="int8", cpu_threads=cpu_threads)
if not model.model.is_multilingual:
    raise ValueError("WHISPER_MODEL must support multilingual transcription")
worker = BoundedSemaphore()
max_bytes = 2 * 1024 * 1024


@app.get("/health")
def health():
    return {"ready": True, "supportedLanguageHints": model.supported_languages}


@app.post("/transcribe")
def transcribe(audio: UploadFile = File(...), language: str = Form("auto")):
    try:
        content = audio.file.read(max_bytes + 1)
    finally:
        audio.file.close()
    if (language != "auto" and language not in model.supported_languages) or not content or len(content) > max_bytes:
        raise HTTPException(422, "Invalid clip")
    if not worker.acquire(blocking=False):
        raise HTTPException(429, "Speech worker is busy")
    try:
        with av.open(BytesIO(content)) as container:
            if not container.streams.audio or (container.duration and container.duration > 15 * av.time_base):
                raise HTTPException(422, "Use a clip under 15 seconds")
            resampler = av.AudioResampler(format="fltp", layout="mono", rate=16000)
            seconds = 0.0
            audio_samples = []
            for frame in container.decode(audio=0):
                seconds += frame.samples / frame.sample_rate
                if seconds > 15:
                    raise HTTPException(422, "Use a clip under 15 seconds")
                audio_samples.extend(part.to_ndarray().reshape(-1) for part in resampler.resample(frame))
            audio_samples.extend(part.to_ndarray().reshape(-1) for part in resampler.resample(None))
            if not audio_samples:
                raise HTTPException(422, "No audio samples were found")
        samples = np.concatenate(audio_samples)
        peak = float(np.max(np.abs(samples)))
        if not np.isfinite(samples).all() or peak < 0.001:
            return {"text": ""}
        if peak < 0.15:
            samples *= min(8, 0.15 / peak)
        auto = language == "auto"
        segments, info = model.transcribe(samples, language=None if auto else language,
                                       multilingual=auto, vad_filter=True,
                                       vad_parameters={"threshold": 0.3, "min_speech_duration_ms": 120,
                                                       "min_silence_duration_ms": 450},
                                       temperature=0.0,
                                       condition_on_previous_text=False, without_timestamps=True, beam_size=3)
        return {"text": " ".join(segment.text.strip() for segment in segments).strip(), "language": info.language}
    except av.FFmpegError as exc:
        raise HTTPException(422, "Unsupported audio") from exc
    finally:
        worker.release()
