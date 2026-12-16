"""Build stardew-hierarchy-review.xlsx from proposals.json and the user's hierarchy."""
import json, sys
from collections import Counter
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation

proposals_path, source_xlsx, out_xlsx = sys.argv[1:4]
props = json.load(open(proposals_path, encoding="utf8"))
src = openpyxl.load_workbook(source_xlsx)
# The original hierarchy now lives only inside the review workbook, on its
# "Your hierarchy" sheet. Read that sheet when present, so an existing review
# can seed a new one; a standalone hierarchy workbook uses its first sheet.
src_sheet = src["Your hierarchy"] if "Your hierarchy" in src.sheetnames else src.active
orig_rows = [r for r in src_sheet.iter_rows(values_only=True)][1:]
orig_paths = {tuple(c for c in r[:4] if c) for r in orig_rows if r[0]}

wb = openpyxl.Workbook()
bold = Font(bold=True, color="FFFFFF")
head_fill = PatternFill("solid", fgColor="5B3A1A")
flag_fill = PatternFill("solid", fgColor="FFE7A8")
new_fill = PatternFill("solid", fgColor="D9EAD3")
corr_fill = PatternFill("solid", fgColor="DDEBF7")

def header(ws, cols, widths):
    ws.append(cols)
    for i, w in enumerate(widths, 1):
        c = ws.cell(row=1, column=i)
        c.font, c.fill = bold, head_fill
        c.alignment = Alignment(wrap_text=True, vertical="top")
        ws.column_dimensions[c.column_letter].width = w
    ws.freeze_panes = "A2"

# --- Sheet 1: how to use this file.
ws = wb.active
ws.title = "Read me"
notes = [
    "Item grouping review",
    "",
    "Each row on 'Item review' is one item that the editor's Add item list can create.",
    "Columns D-G hold my proposed branch. Yellow rows are the ones I was unsure about (column I says why).",
    "",
    "To correct a row, type the branch you want into the blue columns J-M (Parent Group, Type, SubType1, SubType2).",
    "Leave J-M empty to accept my proposal. You can also correct rows that aren't yellow.",
    "Column H lists extra branches, used only for forage (one per season or location) and fish (one per location).",
    "If an item should appear in only one place, delete column H's text for that row.",
    "",
    "'Proposed tree' lists every branch with its item count. Green rows are branches that were NOT in your",
    "spreadsheet (new groups you asked for, or ones I needed). Rename or merge them by correcting the item rows.",
    "",
    "Branches from your sheet I left empty:",
    "  * Wallpaper and Flooring: the Add item list can't create wallpaper or flooring yet, so those branches stay empty.",
    "  * 'Toggle Decorative Plants subsection' / 'Toggle Paintings subsection': these look like wiki page buttons, so I dropped them.",
    "  * Farmhouse Furniture: I couldn't tell which items belong here from the game data. Correct rows into it if you want it.",
    "  * Weapons > Unobtainable: no weapon is flagged as unobtainable in the game data. Correct rows into it if you want it.",
    "  * Many chairs, benches, beds, dressers and fish tanks can't be added by the editor yet, so some furniture branches are small.",
    "",
    "Specific things to check (all are yellow rows):",
    "  * Fish with no matching branch (Mines, Desert, Swamp, Secret Woods pond, Mutant Bug Lair, jellies, algae, seaweed): sit in 'Fishing > Fish'.",
    "  * Fish > Night: I used fish that only start biting at 6pm or later.",
    "  * Foraging: seasonal forage is listed under every season it grows in (column H).",
    "  * Wool: I added 'Barn Animals > Sheep' (rabbits also make wool). Void Egg is under Chickens.",
    "  * Farming > Trees: I used saplings and tree seeds. Fruit from trees is under Crops.",
    "  * Recipes > Cooking: cooking ingredients (Sugar, Flour, Oil, Vinegar, Rice, Qi Seasoning). Cooked dishes are 'Cooked Items'.",
    "  * Secret Notes: Secret Note is under Farming, Journal Scrap is under Mining.",
    "  * Clinic: Energy Tonic and Muscle Remedy (sold at Harvey's clinic).",
    "  * Master Qi: items from Qi's Walnut Room shop, plus Golden Walnut and Qi Gem.",
    "  * Craftables with no recipe: statues go to 'Recipes > Crafting > Statues' as you asked. Seasonal decor goes to",
    "    'Decorations > Seasonal Decor'. Other decor craftables are in 'Decorations > Decor Craftables > ...', animal",
    "    building machines are in 'Farming > Animal Equipment', and the rest are in 'Recipes > Crafting > Misc'.",
    "  * Quest items and one-off specials sit in 'Other' / 'Other > Quest Items'. Tell me if you want them elsewhere.",
]
for line in notes: ws.append([line])
ws["A1"].font = Font(bold=True, size=14)
ws.column_dimensions["A"].width = 130

# --- Sheet 2: per-item review.
ws = wb.create_sheet("Item review")
header(ws, ["Qualified ID", "Item", "Item kind", "Parent Group", "Type", "SubType1", "SubType2",
            "Also listed under", "Check?", "Why / note",
            "Correct: Parent Group", "Correct: Type", "Correct: SubType1", "Correct: SubType2"],
       [16, 34, 13, 16, 24, 22, 26, 44, 8, 40, 20, 20, 20, 20])
def sort_key(p):
    a = p["paths"][0]
    return (a + ["", "", "", ""])[:4] + [p["name"].lower()]
for p in sorted(props, key=sort_key):
    first = (p["paths"][0] + [None] * 4)[:4]
    extra = "; ".join(" > ".join(x) for x in p["paths"][1:])
    ws.append([p["qid"], p["name"], p["kind"], *first, extra or None, "Yes" if p["check"] else None,
               p["reason"] or None, None, None, None, None])
    r = ws.max_row
    for col in range(11, 15): ws.cell(row=r, column=col).fill = corr_fill
    if p["check"]:
        for col in range(1, 11): ws.cell(row=r, column=col).fill = flag_fill
ws.auto_filter.ref = f"A1:N{ws.max_row}"

# --- Sheet 3: proposed tree with counts (every ancestor too).
ws = wb.create_sheet("Proposed tree")
header(ws, ["Parent Group", "Type", "SubType1", "SubType2", "Items", "In your sheet?"], [18, 26, 22, 30, 8, 14])
counts = Counter()
for p in props:
    for path in p["paths"]:
        for depth in range(1, len(path) + 1): counts[tuple(path[:depth])] += 1
for path in sorted(counts):
    ws.append([*(list(path) + [None] * 4)[:4], counts[path], "Yes" if path in orig_paths else "New"])
    if path not in orig_paths:
        for col in range(1, 7): ws.cell(row=ws.max_row, column=col).fill = new_fill

# --- Sheet 4: the user's original hierarchy, unchanged, for reference.
ws = wb.create_sheet("Your hierarchy")
for r in src_sheet.iter_rows(values_only=True): ws.append(list(r))
for i, w in enumerate([18, 26, 22, 34, 60], 1):
    ws.column_dimensions[ws.cell(row=1, column=i).column_letter].width = w
    ws.cell(row=1, column=i).font, ws.cell(row=1, column=i).fill = bold, head_fill

wb.save(out_xlsx)
print("wrote", out_xlsx, len(props), "items,", sum(p["check"] for p in props), "flagged,",
      sum(1 for k in counts if k not in orig_paths), "new branches")
