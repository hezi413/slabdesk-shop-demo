"""Explicit language markers shared with the browser and Workers."""
import json
import re
from pathlib import Path

DEFINITIONS = json.loads((Path(__file__).resolve().parents[1]/'dist/card-languages.json').read_text(encoding='utf8'))
ALIASES = {word.lower(): name for name, words in DEFINITIONS.items() for word in [name, *words]}
ALIASES.update({word: 'Chinese' for word in ('chinese', '中文', '中文版')})
def term(word):
    return rf'(?<![a-z0-9]){re.escape(word)}(?![a-z0-9])' if word[0].isascii() else re.escape(word)
PATTERN = re.compile('|'.join(term(w) for w in sorted(ALIASES, key=len, reverse=True)), re.I)
def detected(text):
    return {ALIASES[m[0].lower()] for m in PATTERN.finditer(text or '')}
def language(text):
    hits=detected(text)
    return next(iter(hits)) if len(hits)==1 and hits<=DEFINITIONS.keys() else ''
def strip_language(text):
    return PATTERN.sub(' ',text).strip(' ·,;|/–-')
