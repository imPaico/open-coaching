# Free Exercise DB snapshot

Source: https://github.com/yuhonas/free-exercise-db
Commit: f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5
Retrieved: 2026-10-13
Records: 876
License: Unlicense (original text in LICENSE.md).

exercises.json preserves IDs, names, primary and secondary muscles, equipment and category from dist/exercises.json. Instructions and media are excluded.
Upstream SHA-256: 5bb747e3fc658f095a60dcbf6d53c96627acdcc6ffb6fffde86f7e26995d40bf

movements.json is an explicit local classification by source ID, based on the upstream movement instructions. It intentionally covers only unambiguous squat, hinge, pull and push variants. For example, upright rows, straight-arm pulldowns, Cuban presses, triceps presses and complex Olympic lifts are not inferred from a word in the name or from the upstream push/pull field. Unlisted exercises still have their upstream category and muscle tags. No runtime classification or upstream updates occur.
