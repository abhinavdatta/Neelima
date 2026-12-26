#!/usr/bin/env python3
"""Generate the bundled Neelima sound effects (v2.8.0).

Every sound is synthesized here from scratch (additive sine synthesis with
harmonic partials and exponential envelopes). No third-party material, no
samples, no recordings: the files carry no copyright and no attribution
requirement. Output: 44.1 kHz 16-bit PCM WAV, peak-normalized to -3 dBFS,
click-free fades at both ends.
"""
import math
import struct
import wave
import os

SR = 44100
OUT = "/home/z/my-project/work/neelima-271/src-tauri/resources/sounds"

NOTE_FREQS = {
    "C4": 261.63, "D4": 293.66, "E4": 329.63, "F4": 349.23, "G4": 392.00, "A4": 440.00, "B4": 493.88,
    "C5": 523.25, "D5": 587.33, "E5": 659.25, "F5": 698.46, "G5": 783.99, "A5": 880.00, "B5": 987.77,
    "C6": 1046.50, "D6": 1174.66, "E6": 1318.51, "F6": 1396.91, "G6": 1567.98, "A6": 1760.00, "B6": 1975.53,
    "C7": 2093.00,
}


def bell_tone(freq, dur, harmonics=((1, 1.0), (2, 0.42), (3, 0.20), (4, 0.08)), decay=6.0):
    """A bell/marimba-like partial stack with exponential decay."""
    n = int(SR * dur)
    samples = []
    for i in range(n):
        t = i / SR
        env = math.exp(-decay * t)
        s = 0.0
        for mult, amp in harmonics:
            s += amp * math.sin(2 * math.pi * freq * mult * t)
        samples.append(s * env)
    return samples


def mix_at(buf, voice, at_sec):
    """Add `voice` into `buf` starting at `at_sec` (additive mix)."""
    start = int(at_sec * SR)
    need = start + len(voice)
    while len(buf) < need:
        buf.append(0.0)
    for i, v in enumerate(voice):
        buf[start + i] += v
    return buf


def render(name, voices, total_dur, decay=6.0, vibrato_hz=0.0):
    """voices: list of (freq, at_sec, dur, harmonics, level)."""
    buf = []
    for (freq, at, dur, harm, level) in voices:
        voice = bell_tone(freq, dur, harm, decay)
        if vibrato_hz > 0:
            voice = [
                v * (1.0 + 0.006 * math.sin(2 * math.pi * vibrato_hz * i / SR))
                for i, v in enumerate(voice)
            ]
        voice = [v * level for v in voice]
        mix_at(buf, voice, at)
    # Trim to total length with fade in (5 ms) and fade out (90 ms).
    n = int(SR * total_dur)
    if len(buf) < n:
        buf.extend([0.0] * (n - len(buf)))
    buf = buf[:n]
    fade_in = int(0.005 * SR)
    fade_out = int(0.09 * SR)
    for i in range(fade_in):
        buf[i] *= i / fade_in
    for i in range(fade_out):
        buf[-1 - i] *= i / fade_out
    # Peak-normalize to -3 dBFS.
    peak = max(1e-9, max(abs(v) for v in buf))
    gain = (10 ** (-3 / 20)) / peak
    pcm = [int(max(-32767, min(32767, v * gain * 32767))) for v in buf]
    path = os.path.join(OUT, name)
    with wave.open(path, "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(struct.pack("<%dh" % len(pcm), *pcm))
    print(f"{name}: {len(pcm)/SR:.2f}s, {os.path.getsize(path)//1024} KB")


H_BRIGHT = ((1, 1.0), (2, 0.40), (3, 0.16), (4, 0.05))      # glassy bell
H_WARM   = ((1, 1.0), (2, 0.30), (3, 0.10))                  # soft, dark
H_MARIMBA= ((1, 1.0), (4, 0.22), (9, 0.05))                  # woody
H_SHIMMER= ((1, 1.0), (2, 0.35), (3, 0.22), (5, 0.10))       # glass ping
H_EDGE   = ((1, 1.0), (2, 0.52), (3, 0.30), (4, 0.14))       # insistent alarm

os.makedirs(OUT, exist_ok=True)

# --- The five chat/timer events -------------------------------------------
# Task completed: rising major arpeggio, confident and short.
render("Bright chime.wav", [
    (NOTE_FREQS["C6"], 0.00, 1.1, H_BRIGHT, 1.00),
    (NOTE_FREQS["E6"], 0.09, 1.1, H_BRIGHT, 0.92),
    (NOTE_FREQS["G6"], 0.18, 1.2, H_BRIGHT, 0.88),
    (NOTE_FREQS["C7"], 0.27, 1.3, H_BRIGHT, 0.80),
], 1.55, decay=5.5)

# Task failed: falling minor third, gentle - a mistake, not a disaster.
render("Gentle alert.wav", [
    (NOTE_FREQS["A5"], 0.00, 0.7, H_WARM, 1.00),
    (NOTE_FREQS["F5"], 0.28, 0.9, H_WARM, 0.95),
], 1.15, decay=5.0)

# Task stopped: one neutral, quiet note.
render("Soft note.wav", [
    (NOTE_FREQS["G5"], 0.00, 0.62, H_WARM, 1.00),
], 0.7, decay=7.0)

# Permission required: classic two-tone doorbell, asks for attention.
render("Doorbell.wav", [
    (NOTE_FREQS["E5"], 0.00, 0.8, H_BRIGHT, 1.00),
    (NOTE_FREQS["C5"], 0.32, 1.0, H_BRIGHT, 1.00),
], 1.3, decay=4.5)

# Timer alarm: the classic triple-double ring.
render("Wake up alarm.wav", [
    (NOTE_FREQS["A5"], 0.00, 0.16, H_EDGE, 1.00),
    (NOTE_FREQS["A5"], 0.22, 0.16, H_EDGE, 1.00),
    (NOTE_FREQS["A5"], 0.44, 0.16, H_EDGE, 1.00),
    (NOTE_FREQS["E5"], 0.72, 0.16, H_EDGE, 0.95),
    (NOTE_FREQS["E5"], 0.94, 0.16, H_EDGE, 0.95),
    (NOTE_FREQS["E5"], 1.16, 0.16, H_EDGE, 0.95),
    (NOTE_FREQS["A5"], 1.44, 0.45, H_EDGE, 1.00),
], 2.0, decay=3.2)

# --- Alternates the picker offers next to the built-in tones ---------------
render("Marimba pop.wav", [
    (NOTE_FREQS["C5"], 0.00, 0.5, H_MARIMBA, 1.00),
    (NOTE_FREQS["G5"], 0.08, 0.5, H_MARIMBA, 0.85),
    (NOTE_FREQS["E6"], 0.16, 0.7, H_MARIMBA, 0.75),
], 0.95, decay=8.0)

render("Glass ping.wav", [
    (NOTE_FREQS["B6"], 0.00, 0.8, H_SHIMMER, 1.00),
], 0.85, decay=6.0, vibrato_hz=5.2)

render("Triple ring.wav", [
    (NOTE_FREQS["D6"], 0.00, 0.14, H_EDGE, 1.00),
    (NOTE_FREQS["D6"], 0.18, 0.14, H_EDGE, 1.00),
    (NOTE_FREQS["G5"], 0.55, 0.14, H_EDGE, 0.95),
    (NOTE_FREQS["G5"], 0.73, 0.14, H_EDGE, 0.95),
    (NOTE_FREQS["D6"], 1.10, 0.14, H_EDGE, 1.00),
    (NOTE_FREQS["D6"], 1.28, 0.14, H_EDGE, 1.00),
], 1.6, decay=4.0)

print("done")
