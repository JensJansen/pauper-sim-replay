# logs/validation/

A copy of the parent pauper_sim repo's `checkpoints/<league>/` validation
output, committed here so the stats page has real data to show even when this
submodule is checked out on its own (`checkpoints/` itself is gitignored at
the pauper_sim root). Per league: `metrics.jsonl`, `progress.json`,
`checks/*.jsonl`, and `<deck>/checks/*.jsonl` -- never the `live.pt` /
`archive/*.pt` / `mulligan.pt` model weights, which are multi-GB and not
needed by the stats page. Emptied on 2026-12-23, 2026-12-28 and 2027-01-01, together with `logs/replays/` each time:
every league here was trained on an engine that later fixes changed (the 2026-12 oracle fixes, the deviation
batch of 2026-12-28, then the engine review's fixes of 2027-01-01), so none of their agents is valid any more; the first run on the current engine repopulates it. Per league there is also `manifest.json` (the run's config, model architecture,
code state and sessions; served at `/api/stats/leagues/<league>/manifest`), kept whole like `progress.json`. Likewise `opponent_stats.json` (every training deck's PFSP win/games tally against each
opponent deck and snapshot, cumulative over the run; served at `/api/stats/leagues/<league>/opponents`, shown on the Training tab).

Note the `checks/` shape here is NOT a copy of `checkpoints/<league>/checks/`'s
own layout: the parent repo's canonical copy still writes one
`<check>_<N>games.json` file per cadence tick, forever (unbounded, but it's
gitignored local disk, not a git-size concern). The mirror consolidates
every check's history into one growing `checks/<check>.jsonl` instead -- one
compact line per cadence tick, self-describing via its own
`"cumulative_games"` field -- since a new small file per tick, forever,
committed to a public repo, doesn't scale the way an append-only file does.
See `src/webapp_publish/mirror.py`'s `mirror_json`/`_consolidated_check_path` in the
parent repo for the write side, and `app.py`'s `stats_checks`/
`stats_check_detail` here for how a per-snapshot request resolves to one
line in the consolidated file. The old one-file-per-snapshot shape is no
longer understood on the read side -- every league here has been migrated.

## compare/

`compare/<a>_vs_<b>.json` -- matched-age head-to-head results between two training arms, as written by the parent
repo's `analysis/eval/compare_arms.py --out <path>` (`{a, b, ids, rows: [{deck, snapshot, games, a_wins, b_wins,
no_winner}]}`; snapshot id k is the arm's snapshot at about (k+1) x 192 games/deck). Not mirrored automatically: copy
a result here (or point `--out` here) to publish it. Served whole at `/api/stats/compare` and shown on the
Compare tab.

## Kept current automatically

`src/validation/_common.py`, `rl/league/metrics.py`, `rl/league/manifest.py` and
`rl/league/league_runner.py` (all in the parent pauper_sim repo) write here directly as a side effect of every
write they make to `checkpoints/<league>/` -- see `src/webapp_publish/mirror.py` there.
Each mirror write is best-effort: it silently no-ops if this submodule isn't
checked out (`webapp_publish.mirror.webapp_ready()`), or for anything that isn't a
real league under `checkpoints/` (a benchmark harness's throwaway dir, a
test's `tmp_path`). It never raises -- a webapp mirroring hiccup must never
take training down with it.

Nothing to run by hand: after every validation cadence tick the parent repo's
`src/webapp_publish/sync.py` prunes each league's `checks/*.jsonl` to its newest 10
cadence ticks (`metrics.jsonl` and `progress.json` are kept whole), commits this
directory's league folders (not this README) plus `logs/replays/` to `main`,
pushes, and bumps the parent's submodule pointer.

## One-time bootstrap (already done, kept here for reference)

The first population of this directory, before the automatic mirroring
above existed, was a manual copy from the pauper_sim repo root:

```python
import shutil
from pathlib import Path

SRC = Path("checkpoints")
DST = Path("src/webapp/logs/validation")

for league_dir in SRC.iterdir():
    if not league_dir.is_dir() or not (league_dir / "metrics.jsonl").is_file():
        continue
    dst_league = DST / league_dir.name
    dst_league.mkdir(parents=True, exist_ok=True)
    for fname in ("metrics.jsonl", "progress.json"):
        if (league_dir / fname).is_file():
            shutil.copy2(league_dir / fname, dst_league / fname)
    for checks_dir in league_dir.rglob("checks"):
        rel = checks_dir.relative_to(league_dir)
        dst_checks = dst_league / rel
        dst_checks.mkdir(parents=True, exist_ok=True)
        for f in checks_dir.glob("*.json"):
            shutil.copy2(f, dst_checks / f.name)
```

Only still useful for a from-scratch bootstrap of a league that trained
entirely before the automatic mirroring existed, or for backfilling a gap
left by the submodule being uninitialized for a stretch of training.

Note this script predates the consolidated `checks/<check>.jsonl` format
above -- run as written today, it reproduces the old one-file-per-cadence-
tick shape, which `app.py` no longer reads. Don't run it as-is; either
adapt it to append each check's payload as one line to
`checks/<check>.jsonl` directly, or just retrain -- the automatic mirroring
already writes in the consolidated shape.
