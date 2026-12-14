"""Measure phrase detection on local, labeled audio without creating SOS alerts."""
import argparse
import json
import mimetypes
import math
import os
import statistics
import time
import unicodedata
import urllib.request
import uuid
from pathlib import Path


def normalized(text):
    text = unicodedata.normalize("NFKC", text).lower()
    return " ".join("".join(char if unicodedata.category(char)[0] in "LMN" else " " for char in text).split())


def transcribe_worker(worker, path, language):
    boundary = str(uuid.uuid4())
    clip_type = mimetypes.guess_type(path)[0] or "application/octet-stream"
    body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\n{language}\r\n"
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"clip\"\r\n"
        f"Content-Type: {clip_type}\r\n\r\n"
    ).encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    request = urllib.request.Request(worker + "/transcribe", body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(request, timeout=45) as response:
        return json.load(response)["text"]


def omniasr_transcriber(model_id, revision):
    import av
    import numpy as np
    import torch
    from transformers import AutoModelForCTC, AutoProcessor

    torch.set_num_threads(min(6, os.cpu_count() or 1))
    processor = AutoProcessor.from_pretrained(model_id, revision=revision, trust_remote_code=False)
    model = AutoModelForCTC.from_pretrained(model_id, revision=revision, dtype=torch.float32,
                                            use_safetensors=True, trust_remote_code=False).eval()
    sample_rate = processor.feature_extractor.sampling_rate

    def transcribe(path, _language):
        resampler = av.AudioResampler(format="fltp", layout="mono", rate=sample_rate)
        with av.open(str(path)) as audio:
            segments = [frame.to_ndarray().reshape(-1) for source in audio.decode(audio=0) for frame in resampler.resample(source)]
        segments.extend(frame.to_ndarray().reshape(-1) for frame in resampler.resample(None))
        if not segments:
            raise ValueError(f"No audio in benchmark clip {path.name}")
        inputs = processor(np.concatenate(segments), sampling_rate=sample_rate, return_tensors="pt")
        with torch.inference_mode():
            return processor.decode(model.generate(**inputs), skip_special_tokens=True)[0]

    return transcribe


def local_whisper_transcriber(model_id):
    os.environ["WHISPER_MODEL"] = model_id
    from app import transcribe
    from starlette.datastructures import UploadFile

    def transcribe_clip(path, language):
        with path.open("rb") as file:
            return transcribe(UploadFile(file), language=language)["text"]

    return transcribe_clip


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, help="JSON array with file, language, phrase, and positive per entry")
    parser.add_argument("--worker", default="http://127.0.0.1:8090")
    parser.add_argument("--language-hints", action="store_true", help="Send the labeled language for comparison with automatic detection")
    backends = parser.add_mutually_exclusive_group()
    backends.add_argument("--omniasr", nargs="?", const="hf-audio/omniasr-ctc-300m-v2", metavar="MODEL",
                          help="Benchmark OmniASR CTC locally on CPU using its optional Transformers dependencies")
    backends.add_argument("--local-whisper", metavar="MODEL", help="Run the speech worker's Whisper model in-process")
    parser.add_argument("--revision", help="Pin the OmniASR checkpoint to a Hub commit")
    args = parser.parse_args()
    if args.omniasr and args.language_hints:
        parser.error("OmniASR CTC does not accept language hints")
    if args.revision and not args.omniasr:
        parser.error("--revision requires --omniasr")
    local_transcribe = omniasr_transcriber(args.omniasr, args.revision) if args.omniasr else None
    if args.local_whisper:
        local_transcribe = local_whisper_transcriber(args.local_whisper)
    groups = {}
    for sample in json.loads(args.manifest.read_text(encoding="utf-8-sig")):
        key = sample["language"] + "/" + sample.get("condition", "unspecified")
        group = groups.setdefault(key, {"false_triggers": 0, "missed_triggers": 0, "positive": 0, "negative": 0,
                                        "negative_seconds": [], "latency": []})
        clip = args.manifest.parent / sample["file"]
        language = sample["language"].split("-")[0].lower() if args.language_hints else "auto"
        start = time.perf_counter()
        transcript = local_transcribe(clip, language) if local_transcribe else transcribe_worker(args.worker.rstrip("/"), clip, language)
        seconds = time.perf_counter() - start
        matched = normalized(transcript) == normalized(sample["phrase"])
        group["positive" if sample["positive"] else "negative"] += 1
        if not sample["positive"] and "duration_seconds" in sample:
            duration = float(sample["duration_seconds"])
            if not math.isfinite(duration) or duration <= 0:
                raise ValueError(f"Invalid duration_seconds for {clip.name}")
            group["negative_seconds"].append(duration)
        group["false_triggers"] += int(matched and not sample["positive"])
        group["missed_triggers"] += int(not matched and sample["positive"])
        group["latency"].append(seconds)
    for group in groups.values():
        latency = sorted(group.pop("latency"))
        durations = group.pop("negative_seconds")
        if durations and len(durations) == group["negative"]:
            exposure = sum(durations)
            group["negative_audio_seconds"] = exposure
            group["false_triggers_per_audio_hour"] = group["false_triggers"] * 3600 / exposure
        group["median_seconds"] = statistics.median(latency)
        group["p95_seconds"] = latency[math.ceil(0.95 * len(latency)) - 1]
        group["max_seconds"] = max(latency)
    print(json.dumps(groups, indent=2))


if __name__ == "__main__":
    main()
