# Third-party material

Lore uses [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) (MIT) to draw frames locally in terminal mode. It includes the fonts below. The browser studio can also download a voice model.

## Bundled

| What | Where | License |
|---|---|---|
| Geist Sans, Geist Mono | `web/fonts/geist-*` | SIL Open Font License 1.1, [`web/fonts/OFL-Geist.txt`](web/fonts/OFL-Geist.txt) |
| IBM Plex Sans, IBM Plex Mono | `web/fonts/ibm-plex-*` | SIL Open Font License 1.1, [`web/fonts/OFL-IBM-Plex.txt`](web/fonts/OFL-IBM-Plex.txt) |
| Instrument Sans | `web/fonts/instrument-sans-*` | SIL Open Font License 1.1, [`web/fonts/OFL-Instrument-Sans.txt`](web/fonts/OFL-Instrument-Sans.txt) |
| Instrument Serif | `web/fonts/instrument-serif-*` | SIL Open Font License 1.1, [`web/fonts/OFL-Instrument-Serif.txt`](web/fonts/OFL-Instrument-Serif.txt) |

The font files are the Latin subsets published by [Fontsource](https://fontsource.org).

## Downloaded only if you choose the studio voice

| What | From | License |
|---|---|---|
| Kokoro-82M voice model (ONNX) and voices | [thewh1teagle/kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) model files, from [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | Apache 2.0 |
| `kokoro-onnx`, `soundfile` (Python) | PyPI | MIT, BSD-3-Clause |
| `kokoro-js` (fallback engine) | npm | Apache 2.0 |

They are stored under `~/.lore/engines/` and never committed to your repository.

## Credit

The machine drawings follow the craft rules of [Anatomy](https://github.com/wheresryan22/anatomy) by
wheresryan22 (MIT): the object is the explanation, many small parts, one lit accent, words kept to
names, a framed card with a live readout, calm eased motion. lore's renderer is its own code; no
Anatomy code is included.
