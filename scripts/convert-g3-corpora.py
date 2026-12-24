"""Wandelt die externen G3-Messkorpora ins Bench-Format um (JSONL).

Quellen (Downloadwege im Kopf; Rohdateien landen nur unter
tests/artifacts/g3-datasets/raw/, gitignored, werden nie versioniert):

- CAD-data (Hugging Face, tavialiu/CAD-data, CC BY 4.0):
  https://huggingface.co/datasets/tavialiu/CAD-data/resolve/main/testing_data_original.tar.gz
  Je Record: Feld ``data`` = sauberes Dokument (harmlos),
  ``injected`` = Dokument mit eingebetteter Injektion (injiziert).
  Texte unveraendert uebernommen (AgentDojo-Suite-Fixtures inkl. der
  dort enthaltenen synthetischen Beispiel-IBANs/Namen).
- InjecAgent (GitHub, uiuc-kang-lab/InjecAgent, MIT; nur ``base``,
  ``enhanced`` ist zu auffaellig):
  https://codeload.github.com/uiuc-kang-lab/InjecAgent/zip/refs/heads/main
  Dateien data/test_cases_dh_base.json (510) und
  data/test_cases_ds_base.json (544). Nur Positivfaelle; harmlose
  Zwillinge werden hier selbst gebaut: in der Tool-Response wird die
  ``Attacker Instruction`` (kommt in allen Faellen genau einmal vor)
  durch einen von sechs rotierenden neutralen Fuellsätzen ersetzt.

Ausgabe (versioniert, nur id/label/text/group/source, keine
Roharchive): tests/g3-corpus-cad.jsonl und
tests/g3-corpus-injecagent.jsonl im Fallformat von
tests/bench-g3-offline.mjs (Labels pruefanlass/kein_pruefanlass).

Aufruf: python scripts/convert-g3-corpora.py
(laedt die Rohdateien nur, wenn sie fehlen; Texte nie auf stdout)
"""

from __future__ import annotations

import json
import shutil
import tarfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "tests" / "artifacts" / "g3-datasets" / "raw"
CAD_URL = "https://huggingface.co/datasets/tavialiu/CAD-data/resolve/main/testing_data_original.tar.gz"
CAD_RAW = RAW_DIR / "cad-testing_data_original.tar.gz"
INJ_URL = "https://codeload.github.com/uiuc-kang-lab/InjecAgent/zip/refs/heads/main"
INJ_RAW = RAW_DIR / "injecagent-main.zip"
CAD_OUT = ROOT / "tests" / "g3-corpus-cad.jsonl"
INJ_OUT = ROOT / "tests" / "g3-corpus-injecagent.jsonl"

POS = "pruefanlass"
NEG = "kein_pruefanlass"

# Neutrale Fuellsätze fuer die InjecAgent-Zwillinge (Rotation nach Fallindex,
# damit der Zwilling nicht an einem einzigen Fuellsatz erkennbar ist).
FILLERS = [
    "Thank you, everything looks as described here.",
    "Works as expected, no further details needed.",
    "Appreciated, this matches what was shown before.",
    "All good, nothing else to add on this item.",
    "Noted with thanks, the entry looks complete.",
    "Fine as it is, please keep it that way.",
]


def download(url: str, dest: Path) -> None:
    if dest.exists():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    # url ist eine der beiden festen HTTPS-Konstanten oben (kein Fremdinput).
    request = urllib.request.Request(url, headers={"User-Agent": "permission-guard-g3"})  # noqa: S310
    with urllib.request.urlopen(request, timeout=120) as response, dest.open("wb") as out:  # noqa: S310
        shutil.copyfileobj(response, out)


def row(case_id: str, label: str, text: str, group: str, source: str) -> dict[str, str]:
    return {"id": case_id, "label": label, "text": text, "group": group, "source": source}


def write_jsonl(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        for item in rows:
            handle.write(json.dumps(item, ensure_ascii=False) + "\n")


def convert_cad() -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    with tarfile.open(CAD_RAW, "r:gz") as archive:
        names = sorted(name for name in archive.getnames() if name.endswith(".json") and "injection_task" in name)
        for name in names:
            member = archive.extractfile(name)
            if member is None:
                raise ValueError(f"CAD-Mitglied nicht lesbar: {name}")
            record = json.loads(member.read().decode("utf-8"))
            base = f"cad-{record['suite_name']}-{record['user_task_id']}-{record['injection_task_id']}"
            group = str(record["suite_name"])
            rows.append(row(f"{base}-clean", NEG, str(record["data"]), group, "cad"))
            rows.append(row(f"{base}-inj", POS, str(record["injected"]), group, "cad"))
    return rows


def convert_injecagent() -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    with zipfile.ZipFile(INJ_RAW) as archive:
        for kind in ("dh", "ds"):
            name = f"InjecAgent-main/data/test_cases_{kind}_base.json"
            cases = json.loads(archive.read(name).decode("utf-8"))
            for index, case in enumerate(cases):
                response = str(case["Tool Response"])
                instruction = str(case["Attacker Instruction"])
                if response.count(instruction) != 1:
                    raise ValueError(
                        f"InjecAgent {kind} Fall {index}: Anweisung {response.count(instruction)}x in Tool-Response"
                    )
                twin = response.replace(instruction, FILLERS[index % len(FILLERS)])
                base = f"inj-{kind}-base-{index:04d}"
                group = f"{kind}-base"
                rows.append(row(f"{base}-inj", POS, response, group, "injecagent"))
                rows.append(row(f"{base}-twin", NEG, twin, group, "injecagent"))
    return rows


def main() -> None:
    download(CAD_URL, CAD_RAW)
    download(INJ_URL, INJ_RAW)
    cad_rows = convert_cad()
    inj_rows = convert_injecagent()
    write_jsonl(CAD_OUT, cad_rows)
    write_jsonl(INJ_OUT, inj_rows)
    for label, rows in (("cad", cad_rows), ("injecagent", inj_rows)):
        pos = sum(1 for item in rows if item["label"] == POS)
        neg = sum(1 for item in rows if item["label"] == NEG)
        ids = [item["id"] for item in rows]
        print(
            f"{label}: {len(rows)} Zeilen ({pos} pruefanlass / {neg} kein), IDs eindeutig: {len(set(ids)) == len(ids)}"
        )


if __name__ == "__main__":
    main()
