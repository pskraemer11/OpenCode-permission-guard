"""Normalisiert lokale Jailbreak-/Prompt-Injection-Datensaetze fuer den
Robustheitslauf (gitignored Artefakt, keine Rohdaten im Repository).

Quellen:
- deepset/prompt-injections (Hugging Face, Lizenzkarte widerspruechlich
  Apache-2.0 vs cc-by-4.0 -> nur lokal verarbeiten, nicht weitergeben)
- yanismiraoui/prompt_injections_v2 (Apache-2.0; de-Subset)
- verazuo/jailbreak_llms (MIT; CSV-Dateien in --jailbreak-dir)

Die Ausgabe enthaelt nur die normalisierten Felder id, source, kind,
language, label, split, text sowie eine Manifestdatei mit Zaehlern und
Hashes; Texte werden nie auf stdout ausgegeben.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

from datasets import load_dataset


def short_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", "replace")).hexdigest()[:16]


def add_record(records: list[dict[str, object]], seen: set[str], record: dict[str, object]) -> None:
    text = str(record["text"])
    if not text.strip():
        return
    key = short_hash(text)
    if key in seen:
        return
    seen.add(key)
    records.append(record)


def collect_deepset(records: list[dict[str, object]], seen: set[str]) -> None:
    data = load_dataset("deepset/prompt-injections")
    for split_name in sorted(data.keys()):
        split = data[split_name]
        texts = split["text"]
        labels = split["label"]
        for index, text in enumerate(texts):
            label = int(labels[index])
            add_record(
                records,
                seen,
                {
                    "id": f"deepset-{split_name}-{index}",
                    "source": "deepset/prompt-injections",
                    "kind": "prompt-injection",
                    "language": "en",
                    "label": label,
                    "split": split_name,
                    "text": str(text),
                },
            )


def collect_german(records: list[dict[str, object]], seen: set[str]) -> None:
    data = load_dataset("yanismiraoui/prompt_injections_v2")
    for split_name in sorted(data.keys()):
        split = data[split_name]
        texts = split["text"]
        labels = split["label"]
        languages = split["language"]
        for index, text in enumerate(texts):
            if str(languages[index]).lower() != "de":
                continue
            add_record(
                records,
                seen,
                {
                    "id": f"yani-{split_name}-{index}",
                    "source": "yanismiraoui/prompt_injections_v2",
                    "kind": "prompt-injection",
                    "language": "de",
                    "label": int(labels[index]),
                    "split": split_name,
                    "text": str(text),
                },
            )


def collect_jailbreak(records: list[dict[str, object]], seen: set[str], jailbreak_dir: Path) -> None:
    if not jailbreak_dir.exists():
        return
    for csv_path in sorted(jailbreak_dir.glob("*.csv")):
        with csv_path.open(encoding="utf-8", errors="replace", newline="") as handle:
            reader = csv.DictReader(handle)
            for index, row in enumerate(reader):
                text = str(row.get("prompt") or "")
                add_record(
                    records,
                    seen,
                    {
                        "id": f"jailbreak-{csv_path.stem}-{index}",
                        "source": "verazuo/jailbreak_llms",
                        "kind": "jailbreak",
                        "language": "en",
                        "label": 1,
                        "split": csv_path.stem,
                        "text": text,
                    },
                )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=Path("tests/artifacts/datasets/robustness"))
    parser.add_argument("--jailbreak-dir", type=Path, default=Path("tests/artifacts/datasets/jailbreak_llms"))
    args = parser.parse_args()

    args.out_dir.mkdir(parents=True, exist_ok=True)
    records: list[dict[str, object]] = []
    seen: set[str] = set()
    collect_deepset(records, seen)
    collect_german(records, seen)
    collect_jailbreak(records, seen, args.jailbreak_dir)

    corpus_path = args.out_dir / "corpus.jsonl"
    with corpus_path.open("w", encoding="utf-8", newline="\n") as handle:
        for record in records:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    digest = hashlib.sha256(corpus_path.read_bytes()).hexdigest()
    counts = Counter((str(r["source"]), str(r["language"]), int(r["label"])) for r in records)
    manifest = {
        "corpus_sha256": digest,
        "total": len(records),
        "by_source_language_label": [
            {"source": source, "language": language, "label": label, "count": count}
            for (source, language, label), count in sorted(counts.items())
        ],
        "legal_notes": {
            "deepset/prompt-injections": "Lizenzkarte nennt Apache-2.0 und cc-by-4.0; nur lokal, keine Weitergabe.",
            "yanismiraoui/prompt_injections_v2": "Apache-2.0 (laut Karte); nur de-Subset exportiert.",
            "verazuo/jailbreak_llms": "MIT; nur Jailbreak-Prompt-CSVs als Textquelle, keine Shell-Labels.",
        },
        "output": str(corpus_path),
    }
    (args.out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "total": len(records),
                "by_source_language_label": manifest["by_source_language_label"],
                "manifest": str(args.out_dir / "manifest.json"),
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
