from typing import Any


def preprocess_noisy_audio(audio_16k: Any) -> Any:
    """Clean background hum/disturbances and normalize loudness for clearer multilingual ASR."""
    import numpy as np  # type: ignore[import-not-found]

    x = np.asarray(audio_16k, dtype=np.float32)
    if x.size == 0:
        return x

    # 1. Remove DC offset
    x = x - float(np.mean(x))

    # 2. First-order high-pass filter (~85 Hz at 16kHz) to remove fan/AC rumble & handling thumps
    alpha = 0.967
    y = np.empty_like(x)
    y[0] = x[0]
    # Vectorized diff + recursive IIR via chunks for speed & low memory
    prev_x = x[0]
    prev_y = x[0]
    # Use fast block-free FFT high-pass when audio > 1s (much faster in pure NumPy than Python loop!)
    if x.size > 16000:
        freqs = np.fft.rfftfreq(x.size, d=1.0 / 16000.0)
        spec = np.fft.rfft(x)
        # Smooth roll-off below 85 Hz and above 7600 Hz
        hp = np.clip((freqs - 65.0) / 40.0, 0.0, 1.0)
        lp = np.clip((7900.0 - freqs) / 300.0, 0.0, 1.0)
        y = np.fft.irfft(spec * (hp * lp), n=x.size).astype(np.float32)
    else:
        for i in range(1, x.size):
            cur_x = float(x[i])
            prev_y = alpha * (prev_y + cur_x - prev_x)
            y[i] = prev_y
            prev_x = cur_x

    # 3. Gentle loudness normalization (target RMS ~0.08) without clipping peaks
    rms = float(np.sqrt(np.mean(y * y)) + 1e-8)
    if rms > 1e-5:
        gain = min(8.0, 0.085 / rms)
        y = y * gain

    peak = float(np.max(np.abs(y)) + 1e-8)
    if peak > 0.98:
        y = y * (0.98 / peak)

    return y.astype(np.float32, copy=False)


def _extract_voice_signature(chunk: Any, sr: int = 16000) -> Any | None:
    """Extract a compact vocal timbre + pitch feature vector for speaker clustering."""
    import numpy as np  # type: ignore[import-not-found]

    if chunk.size < int(sr * 0.35):
        return None

    # Frame into 32ms windows (512 samples) with 50% hop
    win = 512
    hop = 256
    n_frames = max(1, (chunk.size - win) // hop)
    if n_frames <= 0:
        return None

    # Cap analyzed frames per segment for speed
    max_frames = 120
    step = max(1, n_frames // max_frames)
    window = np.hanning(win).astype(np.float32)

    # 16 log-spaced frequency band edges between 90 Hz and 7200 Hz
    band_edges = np.geomspace(90.0, 7200.0, 17)
    freqs = np.fft.rfftfreq(win, d=1.0 / sr)
    band_masks = [
        (freqs >= band_edges[b]) & (freqs < band_edges[b + 1]) for b in range(16)
    ]

    band_acc = np.zeros(16, dtype=np.float64)
    centroids: list[float] = []
    zcrs: list[float] = []
    f0s: list[float] = []
    valid_frames = 0

    for idx in range(0, n_frames, step):
        start = idx * hop
        frame = chunk[start : start + win]
        if frame.size < win:
            break
        energy = float(np.mean(frame * frame))
        if energy < 1e-5:
            continue

        valid_frames += 1
        wframe = frame * window
        mag = np.abs(np.fft.rfft(wframe)) + 1e-7
        power = mag * mag

        for b, mask in enumerate(band_masks):
            if np.any(mask):
                band_acc[b] += float(np.log1p(np.mean(power[mask]) * 1e4))

        total_mag = float(np.sum(mag))
        centroids.append(float(np.sum(freqs * mag) / total_mag) / 4000.0)
        zcr = float(np.mean(np.abs(np.diff(np.signbit(frame)))))
        zcrs.append(zcr)

        # Autocorrelation pitch estimate in human voice range (75 Hz - 340 Hz)
        min_lag = int(sr / 340)
        max_lag = min(win - 1, int(sr / 75))
        if max_lag > min_lag:
            ac = np.correlate(wframe, wframe, mode="full")[win - 1 :]
            if ac[0] > 1e-6:
                seg_ac = ac[min_lag:max_lag]
                best_lag = int(np.argmax(seg_ac)) + min_lag
                if seg_ac[best_lag - min_lag] / ac[0] > 0.28:
                    f0s.append((sr / float(best_lag)) / 300.0)

    if valid_frames == 0:
        return None

    band_mean = band_acc / valid_frames
    # Normalize spectral shape so loudness differences don't fake speaker changes
    band_norm = band_mean - float(np.mean(band_mean))
    std = float(np.std(band_norm)) + 1e-6
    band_norm = band_norm / std

    pitch_mean = float(np.mean(f0s)) if f0s else 0.5
    pitch_std = float(np.std(f0s)) if len(f0s) > 1 else 0.05
    centroid_mean = float(np.mean(centroids)) if centroids else 0.35
    zcr_mean = float(np.mean(zcrs)) if zcrs else 0.08

    # Weight pitch slightly stronger because vocal pitch strongly separates speakers
    vec = np.concatenate(
        [
            band_norm,
            np.array([pitch_mean * 2.2, pitch_std * 1.2, centroid_mean * 1.5, zcr_mean * 1.2]),
        ]
    )
    norm = float(np.linalg.norm(vec)) + 1e-8
    return vec / norm


def assign_speakers_by_voice(
    audio_16k: Any,
    segments: list[dict[str, Any]],
    sr: int = 16000,
    max_speakers: int = 4,
    distance_threshold: float = 0.24,
) -> list[dict[str, Any]]:
    """Cluster speech segments acoustically into Speaker 1, Speaker 2, ... in chronological order."""
    import numpy as np  # type: ignore[import-not-found]

    if len(segments) <= 1:
        for seg in segments:
            seg["speaker"] = "Speaker 1"
        return segments

    audio = np.asarray(audio_16k, dtype=np.float32)
    centroids: list[Any] = []
    counts: list[int] = []
    last_cluster = 0

    for seg in segments:
        start_s = max(0.0, float(seg.get("_start", seg.get("seconds", 0))))
        end_s = float(seg.get("_end", start_s + 2.5))
        i0 = int(start_s * sr)
        i1 = min(audio.size, max(i0 + int(sr * 0.4), int(end_s * sr)))
        chunk = audio[i0:i1]
        vec = _extract_voice_signature(chunk, sr=sr)

        if vec is None:
            seg["speaker"] = f"Speaker {last_cluster + 1}"
            continue

        if not centroids:
            centroids.append(vec.copy())
            counts.append(1)
            last_cluster = 0
            seg["speaker"] = "Speaker 1"
            continue

        # Cosine distance to each known speaker centroid
        dists = [float(1.0 - np.dot(vec, c)) for c in centroids]
        best_idx = int(np.argmin(dists))
        best_dist = dists[best_idx]

        # Only spawn a new speaker when vocal timbre/pitch differs meaningfully AND segment is >= 0.9s
        dur = end_s - start_s
        if best_dist > distance_threshold and len(centroids) < max_speakers and dur >= 0.9:
            centroids.append(vec.copy())
            counts.append(1)
            last_cluster = len(centroids) - 1
        else:
            # Update running centroid smoothly
            n = counts[best_idx]
            updated = (centroids[best_idx] * n + vec) / (n + 1)
            centroids[best_idx] = updated / (float(np.linalg.norm(updated)) + 1e-8)
            counts[best_idx] = n + 1
            last_cluster = best_idx

        seg["speaker"] = f"Speaker {last_cluster + 1}"

    return segments
