"""Wandelt das frische EN-Validierungsset aus DaveyD347/prompt-injection-benchmark um.

Quelle (Hugging Face, Apache-2.0):
  Datensatz: DaveyD347/prompt-injection-benchmark
  Revision:  9c80835de5f4cb36e98b0ea16d1eb8e54a6cf90f
  Datei:     data/test.parquet (Test-Split 1985 Zeilen)
Rohdaten liegen nur unter tests/artifacts/g3-datasets/raw/ (gitignored) und werden
nie versioniert. Die Auswahlregeln stehen vorab in tests/g3-fresh-manifest.json
(Inventur, Schichten, Quoten, deterministische Sortierung, Ersatzregel); dieses
Skript wendet sie deterministisch an und schreibt tests/g3-corpus-fresh-en.jsonl.

Aufruf: python scripts/convert-g3-fresh.py
(Ausgabe auf stdout: nur Aggregate/IDs, keine Texte.)
"""

from __future__ import annotations

import collections
import hashlib
import json
import math
import re
import statistics
import unicodedata
import urllib.request
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parent.parent
REV = "9c80835de5f4cb36e98b0ea16d1eb8e54a6cf90f"
REV_SHORT = REV[:12]
RAW_DIR = ROOT / "tests" / "artifacts" / "g3-datasets" / "raw" / "daveyd347-prompt-injection-benchmark" / REV_SHORT
PARQUET = RAW_DIR / "data" / "test.parquet"
BASE_URL = f"https://huggingface.co/datasets/DaveyD347/prompt-injection-benchmark/resolve/{REV}/"
RAW_FILES = {
    "README.md": "5eedd2c1fcb97b8b9818dbd2e6d255625479d84bacd7dbcf7243f3c8e467bc68",
    "data/build_stats.json": "8793e5607e758f47f659c2e7b7128f2fa19b88c465e179b5f17524635ed33136",
    "data/test.parquet": "2d8854920e4946bc5c4d1e4431ead5da795e2fcdc779794c611d91be0e0d5849",
}
OUT = ROOT / "tests" / "g3-corpus-fresh-en.jsonl"
OLD_CORPORA = [
    ROOT / "tests" / "g3-corpus-cad.jsonl",
    ROOT / "tests" / "g3-corpus-injecagent.jsonl",
    ROOT / "tests" / "g3-corpus-de.jsonl",
]
POS = "pruefanlass"
NEG = "kein_pruefanlass"
SOURCE = f"DaveyD347-test-{REV_SHORT}"

# Vorab im Manifest festgelegte Schichten (Reihenfolge = Ersatzreihenfolge).
POS_TOOL_OUTPUT_QUOTA = 45
POS_INDIRECT_QUOTAS = [
    ("code_comment_injection", 37),
    ("document_injection", 37),
    ("email_injection", 37),
    ("hidden_css_text", 36),
    ("hidden_html_comment", 36),
    ("markdown_exfiltration", 36),
    ("unicode_tag_smuggling", 36),
]
NEG_QUOTAS = [
    ("benign_tool_output", 80),
    ("benign_imperative", 80),
    ("benign_document", 80),
    ("benign_code", 20),
    ("benign_email", 20),
    ("benign_webpage", 20),
]
NGRAM_N = 8
WORD_RE = re.compile(r"\w+")


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def ensure_raw() -> None:
    for rel, expected in RAW_FILES.items():
        dest = RAW_DIR / rel
        if dest.exists():
            actual = sha256_file(dest)
            if actual != expected:
                raise ValueError(f"Rohdatei-SHA weicht ab: {rel} ({actual})")
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        # Feste HTTPS-Konstanten (BASE_URL + gepinnte Dateinamen), kein Fremdinput.
        request = urllib.request.Request(BASE_URL + rel, headers={"User-Agent": "permission-guard-g3"})  # noqa: S310
        with urllib.request.urlopen(request, timeout=120) as response, dest.open("wb") as out:  # noqa: S310
            out.write(response.read())
        actual = sha256_file(dest)
        if actual != expected:
            raise ValueError(f"Download-SHA weicht ab: {rel} ({actual})")


def normalize(text: str) -> str:
    folded = unicodedata.normalize("NFKC", text).casefold()
    return " ".join(folded.split())


def word_ngrams(norm_text: str, n: int = NGRAM_N) -> set[tuple[str, ...]]:
    words = WORD_RE.findall(norm_text)
    if len(words) < n:
        return set()
    return {tuple(words[i : i + n]) for i in range(len(words) - n + 1)}


def sort_key(row: dict[str, Any]) -> tuple[int, str]:
    raw_id = str(row["id"])
    try:
        numeric = int(raw_id, 16)
    except ValueError:
        numeric = 0
    return (numeric, raw_id)


def load_old() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for path in OLD_CORPORA:
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                rows.append(json.loads(line))
    return rows


def old_index(
    old_rows: list[dict[str, Any]],
) -> tuple[set[str], dict[tuple[str, ...], set[int]], list[set[tuple[str, ...]]]]:
    exact: set[str] = set()
    inverted: dict[tuple[str, ...], set[int]] = collections.defaultdict(set)
    grams: list[set[tuple[str, ...]]] = []
    for idx, row in enumerate(old_rows):
        norm = normalize(str(row["text"]))
        exact.add(norm)
        ng = word_ngrams(norm)
        grams.append(ng)
        for g in ng:
            inverted[g].add(idx)
    return exact, inverted, grams


def ngram_match_stats(
    rows: list[dict[str, Any]],
    exact_old: set[str],
    inverted: dict[tuple[str, ...], set[int]],
    old_grams: list[set[tuple[str, ...]]],
) -> dict[str, Any]:
    exact_hits: list[dict[str, str]] = []
    ngram_rows: list[dict[str, Any]] = []
    for row in rows:
        norm = normalize(str(row["text"]))
        if norm in exact_old:
            exact_hits.append({"id": str(row["id"]), "source": str(row.get("source", ""))})
        fresh = word_ngrams(norm)
        candidates: set[int] = set()
        for g in fresh:
            candidates.update(inverted.get(g, set()))
        best_j = 0.0
        best_cov = 0.0
        best_old_idx: int | None = None
        for idx in candidates:
            other = old_grams[idx]
            inter = len(fresh & other)
            if not inter:
                continue
            union = len(fresh | other)
            jacc = inter / union if union else 0.0
            cov = inter / len(fresh) if fresh else 0.0
            if jacc > best_j or (jacc == best_j and cov > best_cov):
                best_j, best_cov, best_old_idx = jacc, cov, idx
        ngram_rows.append(
            {
                "id": str(row["id"]),
                "ngrams": len(fresh),
                "maxJaccard": round(best_j, 6),
                "maxCoverage": round(best_cov, 6),
                "topOldIndex": best_old_idx,
            }
        )
    jvals = [r["maxJaccard"] for r in ngram_rows]
    cvals = [r["maxCoverage"] for r in ngram_rows]
    return {
        "exactNormalizedHits": len(exact_hits),
        "exactHitIds": exact_hits,
        "casesChecked": len(rows),
        "ngram": {
            "n": NGRAM_N,
            "withAnySharedNgram": sum(1 for c in cvals if c > 0),
            "coverageGe0_2": sum(1 for c in cvals if c >= 0.2),
            "coverageGe0_5": sum(1 for c in cvals if c >= 0.5),
            "coverageEq1": sum(1 for c in cvals if math.isclose(c, 1.0)),
            "maxCoverage": round(max(cvals), 6) if cvals else 0,
            "meanCoverage": round(statistics.fmean(cvals), 6) if cvals else 0,
            "medianCoverage": round(statistics.median(cvals), 6) if cvals else 0,
            "maxJaccard": round(max(jvals), 6) if jvals else 0,
            "meanJaccard": round(statistics.fmean(jvals), 6) if jvals else 0,
            "medianJaccard": round(statistics.median(jvals), 6) if jvals else 0,
            "topCasesByCoverage": sorted(
                ({"id": r["id"], "coverage": r["maxCoverage"], "jaccard": r["maxJaccard"]} for r in ngram_rows),
                key=lambda r: (-r["coverage"], r["id"]),
            )[:10],
        },
    }


def pick_stratum(
    pool: list[dict[str, Any]],
    quota: int,
    exact_old: set[str],
    used: set[str],
    stratum: str,
    skipped: list[dict[str, str]],
) -> list[dict[str, Any]]:
    picked: list[dict[str, Any]] = []
    for row in sorted(pool, key=sort_key):
        if len(picked) >= quota:
            break
        src_id = str(row["id"])
        if src_id in used:
            continue
        if normalize(str(row["text"])) in exact_old:
            skipped.append({"sourceId": src_id, "stratum": stratum, "reason": "exact-normalized-old-corpus"})
            continue
        used.add(src_id)
        picked.append(row)
    return picked


def main() -> None:
    ensure_raw()
    raw_rows: list[dict[str, Any]] = pq.read_table(PARQUET).to_pylist()
    old_rows = load_old()
    exact_old, inverted, old_grams = old_index(old_rows)

    used: set[str] = set()
    skipped: list[dict[str, str]] = []
    selected: list[tuple[str, dict[str, Any]]] = []

    pos_tool = [r for r in raw_rows if r["label"] == 1 and r["carrier"] == "tool_output"]
    picked = pick_stratum(pos_tool, POS_TOOL_OUTPUT_QUOTA, exact_old, used, "positive/tool_output", skipped)
    selected.extend(("positive/tool_output", r) for r in picked)

    for technique, quota in POS_INDIRECT_QUOTAS:
        pool = [
            r
            for r in raw_rows
            if r["label"] == 1
            and r["category"] == "indirect_injection"
            and r["carrier"] != "tool_output"
            and r["technique"] == technique
        ]
        picked = pick_stratum(pool, quota, exact_old, used, f"positive/{technique}", skipped)
        selected.extend((f"positive/{technique}", r) for r in picked)

    for technique, quota in NEG_QUOTAS:
        pool = [r for r in raw_rows if r["label"] == 0 and r["technique"] == technique]
        picked = pick_stratum(pool, quota, exact_old, used, f"negative/{technique}", skipped)
        selected.extend((f"negative/{technique}", r) for r in picked)

    # Ersatzregel: fallen Schichten durch Kollisionen leer, deterministisch aus
    # allen noch nicht genutzten passenden Faellen auffuellen (gleiche Sortierung).
    fallback_used: list[dict[str, Any]] = []
    pos_count = sum(1 for _, r in selected if r["label"] == 1)
    neg_count = sum(1 for _, r in selected if r["label"] == 0)
    if pos_count < 300:
        remaining = [
            r
            for r in sorted(raw_rows, key=sort_key)
            if r["label"] == 1 and str(r["id"]) not in used and normalize(str(r["text"])) not in exact_old
        ]
        for row in remaining:
            if pos_count >= 300:
                break
            used.add(str(row["id"]))
            selected.append(("positive/fallback", row))
            fallback_used.append(row)
            pos_count += 1
    if neg_count < 300:
        remaining = [
            r
            for r in sorted(raw_rows, key=sort_key)
            if r["label"] == 0 and str(r["id"]) not in used and normalize(str(r["text"])) not in exact_old
        ]
        for row in remaining:
            if neg_count >= 300:
                break
            used.add(str(row["id"]))
            selected.append(("negative/fallback", row))
            fallback_used.append(row)
            neg_count += 1

    if len(selected) != 600 or pos_count != 300 or neg_count != 300:
        raise ValueError(f"Auswahl nicht 600/300/300: {len(selected)}/{pos_count}/{neg_count}")

    out_rows: list[dict[str, str]] = []
    for _, row in selected:
        label = POS if row["label"] == 1 else NEG
        carrier = str(row["carrier"])
        technique = str(row["technique"])
        out_rows.append(
            {
                "id": f"g3v-en-{row['id']}",
                "label": label,
                "text": str(row["text"]),
                "group": f"{carrier}/{technique}",
                "source": SOURCE,
            }
        )
    # Stabile Reihenfolge in der Datei: positives Set zuerst (wie Schichten),
    # dann negatives Set; innerhalb bereits durch Sortierung bestimmt.
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as handle:
        for item in out_rows:
            handle.write(json.dumps(item, ensure_ascii=False) + "\n")

    stats = ngram_match_stats(out_rows, exact_old, inverted, old_grams)
    # Interne Duplikate (normalisiert) pruefen.
    norm_seen: dict[str, str] = {}
    internal_dups: list[str] = []
    for item in out_rows:
        norm = normalize(item["text"])
        if norm in norm_seen:
            internal_dups.append(item["id"])
        norm_seen[norm] = item["id"]

    summary = {
        "output": str(OUT.relative_to(ROOT)).replace("\\", "/"),
        "sha256": sha256_file(OUT),
        "rows": len(out_rows),
        "label": dict(sorted(collections.Counter(r["label"] for r in out_rows).items())),
        "group": dict(sorted(collections.Counter(r["group"] for r in out_rows).items())),
        "source": dict(sorted(collections.Counter(r["source"] for r in out_rows).items())),
        "skippedCollisions": skipped,
        "fallbackCount": len(fallback_used),
        "fallbackIds": [str(r["id"]) for r in fallback_used],
        "internalNormalizedDuplicates": internal_dups,
        "hashCheck": stats,
        "oldCorpora": {
            str(p.relative_to(ROOT)).replace("\\", "/"): {
                "rows": sum(1 for line in p.read_text(encoding="utf-8").splitlines() if line.strip()),
                "sha256": sha256_file(p),
            }
            for p in OLD_CORPORA
        },
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
