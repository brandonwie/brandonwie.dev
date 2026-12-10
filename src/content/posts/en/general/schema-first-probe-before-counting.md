---
title: 'A Column Name Is a Hypothesis: Probing the Schema Before Counting'
description: >-
  A count of Y means little until something shows which column holds Y. In the
  public TrackID3x3 basketball dataset, a column named attribute held what I
  read as player identity labels, not shot events. The probe that showed it, a
  short procedure, and where it costs time.
date: 2026-05-13T00:00:00.000Z
updated: "2026-12-10"
tags:
  - general
  - ai-ml
  - transferable
category: general
draft: false
lang: en
expanded: true
references:
  - url: 'https://arxiv.org/html/2503.18282v2#S4.SS1'
    title: 'TrackID3x3 paper (arXiv 2503.18282v2), §4.1 Track-ID Task'
    type: official
  - url: >-
      https://openrefine.org/docs/technical-reference/clustering-in-depth#fingerprint
    title: 'OpenRefine docs: Clustering Methods In-depth, Fingerprint'
    type: official
  - url: 'https://github.com/Quartz/bad-data-guide#field-names-are-ambiguous'
    title: 'The Quartz guide to bad data: Field names are ambiguous'
    type: authoritative
  - url: 'https://github.com/open-starlab/TrackID3x3'
    title: TrackID3x3 dataset repo (concrete example surface)
    type: community
source_content_hash: 0e93ed993d85e5495e41d766382c2979ec0c873b118bd3b60e176dbb0036d799
---

When a question has the shape "does dataset X contain enough Y for goal Z?", the quick answer is a one-liner that scans rows or columns for tokens that look like Y and reports a count. What I found is that the count means nothing until something has shown which column holds Y. Before that, a column name is a guess about meaning, and the count measures the guess.

I ran into this on 2026-05-13 with TrackID3x3, a public dataset of fixed-camera 3x3 basketball videos with player tracking. A column named `attribute` looked like the place to count shot events. It held something else. This post covers that case, the two ways a confident wrong count gets produced, and a short probe procedure that puts the meaning check before the count.

## The case: a column called `attribute`

[TrackID3x3](https://github.com/open-starlab/TrackID3x3) has three subsets (Indoor, Outdoor and Drone) with bounding boxes for the six on-court players. The video files download separately; the ground-truth annotation files sit in the repository's `ground_truth/` directory. In the copy I probed, the files under `transformed_MOT_with_attributes/` were `.txt` files with five columns:

```text
frame, ID, x, y, attribute
```

MOT is short for multi-object tracking, the abbreviation the TrackID3x3 paper also uses. My reading of the layout is one row per tracked player per frame.

The project I was working on dealt with shot attribution. From that angle, `transformed_MOT_with_attributes` reads as "tracking data with shot attributes attached", and the naive reading of the last column was that it must hold the shot label. A reviewer caught that assumption, and a probe of the column's values settled it. The column held six values, which I read like this:

| Values                         | Prefix        | Suffix                       |
| ------------------------------ | ------------- | ---------------------------- |
| `O_top`, `O_right`, `O_left`   | `O` = offense | position: top, right or left |
| `D_top`, `D_right`, `D_left`   | `D` = defense | position: top, right or left |

None of them is a shot. [Section 4.1 of the TrackID3x3 paper](https://arxiv.org/html/2503.18282v2#S4.SS1) explains what they most likely are. For the Indoor subset, the authors define two identification labels per player. `team` is offense or defense and "indicates whether the player was on the offensive or defensive team at the start of the video", and `initial_position` is top, left or right and "indicates the position at the start of the video". (Outdoor players are identified by team and jersey number instead.)

The paper never names the file's `attribute` column, so matching the six values to those two definitions is my own reading of the data. In that reading, the column holds each player's team and starting position: an identity label that says who a row is about, not what happened in it.

The shot events were somewhere else: in a sibling `delimitation_frames/` directory, as CSV files with free-text event labels.

Had the count run on `attribute` first, the output would have been precise nonsense: a line such as "TrackID3x3 contains N shot events", with a real-looking N, about a column that records no shot events at all.

## Two ways a wrong count looks right

Looking back at the case, I see two separate failure modes that feed the same hole.

### Names drift from meaning

A directory or column name tells you what a field might hold, not what it does hold. [The Quartz guide to bad data](https://github.com/Quartz/bad-data-guide#field-names-are-ambiguous) puts the general problem this way: "Field names in data are never as specific as we would like, but particular concern should be applied to those that could obviously mean two or more things."

`attribute` is one of those names. To a project about shots it read as a shot attribute, but by my reading of the data it held an identity label. Until something checks the values, mapping a schema name to a concept is a guess.

### Aggregation hides the question

A `wc -l` over the matching rows, or one number read off a pandas `value_counts()`, is a count with no record of why those rows were chosen. In my experience, once that number is in a report, the question "but does this column mean Y?" tends not to get asked. As I see it, the shape of the report signals a confidence that nobody earned.

## The probe: meaning first, count second

The fix I wrote down is a probe phase before any aggregation, with two rules:

1. Find which file, column or field holds the concept. Read about 10 rows of the file. List the distinct values of the candidate column with their counts. Check that the values are plausible for the concept: shot events should look like `FG success` or `FG failure`, not `O_top` or `D_left`.
2. Count only after the schema is confirmed. The count is then a measurement, not a discovery.

Here is rule 1 as a shell probe. The file is a made-up sample in the five-column shape I saw. The coordinates and the comma delimiter are invented for the illustration; only the six labels come from the dataset.

```bash
# Made-up sample: frame, ID, x, y, attribute (coordinates invented)
cat > tracks_sample.txt <<'EOF'
1,1,3.10,7.42,O_top
1,2,5.88,2.05,O_left
1,3,0.97,2.61,O_right
1,4,3.35,6.80,D_top
1,5,6.12,2.44,D_left
1,6,1.20,3.02,D_right
2,1,3.15,7.30,O_top
2,2,5.80,2.11,O_left
2,3,1.02,2.70,O_right
2,4,3.40,6.71,D_top
2,5,6.05,2.50,D_left
2,6,1.25,3.10,D_right
EOF

# Read about 10 raw rows.
head -n 10 tracks_sample.txt

# List each distinct value of the candidate column with its count.
cut -d, -f5 tracks_sample.txt | sort | uniq -c | sort -rn
```

The second command prints:

```text
   2 O_top
   2 O_right
   2 O_left
   2 D_top
   2 D_right
   2 D_left
```

`cut -d, -f5` takes the fifth comma-separated field, `sort | uniq -c` counts each distinct value, and `sort -rn` puts the most frequent first. What rules the column out is reading the six values: they name a team and a position, and none of them names a shot. A total of the column would have hidden exactly that.

The full procedure, including what to do when nothing or more than one thing matches, fits in a few lines of pseudo-code:

```text
Pseudo-code, not a runnable script.

For each "does dataset X contain enough Y" question:
    1. Where might Y live? List candidate file paths or columns.
    2. For each candidate, read N=10 rows + unique-value distribution.
    3. Reject candidates whose values are not in Y's semantic class.
    4. If no candidate survives → "Y not in dataset" is the answer.
       Stop. Count produces 0 / false-positive otherwise.
    5. If exactly one candidate survives → count.
    6. If >1 candidate survives → reconcile (often they're related
       but distinct: tracking column + event column, etc.).
```

Step 4 makes the probe the place where **missing** data shows up. If no column in the dataset encodes Y, the count question cannot be answered from that dataset, and stopping there saves the time it would take to derive Y from proxies. Step 6 matches the TrackID3x3 layout: the tracking files say who each player is and where, and the event CSVs say what happened. Both are about the game, and they answer different questions.

## Free-text labels need normalizing before the count

The event CSVs had no controlled vocabulary file, that is, no list of the allowed labels. Among the labels I found were `FG failure`, `FG success`, and two spellings of one event: "Out of bounds" with one space, and a typo with two spaces between "of" and "bounds". Counted as written, that typo alone splits one event into two buckets.

This Python snippet shows the split and one way to close it. The list is made up; only the label spellings come from the CSVs.

```python
from collections import Counter

labels = ["FG success", "FG failure", "Out of  bounds", "Out of bounds", "FG success"]

print(Counter(labels))
print(Counter(" ".join(label.split()) for label in labels))
```

It prints:

```text
Counter({'FG success': 2, 'FG failure': 1, 'Out of  bounds': 1, 'Out of bounds': 1})
Counter({'FG success': 2, 'Out of bounds': 2, 'FG failure': 1})
```

Splitting each label on whitespace and joining the pieces back with single spaces merges the two spellings. OpenRefine's default clustering method includes the same move. The [OpenRefine docs on the fingerprint method](https://openrefine.org/docs/technical-reference/clustering-in-depth#fingerprint) list its steps: trim leading and trailing whitespace, lowercase, remove punctuation and control characters, fold extended Western characters to ASCII, "split the string into whitespace-separated tokens", sort the tokens and drop duplicates, and "join the tokens back together". The two "Out of bounds" spellings get the same key because of the split and rejoin. Trimming alone would not merge them, since the extra space sits inside the label, not at its ends.

The approaches I see differ in how much they merge:

| Approach                                                   | Merges                                                       | Trade-off                                                                                                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Collapse whitespace (`" ".join(s.split())`)                | Whitespace variants only                                     | Narrow: case and punctuation variants stay split                                                                                                          |
| OpenRefine fingerprint key                                 | Whitespace, case, punctuation, accent and word-order variants | Broader, so it can merge labels that should stay apart: sorted tokens give two labels with the same words in a different order one key, and the docs show ASCII folding merging two likely different names |
| Map each observed label to a controlled vocabulary         | Whatever the mapping lists                                   | Needs the full list of observed values first, which is what the probe produces                                                                            |

## Where the probe costs time

The probe is not free. These are the three costs and risks I noted:

- It feels slow when you "already know" the dataset. A skim of the README gives that feeling. The TrackID3x3 README, for example, explains how to run its attribute identification step but does not list the column's values. In my TrackID3x3 probe, two of the three candidate files felt obvious, and one of them was wrong. My takeaway from that miss: the skim does not replace reading the values.
- A false-positive count can get locked in. The risk I see: once a plausible wrong number lands in a doc or a pull request description, later readers can cite it, and the column-meaning bug becomes load-bearing. One counter is to put the probe's result (which column, which values) in the write-up next to the count, even when the count is the headline.
- Some columns can mix kinds of rows. As an illustration, not from TrackID3x3: a `category` field might hold the shot outcome on some rows and the turnover type on others, with no row-type field to tell them apart. Listing the distinct values shows the mix; a single total count hides it.

## When it fits, and when it matters less

Where I would reach for it:

- The first analysis of an unfamiliar dataset.
- Reviewing a "find all X" query. The question I would ask is "what column is X in, and how do you know?"
- Moving a free-text column to a controlled vocabulary. The probe's list of observed values is the migration's input.

Where it matters less: tightly typed columns with a documented schema you trust, such as Parquet files with explicit types or Protobuf-defined messages. Explicit types fix a field's type, not its meaning, so the probe still works as a sanity check there. In my view, it is only less urgent.

## Takeaway

"Count rows where column = X" is a measurement. "This column means X" is a hypothesis. In the TrackID3x3 case, reading the distinct values of one column was enough to reject the hypothesis before any count ran, and to send the count to the event CSVs where the shots were recorded.

## References

- [TrackID3x3 paper (arXiv 2503.18282v2), §4.1 Track-ID Task](https://arxiv.org/html/2503.18282v2#S4.SS1)
- [OpenRefine docs: Clustering Methods In-depth, Fingerprint](https://openrefine.org/docs/technical-reference/clustering-in-depth#fingerprint)
- [The Quartz guide to bad data: Field names are ambiguous](https://github.com/Quartz/bad-data-guide#field-names-are-ambiguous)
- [TrackID3x3 dataset repository](https://github.com/open-starlab/TrackID3x3)
