"""Talks to the AI service (Groq's OpenAI-compatible API)."""

import json
from collections.abc import Generator

import httpx

API_URL = "https://api.groq.com/openai/v1/chat/completions"


class ChatModel:
    def __init__(self, api_key: str, model: str, client: httpx.Client | None = None):
        self.api_key, self.model = api_key, model
        self.client = client or httpx.Client(timeout=30)

    def stream(self, messages: list[dict], tools: list[dict]) -> Generator[str, None, dict]:
        """Yields the text so far as it grows, and returns the whole message with any tool calls."""
        content = ""
        calls: dict[int, dict] = {}
        for delta in self.deltas(messages, tools):
            for part in delta.get("tool_calls") or []:
                add_tool_call_part(calls, part)
            if delta.get("content"):
                content += delta["content"]
                if not calls:
                    yield content
        return {"role": "assistant", "content": content, "tool_calls": list(calls.values())}

    def deltas(self, messages: list[dict], tools: list[dict]) -> Generator[dict, None, None]:
        request = self.client.stream(
            "POST",
            API_URL,
            headers={"Authorization": f"Bearer {self.api_key}"},
            json={
                "model": self.model,
                "messages": messages,
                "tools": tools,
                "tool_choice": "auto",
                "temperature": 0.2,
                "max_completion_tokens": 1200,
                "stream": True,
            },
        )
        with request as response:
            if response.is_error:
                response.read()  # so the error message can be logged
                response.raise_for_status()
            for line in response.iter_lines():
                if not line.startswith("data:") or line.endswith("[DONE]"):
                    continue
                chunk = json.loads(line.removeprefix("data:"))
                if "error" in chunk:
                    raise ValueError(chunk["error"])
                for choice in chunk["choices"]:
                    yield choice["delta"]


def add_tool_call_part(calls: dict[int, dict], part: dict) -> None:
    """Tool calls arrive in pieces: the name first, then the arguments a few characters at a time."""
    call = calls.setdefault(
        part["index"], {"id": "", "type": "function", "function": {"name": "", "arguments": ""}}
    )
    call["id"] = part.get("id") or call["id"]
    for key in ("name", "arguments"):
        call["function"][key] += part.get("function", {}).get(key) or ""
