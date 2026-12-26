# Bundled sound effects

These eight `.wav` files ship with Neelima and are copied into the user's
`sound-effects` folder on first start (missing files only; your own files and
deletions are never overwritten).

**Provenance and licence:** every file here was synthesized programmatically
for this project (additive sine synthesis, no samples, no recordings, no
third-party material). They are released together with Neelima under the
project licence and are free to use, modify and redistribute with the app.
No attribution is required.

| File | Length | Intended use |
| --- | --- | --- |
| Bright chime.wav | 1.5 s | Task completed |
| Gentle alert.wav | 1.2 s | Task failed |
| Soft note.wav | 0.7 s | Task stopped |
| Doorbell.wav | 1.3 s | Permission required |
| Wake up alarm.wav | 2.0 s | Timer alarm |
| Marimba pop.wav | 1.0 s | Alternate completion sound |
| Glass ping.wav | 0.9 s | Alternate attention sound |
| Triple ring.wav | 1.6 s | Alternate alarm sound |

Regenerate them with `scripts/gen_sounds_2_8_0.py` in the project workspace
(Python 3 standard library only).
