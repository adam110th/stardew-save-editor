# Item grouping

These scripts build the "Item grouping" tree in the Add item list
(`src/lib/editor/inventory/item-groups.json`).

The reviewed spreadsheet `stardew-hierarchy-review.xlsx` (repo root) is the source of truth. Its `Your hierarchy` sheet keeps
the original branch layout the review started from.

## Rebuilding after editing the review

On the `Item review` sheet, type the branch you want in the blue columns K–N (Parent Group, Type, SubType1, SubType2).
Columns D–G are used for any row you leave blank. Column H lists extra branches, separated by `;`. Typing
anything starting with `Exclude` (e.g. `Exclude this from item list`) in column K hides that item from the list.

```sh
pip install openpyxl
python tools/item-groups/build_groups.py stardew-hierarchy-review.xlsx src/lib/editor/inventory/item-groups.json
```

Items with no branch, such as those added in a game update, appear under **Other**.

## Regenerating proposals from scratch

`classify.py` proposes a branch for every item the editor can add, using the game data in `content/` (not committed). Run
`make_review.py` afterwards to write a fresh review workbook:

```sh
python tools/item-groups/classify.py . proposals.json
python tools/item-groups/make_review.py proposals.json stardew-hierarchy-review.xlsx new-review.xlsx
```

The new workbook starts without corrections, so only use it to start a new review. It takes the original layout from the
existing review's `Your hierarchy` sheet.
