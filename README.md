<!-- Source: README_KR.md (Korean is the source; English and Japanese are translations) · synced 2026-12-03 -->

# RhythmNN

[English](README.md) · [한국어](README_KR.md) · [日本語](README_JP.md)

[![hygiene](https://github.com/fairyofdata/RhythmNN/actions/workflows/hygiene.yml/badge.svg)](https://github.com/fairyofdata/RhythmNN/actions/workflows/hygiene.yml)

A rhythm game that builds charts from your own music files and lets you play them on the keyboard — and an experiment in **training a chart-generation model without any external chart corpus, using only one person's plays and edits**.

Progress is in [Current stage](#current-stage) below; decisions and their reasons are in [docs/adr](docs/adr/README.md) (in Korean).

## Research direction

Chart generation is treated as **token-sequence generation conditioned on a sequence of audio features**. At every 16th-note tick, "which lanes are pressed" (a lane combination — 16 possibilities with 4 lanes) is one token, and the audio features at that tick (mel, chroma, percussive/harmonic onsets, loudness) together with the song structure (section labels, repetition) are the condition. It is the same kind of conditional language-modeling problem as translation or captioning.

Prior work (Dance Dance Convolution, generative models for osu!/Beat Saber, etc.) relies on large corpora of human-made charts. This project differs in three ways.

1. **Training without a corpus** — a rule-based generator is the first teacher. The model is pre-trained on its output, then fine-tuned on charts the user corrected in the editor (supervision signal) and on play logs (timing error, misses, presses where there was no note — a reward signal). (ADR-0002)
2. **Personalization to one person** — the only data is one player and their music library. The goal is to fit that person's taste and skill from little data.
3. **A format built for training** — charts and features are stored aligned on the same tick grid, so they can go straight into sequence training with no alignment step. The same song always yields the same chart (content hash + deterministic generation), so experiments are reproducible. (ADR-0004–0006)

Scope: keyboard play, tap notes.

## Training design

What follows is settled in the decision records.

| | |
|---|---|
| Input | 55 dimensions per tick — mel 40 (log1p), chroma 12 (L2-normalized), percussive and harmonic onsets 2, loudness 1. Section labels and `repeat` (how many ticks back the same content appears) are attached. (ADR-0006) |
| Output | One lane combination per tick. The vocabulary depends on the lane count: 16 for 4 lanes, 128 for 7 lanes. (ADR-0004) |
| Alignment | Charts, features and play logs all sit on the same tick grid, so no separate alignment is needed. The grid is set by the BPM and the first beat, and both go into the file name. (ADR-0006) |
| Training signals | ① pre-train on the rule generator's output → ② editor corrections (the difference from the auto-generated result) → ③ play logs (per-note timing error, misses, presses where there was no note, quitting midway). The aim is not "resemble human charts" but "actually playable, with little to fix". (ADR-0002) |

Not decided yet. Each will go into the decision records as it is settled.

- Model architecture and size. The data is one person's worth, so the starting constraint is that it is small.
- Tokenizer details — whether to use lane combinations as they are, whether to compress rests and repeated sections, how to feed section labels, whether to put charts with different lane counts in one vocabulary.
- The objective, and in what form to use play logs (weighted supervised learning / reward).
- Evaluation metrics and the evaluation set. The rule generator is not ground truth, so the only reference is a small number of charts a person has corrected all the way through.

## Current stage

| Stage | Status |
|---|---|
| Audio analysis, song-structure analysis, rule-based generation | Working |
| Play, judgment, saving play logs | Working |
| Chart editor, saving corrections | Working |
| Training environment (PyTorch CUDA) | Set up |
| Batch processing of the library (generating teacher data) | Next |
| Tokenizer, first model, evaluation | Planned |

## Running

Only Node.js is needed (no extra packages).

```bash
node server.js
```

Open http://localhost:8765 in a browser and drag and drop a music file.

- Play: 4 lanes on `D F J K` (5–7 lanes selectable), `Esc` to quit
- Edit a chart: click a cell to add/remove a note, `Enter` to play back, `Ctrl+S` to save

## Layout

| File | Role |
|---|---|
| `js/analyzer.js` | Audio → onset strength, mel spectrum, chroma, percussive/harmonic onsets, BPM and first-beat estimation, tick-grid features |
| `js/structure.js` | Tick-grid features → section boundaries, repetition, section intensity |
| `js/generator.js` | Features and structure → chart (rule-based, the first teacher) |
| `js/game.js` | Play screen and judgment |
| `js/editor.js` | Chart editor |
| `server.js` | Serves static files, saves to `data/` |
| `ml/` | Training code (Python, PyTorch), environment check `check_env.py` |
| `requirements.txt`, `requirements.lock.txt` | Training-environment dependencies (direct dependencies / fully pinned) |

## Data

Accumulates in the `data/` folder and is not uploaded to the repository.

- `data/songs/<songId>/grid-<bpm>-<first beat ms>.json`: the feature sequence aligned to 16th-note ticks (mel 40, chroma 12, percussive/harmonic onsets, loudness) and the song structure
- `data/charts/<songId>/<difficulty>-<lanes>k.json`: the chart corrected in the editor, plus the auto-generated result before correction
- `data/plays.jsonl`: one play per line. Per-note timing error (ms), misses, presses where there was no note

`songId` is a hash of the file content.

## Training environment

```bash
py -3.14 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python ml\check_env.py
```

`requirements.txt` holds only the direct dependency (torch); `requirements.lock.txt` pins every package that was installed at the time. The `+cu130` build of torch is not on PyPI, so both files also list the PyTorch index with `--extra-index-url`.

`ml/check_env.py` checks that a kernel actually runs on the GPU and counts the training data in `data/`.

```
python 3.14.7 / torch 2.14.1+cu130 / cuda 13.0
GPU: NVIDIA GeForce RTX 3070, 8.0 GiB, 행렬곱 확인 ...
data/: 특징 N개, 수정본 N개, 플레이 기록 N판
```

(The script prints in Korean: "matmul check", and "N features, N corrections, N plays".)

## How the work is run

- [docs/adr](docs/adr/README.md): decisions that are hard to reverse, their reasons, and the alternatives that were dropped.
- `CLAUDE.md`: working rules for AI agent sessions. The current state, next tasks and pending items live in a local file, `state.md`, which is not committed; `CLAUDE.local.md`, also outside the repository, loads it every session. The update skill `/harness:state` and the Stop hook that flags a missed update come from the user-scope Claude Code plugin `harness`. (ADR-0009, ADR-0010, ADR-0012)
- CI: every push runs a public-repository hygiene check (local files that must not be tracked, home-directory absolute paths). There is no test suite yet. (ADR-0012)

## License

MIT ([LICENSE](LICENSE)). It covers the code and documents only. Music files, the personal data in `data/`, and trained model weights are not in the repository. (ADR-0011)
