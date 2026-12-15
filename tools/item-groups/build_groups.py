"""Convert the 'Item review' sheet into src/lib/editor/inventory/item-groups.json.

A row's corrected columns (K-N) win over the proposal (D-G). 'Also listed under'
adds extra branches separated by ';'.
"""
import json, sys
import openpyxl

review_xlsx, out_json = sys.argv[1:3]
ws = openpyxl.load_workbook(review_xlsx, data_only=True)["Item review"]
rows = list(ws.iter_rows(values_only=True))
head = rows[0]
col = {name: i for i, name in enumerate(head)}

def clean(cells):
    return [str(c).strip() for c in cells if c is not None and str(c).strip()]

# A corrected Parent Group that starts with "Exclude" (e.g. "Exclude this from
# item list") removes the item from the Add item list altogether (placeholder
# objects such as Seed Spot). Any wording works, since no real group starts so.
EXCLUDE = "exclude"
paths, index, items, excluded = [], {}, {}, []
def path_id(path):
    key = tuple(path)
    if key not in index:
        index[key] = len(paths)
        paths.append(list(path))
    return index[key]

for r in rows[1:]:
    item = r[col["Item"]]
    if not item: continue
    corrected = clean(r[col["Correct: Parent Group"]:col["Correct: SubType2"] + 1])
    if corrected and corrected[0].lower().startswith(EXCLUDE):
        excluded.append(str(item))
        continue
    primary = corrected or clean(r[col["Parent Group"]:col["SubType2"] + 1])
    ids = [path_id(primary)] if primary else []
    extra = r[col["Also listed under"]]
    for part in str(extra or "").split(";"):
        p = [s.strip() for s in part.split(">") if s.strip()]
        if p and path_id(p) not in ids: ids.append(path_id(p))
    if ids: items[str(item)] = ids

json.dump({"paths": paths, "items": items, "excluded": sorted(excluded)}, open(out_json, "w", encoding="utf8"),
          ensure_ascii=False, separators=(",", ":"))
print(len(items), "items,", len(paths), "distinct branches,", len(excluded), "excluded ->", out_json)
