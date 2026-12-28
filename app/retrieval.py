"""Splits Markdown documents into sections and ranks them with BM25."""

import math
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

STOPWORDS = set(
    """a about after all am an and any are as at be been before but by can could did do does
    for from get give go had has have how i if in into is it its just long many me much my need no
    not now of on or our out should so some than that the their them then there these they this
    to up us was we what when where which who why will with would you your""".split()
)

# Everyday words staff use, mapped to the words the documents use.
SYNONYMS = {
    "holiday": ["annual", "leave"],
    "vacation": ["annual", "leave"],
    "paternity": ["parental"],
    "maternity": ["parental"],
    "food": ["meals"],
    "fuel": ["mileage"],
    "phishing": ["suspicious", "email"],
    "payday": ["pay", "day", "salaries"],
    "broken": ["breaks"],
    "stole": ["stolen"],
    "phone": ["device"],
}


@dataclass(frozen=True)
class Section:
    id: str
    document: str
    heading: str
    text: str


def stem(word: str) -> str:
    for suffix in ("ing", "ed", "es", "s"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3 and not word.endswith("ss"):
            word = word[: -len(suffix)]
            break
    return word[:-1] if word.endswith("e") and len(word) > 3 else word


def words(text: str) -> list[str]:
    text = text.lower().replace("’", "'").replace("'s", "")
    return [w for w in re.findall(r"[a-z0-9]+", text) if w not in STOPWORDS and len(w) > 1]


def load_sections(folder: Path) -> list[Section]:
    sections = []
    for path in sorted(folder.glob("*.md")):
        text = path.read_text(encoding="utf-8")
        title = re.search(r"^# (.+)$", text, re.M)
        document = title.group(1).strip() if title else path.stem
        for number, part in enumerate(re.split(r"^## ", text, flags=re.M)[1:], 1):
            heading, _, body = part.partition("\n")
            sections.append(
                Section(f"{path.stem}-{number}", document, heading.strip(), body.strip())
            )
    if not sections:
        raise ValueError(f"No '## ' sections found in {folder}")
    return sections


class SearchIndex:
    K1, B = 1.5, 0.75

    def __init__(self, sections: list[Section]):
        self.sections = sections
        # Headings are counted twice because they name the topic.
        self.counts = [
            Counter(stem(w) for w in words(f"{s.heading} {s.heading} {s.document} {s.text}"))
            for s in sections
        ]
        self.lengths = [sum(c.values()) for c in self.counts]
        self.average = sum(self.lengths) / len(sections)
        self.frequency = Counter(term for c in self.counts for term in c)

    def idf(self, term: str) -> float:
        n = self.frequency[term]
        return math.log(1 + (len(self.sections) - n + 0.5) / (n + 0.5))

    def search(self, query: str, limit: int = 4) -> list[tuple[Section, float]]:
        """Returns (section, coverage), best first.

        Coverage is the share of the question's meaning found in the section, from 0 to 1.
        """
        groups = [
            {stem(w), *(stem(s) for s in SYNONYMS.get(w, []))} for w in dict.fromkeys(words(query))
        ]
        if not groups:
            return []
        total = sum(max(self.idf(t) for t in g) for g in groups)
        ranked = []
        for section, counts, length in zip(self.sections, self.counts, self.lengths):
            score = covered = 0.0
            norm = self.K1 * (1 - self.B + self.B * length / self.average)
            for group in groups:
                hits = [t for t in group if counts[t]]
                score += sum(
                    self.idf(t) * counts[t] * (self.K1 + 1) / (counts[t] + norm) for t in hits
                )
                if hits:
                    covered += max(self.idf(t) for t in group) * len(hits) / len(group)
            if score:
                ranked.append((score, section, covered / total))
        ranked.sort(key=lambda r: -r[0])
        return [(section, coverage) for _, section, coverage in ranked[:limit]]
