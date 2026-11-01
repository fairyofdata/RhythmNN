"""학습 환경 점검: GPU 연산이 되는지, data/의 학습 데이터를 텐서로 읽을 수 있는지 확인한다.

    .venv\\Scripts\\python ml\\check_env.py
"""
import json
import sys
from pathlib import Path

import torch

DATA = Path(__file__).resolve().parent.parent / "data"


def check_torch():
    print(f"python {sys.version.split()[0]} / torch {torch.__version__} / cuda {torch.version.cuda}")
    if not torch.cuda.is_available():
        print("GPU: 사용 불가 (CPU로만 학습됨)")
        return torch.device("cpu")
    device = torch.device("cuda")
    props = torch.cuda.get_device_properties(device)
    x = torch.randn(2048, 2048, device=device)
    y = (x @ x).sum().item()  # 실제로 커널이 도는지 확인
    print(f"GPU: {props.name}, {props.total_memory / 2**30:.1f} GiB, 행렬곱 확인 {y:.1f}")
    return device


def load_grid(path, device):
    """ADR-0006 형식의 틱 정렬 특징 파일 → [nTicks, 특징] 텐서."""
    s = json.loads(path.read_text(encoding="utf-8"))
    n = s["nTicks"]
    mel = torch.tensor(s["mel"]).view(n, s["nMel"])
    chroma = torch.tensor(s["chroma"]).view(n, 12)
    scalars = torch.tensor([s["perc"], s["harm"], s["rms"]]).T
    return torch.cat([mel, chroma, scalars], dim=1).to(device), s


def check_data(device):
    if not DATA.exists():
        print("data/: 없음 (게임을 서버로 실행해 곡을 불러오면 생긴다)")
        return
    grids = sorted(DATA.glob("songs/*/grid-*.json"))
    charts = sorted(DATA.glob("charts/*/*.json"))
    plays_file = DATA / "plays.jsonl"
    plays = plays_file.read_text(encoding="utf-8").splitlines() if plays_file.exists() else []
    print(f"data/: 특징 {len(grids)}개, 수정본 {len(charts)}개, 플레이 기록 {len(plays)}판")
    if grids:
        x, meta = load_grid(grids[0], device)
        labels = "".join(sec["label"] for sec in meta["sections"])
        print(f"  예시: {meta['title']} → 텐서 {tuple(x.shape)} ({x.device}), 구간 {labels}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔 기본 cp949에서 한글이 깨지지 않게
    check_data(check_torch())
