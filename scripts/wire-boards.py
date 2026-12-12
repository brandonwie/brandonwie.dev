"""Read three complete editions per board from a pinned public Arena release.

Run with uv run --with duckdb scripts/wire-boards.py <revision> <output.json>.
Only needed when refreshing the static example, never during a blog build.
"""
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile
from urllib.request import urlopen

import duckdb


def main(revision: str, destination: Path) -> None:
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Use a full public dataset revision")
    url = f"https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/{revision}"
    boards = {}
    with tempfile.TemporaryDirectory() as folder, duckdb.connect(config={"threads": 2}) as conn:
        for board in ("text", "webdev", "vision", "search"):
            subset = board if board == "webdev" else board + "_style_control"
            path = Path(folder) / f"{board}.parquet"
            with urlopen(f"{url}/{subset}/full-00000-of-00001.parquet", timeout=60) as src:
                with path.open("wb") as out:
                    shutil.copyfileobj(src, out)
            result = conn.execute(
                """SELECT model_name, rank, rating, rating_lower, rating_upper,
                          vote_count, category, leaderboard_publish_date::VARCHAR AS leaderboard_publish_date
                   FROM read_parquet(?) WHERE category = 'overall' AND rank <= 15
                   ORDER BY leaderboard_publish_date DESC, rank ASC LIMIT 100""",
                [str(path)],
            )
            cols = [column[0] for column in result.description]
            boards[board] = {"rows": [{"row": dict(zip(cols, values))} for values in result.fetchall()]}
            print(board, len(boards[board]["rows"]), flush=True)
    destination.write_text(json.dumps({"revision": revision, "boards": boards}), encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]))
