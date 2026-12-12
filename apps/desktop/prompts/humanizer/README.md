# Humanizer

`SKILL.md` and `LICENSE` are vendored unchanged from
[blader/humanizer](https://github.com/blader/humanizer) v4.0.0 (MIT, © 2025 Siqi Chen).

- Large models receive `SKILL.md` in embedded mode (return only the final text).
- Small and local models receive `rule-card.md`, a short summary of the strongest patterns.
- `src/main/writing/humanizer.ts` checks every output in code with per-language word lists,
  whatever the model, and sends flagged spans back for a rewrite.
