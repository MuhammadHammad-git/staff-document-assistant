"""Numbers the document sections used in an answer, and checks the answer's citations against them."""

import re

from .models import Source
from .retrieval import Section

NO_ANSWER = "NO_ANSWER"  # what the model writes when no section answers the question


class Citations:
    """Gives each section found during one question a stable number."""

    def __init__(self) -> None:
        self.sections: list[Section] = []

    def add(self, results: list[tuple[Section, float]]) -> str:
        blocks = []
        for section, _ in results:
            if section not in self.sections:
                self.sections.append(section)
            number = self.sections.index(section) + 1
            blocks.append(f"[{number}] {section.document} / {section.heading}\n{section.text}")
        return "\n\n".join(blocks) or "No matching sections."

    def clean(self, answer: str) -> tuple[str, bool]:
        """Removes citations to sections that were never retrieved, and the opening one.

        Also says whether the text cites a real section anywhere, including at the start.
        """

        def check(match: re.Match) -> str:
            numbers = map(int, re.findall(r"\d+", match[0]))
            return "".join(f"[{n}]" for n in numbers if 1 <= n <= len(self.sections))

        answer = re.sub(r"\[\d+(?:\s*,\s*\d+)*\]", check, answer.replace("【", "[").replace("】", "]"))
        answer = answer.replace("**", "").replace("\u202f", " ").strip()
        return re.sub(r"^(\[\d+\]\s*)+", "", answer), bool(re.search(r"\[\d+\]", answer))

    def resolve(self, answer: str) -> tuple[str, list[Source]]:
        """Returns the finished answer and the sections cited after its facts."""
        answer, _ = self.clean(answer)
        used = dict.fromkeys(int(n) for n in re.findall(r"\[(\d+)\]", answer))
        return answer, [self.source(n) for n in used]

    def preview(self, partial: str) -> str:
        """The part of an unfinished answer that is safe to show: nothing until it names a real section."""
        partial = re.sub(r"(\s*[\[【][^\]】]*|\*+)$", "", partial)  # a citation or bold mark may be half written
        answer, cited = self.clean(partial)
        return answer if cited and len(answer) >= len(NO_ANSWER) and NO_ANSWER not in answer else ""

    def source(self, number: int) -> Source:
        s = self.sections[number - 1]
        return Source(number=number, section_id=s.id, document=s.document, heading=s.heading, text=s.text)
