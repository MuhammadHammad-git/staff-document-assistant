"""Measures search quality without calling an AI model. Run: python -m evals.run"""

import json
from pathlib import Path

from app.assistant import MIN_COVERAGE
from app.retrieval import SearchIndex, load_sections

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    index = SearchIndex(load_sections(ROOT / "documents"))
    data = json.loads((ROOT / "evals/questions.json").read_text(encoding="utf-8"))
    first = top4 = accepted = refused = 0
    for question, expected in data["answerable"]:
        results = index.search(question)
        headings = [s.heading for s, _ in results]
        coverage = results[0][1] if results else 0
        first += headings[:1] == [expected]
        top4 += expected in headings
        accepted += headings[:1] == [expected] and coverage >= MIN_COVERAGE
        print(f"{'ok  ' if headings[:1] == [expected] else 'MISS'} {coverage:.2f} {question} -> {headings[:1]}")
    for question in data["unanswerable"]:
        results = index.search(question)
        coverage = results[0][1] if results else 0
        refused += coverage < MIN_COVERAGE
        print(f"{'ok  ' if coverage < MIN_COVERAGE else 'MISS'} {coverage:.2f} (no answer) {question}")
    n, m = len(data["answerable"]), len(data["unanswerable"])
    print(f"\nCorrect section ranked first: {first}/{n}")
    print(f"Correct section in top 4:     {top4}/{n}")
    print(f"Answered correctly, no AI:    {accepted}/{n}")
    print(f"Correctly declined, no AI:    {refused}/{m}")


if __name__ == "__main__":
    main()
