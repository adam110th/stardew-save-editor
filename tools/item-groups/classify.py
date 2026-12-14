"""Propose an item-group path for every addable catalog item.

Output: JSON list of {key, name, qid, kind, paths:[[...]], check:bool, reason}.
Run from the repo root.
"""
import json, re, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."
items = json.load(open(f"{ROOT}/generated/iteminfo.json", encoding="utf8"))
D = lambda n: json.load(open(f"{ROOT}/content/Data/{n}.json", encoding="utf8"))
shops, furn, fishdata, recipes = D("Shops"), D("Furniture"), D("Fish"), D("CraftingRecipes")

PREFIX = dict(Object="O", BigCraftable="BC", Boots="B", Furniture="F", Hat="H", Mannequin="M",
              Pants="P", Shirt="S", Tool="T", Trinket="TR", Weapon="W")

# --- Mirror item-catalog.ts supportsConstruction so only addable items are reviewed.
SPECIAL_O = {"93", "710", "880"}
SPECIAL_BC = set("37 38 39 TextSign 62 72 74 143 144 145 146 147 148 149 150 151 152 153 278 130 216 232 248 256 275 BigChest BigStoneChest 163 208 209 221".split())
def addable(v):
    t = v["_type"]
    if t == "Object": return v["_key"] not in SPECIAL_O
    if t == "BigCraftable": return v["_key"] not in SPECIAL_BC
    if t == "Tool": return v.get("class") not in ("GenericTool", "Lantern")
    if t == "Weapon": return v["_key"] not in ("32", "33")
    if t == "Furniture":
        return v.get("type") not in ("dresser", "fishtank", "bed", "bed double", "bed child", "randomized_plant") \
            and v.get("tilesheetSize") is not None and v.get("boundingBoxSize") is not None
    return True

# --- Shop membership (qualified IDs listed anywhere), used for Non-Catalogue vs Unobtainable.
shop_ids = {}
for sname, s in shops.items():
    for it in s.get("Items") or []:
        for f in ("ItemId", "RandomItemId"):
            val = it.get(f)
            for q in (val if isinstance(val, list) else [val]):
                if isinstance(q, str) and q.startswith("("):
                    shop_ids.setdefault(q, set()).add(sname)
blob_other = json.dumps([D("MuseumRewards"), D("TriggerActions"), D("mail"), D("SpecialOrders"), D("Quests")])

# --- Crafting recipe outputs: qualified id -> recipe name.
crafted = {}
for rname, val in recipes.items():
    p = val.split("/")
    out = p[2].split(" ")[0]
    crafted[("(BC)" if p[3] == "true" else "(O)") + out] = rname

CRAFT_CAT = {}
def cat(name, *names):
    for n in names: CRAFT_CAT[n] = name
cat("Bombs", "Cherry Bomb", "Bomb", "Mega Bomb", "Explosive Ammo")
cat("Fences", "Wood Fence", "Stone Fence", "Iron Fence", "Hardwood Fence", "Gate")
cat("Sprinklers", "Sprinkler", "Quality Sprinkler", "Iridium Sprinkler")
cat("Artisan Equipment", "Bee House", "Keg", "Cask", "Cheese Press", "Mayonnaise Machine", "Loom", "Oil Maker",
    "Preserves Jar", "Dehydrator", "Fish Smoker", "Mushroom Log", "Tapper", "Heavy Tapper", "Crystalarium", "Seed Maker")
cat("Refining Equipment", "Furnace", "Heavy Furnace", "Charcoal Kiln", "Recycling Machine", "Lightning Rod",
    "Slime Egg-Press", "Bone Mill", "Geode Crusher", "Solar Panel")
cat("Fishing", "Worm Bin", "Deluxe Worm Bin", "Bait Maker", "Crab Pot")
cat("Edible Items", "Field Snack", "Bug Steak", "Life Elixir", "Oil Of Garlic")
cat("Consumables", "Warp Totem: Farm", "Warp Totem: Mountains", "Warp Totem: Beach", "Warp Totem: Desert",
    "Warp Totem: Island", "Rain Totem", "Treasure Totem", "Monster Musk", "Fairy Dust")
cat("Lighting", "Torch", "Jack-O-Lantern", "Wooden Brazier", "Stone Brazier", "Gold Brazier", "Campfire",
    "Stump Brazier", "Carved Brazier", "Skull Brazier", "Barrel Brazier", "Marble Brazier", "Wood Lamp-post", "Iron Lamp-post")
cat("Decor", "Wood Floor", "Straw Floor", "Weathered Floor", "Rustic Plank Floor", "Crystal Floor", "Stone Floor",
    "Stone Walkway Floor", "Brick Floor", "Wood Path", "Gravel Path", "Cobblestone Path", "Stepping Stone Path", "Crystal Path")
cat("Furniture", "Tub o' Flowers", "Wicked Statue", "Flute Block", "Drum Block")
cat("Statues", "Statue Of Blessings", "Statue Of The Dwarf King")
cat("Storage Equipment", "Chest", "Big Chest", "Stone Chest", "Big Stone Chest", "Hopper")
cat("Signs", "Wood Sign", "Stone Sign", "Dark Sign", "Text Sign")
cat("Misc", "Scarecrow", "Deluxe Scarecrow", "Garden Pot", "Staircase", "Mini-Jukebox", "Slime Incubator",
    "Mini-Obelisk", "Farm Computer", "Ostrich Incubator", "Grass Starter", "Blue Grass Starter", "Cookout Kit",
    "Tent Kit", "Anvil", "Mini-Forge")
CRAFT_CHECK = {"Seed Maker", "Crystalarium", "Solar Panel", "Explosive Ammo", "Bait Maker", "Worm Bin",
               "Deluxe Worm Bin", "Slime Egg-Press", "Fairy Dust", "Anvil", "Mini-Forge", "Tub o' Flowers",
               "Wicked Statue", "Flute Block", "Drum Block", "Jack-O-Lantern", "Hopper"}

# --- Non-recipe big craftables.
BC_STATUES = {"Chicken Statue", "Obelisk", "Statue Of Endless Fortune", "Statue Of Perfection", "Statue Of True Perfection",
              "Solid Gold Lewis", "Stone Frog", "Stone Parrot", "Stone Owl", "Stone Junimo", "Wicked Statue",
              "Stardew Hero Trophy", "Sloth Skeleton L", "Sloth Skeleton M", "Sloth Skeleton R", "Skeleton Model",
              "Suit Of Armor", "Sign Of The Vessel", "Standing Geode", "Obsidian Vase", "Singing Stone",
              "Grave Stone", "Stone Cairn"}
BC_SEASONAL = {"Seasonal Decor", "Seasonal Plant", "Big Green Cane", "Green Canes", "Mixed Cane", "Red Canes",
               "Big Red Cane", "Ornamental Hay Bale", "Dried Sunflowers"}
BC_DECOR = {  # subtype for non-seasonal decorative craftables (proposal, flagged)
    "House Plant": "Plants", "Lawn Flamingo": "Garden", "Barrel": "Barrels & Crates", "Crate": "Barrels & Crates",
    "Plush Bunny": "Furniture", "Decorative Pitcher": "Furniture", "Bookcase": "Furniture", "Fancy Table": "Furniture",
    "Ancient Table": "Furniture", "Ancient Stool": "Furniture", "Table Piece L": "Furniture", "Table Piece R": "Furniture",
    "Wood Chair": "Furniture", "Grandfather Clock": "Furniture", "Teddy Timer": "Furniture", "Dead Tree": "Garden",
    "Boulder": "Garden", "Door": "Doors", "Locked Door": "Doors", "Log Section": "Garden", "Basic Log": "Garden",
    "Ritual Mask": "Furniture", "Bongo": "Furniture", "Decorative Spears": "Furniture", "Rarecrow": "Rarecrows",
    "Prairie King Arcade System": "Arcade Machines", "Junimo Kart Arcade System": "Arcade Machines",
    "Cursed P.K. Arcade System": "Arcade Machines", "??HMTGF??": "Arcade Machines", "??Pinky Lemon??": "Arcade Machines",
    "??Foroguemon??": "Arcade Machines", "Strange Capsule": "Furniture", "Empty Capsule": "Furniture",
    "Camera": "Furniture", "Telephone": "Furniture",
}
BC_ANIMAL = {"Incubator", "Heater", "Feed Hopper", "Auto-Grabber", "Auto-Petter"}

# --- Name lists for object families the data does not label directly.
ANIMAL = {
    "Milk": "Cows", "Large Milk": "Cows", "Goat Milk": "Goats", "L. Goat Milk": "Goats", "Ostrich Egg": "Ostriches",
    "Truffle": "Pigs", "Egg": "Chickens", "Large Egg": "Chickens", "Golden Egg": "Chickens", "Void Egg": "Chickens",
    "Duck Egg": "Ducks", "Duck Feather": "Ducks", "Rabbit's Foot": "Rabbits", "Wool": "Sheep",
    "Dinosaur Egg": "Dinosaurs",
}
ANIMAL_GROUP = {"Cows": "Barn Animals", "Goats": "Barn Animals", "Ostriches": "Barn Animals", "Pigs": "Barn Animals",
                "Sheep": "Barn Animals", "Chickens": "Coop Animals", "Ducks": "Coop Animals", "Rabbits": "Coop Animals",
                "Dinosaurs": "Coop Animals"}
FORAGED_MINERALS = {"Quartz", "Earth Crystal", "Frozen Tear", "Fire Quartz"}
ARTIFACT_TOOLS = {"Arrowhead", "Ancient Sword", "Rusty Spoon", "Rusty Spur", "Rusty Cog", "Prehistoric Tool",
                  "Prehistoric Handaxe", "Ancient Drum", "Bone Flute"}
RESOURCES = {"Wood", "Stone", "Hardwood", "Fiber", "Clay", "Sap", "Coal", "Lumber", "Refined Quartz", "Battery Pack",
             "Cinder Shard", "Bone Fragment", "Moss", "Hay", "Copper Bar", "Iron Bar", "Gold Bar", "Iridium Bar",
             "Radioactive Bar", "Dragon Tooth", "Mixed Seeds", "Mixed Flower Seeds"}
COOKING_INGREDIENTS = {"Sugar", "Wheat Flour", "Oil", "Vinegar", "Rice"}
SPECIAL_CROPS = {"Sweet Gem Berry", "Qi Fruit", "Tea Leaves", "Ancient Fruit", "Coffee Bean", "Cactus Fruit",
                 "Fiddlehead Fern", "Taro Root", "Pineapple", "Unmilled Rice"}
ISLAND_FORAGE = {"Ginger", "Magma Cap", "Golden Coconut", "Fiddlehead Fern"}
hospital = {q for q, s in shop_ids.items() if "Hospital" in s}
qi_shop = {q for q, s in shop_ids.items() if "QiGemShop" in s}

def fish_is_night(key):
    raw = fishdata.get(key)
    if not raw: return False
    p = raw.split("/")
    if p[1] == "trap": return False
    times = list(map(int, p[5].split())) if len(p) > 5 else []
    starts = times[0::2]
    return bool(starts) and min(starts) >= 1800

out = []
for name, v in dict(items).items():  # Map semantics: the last entry per name is the catalog's
    if not addable(v): continue
    t, key = v["_type"], v["_key"]
    qid = f"({PREFIX[t]}){key}"
    cat_, typ, tags = v.get("category"), v.get("type"), set(v.get("tags") or [])
    paths, check, reason = [], False, ""

    def P(*parts, why="", flag=False):
        global check, reason
        paths.append([p for p in parts if p])
        if flag: check = True
        if why: reason = (reason + "; " if reason else "") + why

    if t == "Furniture":
        raw = furn.get(key, "").split("/")
        ftags = raw[11].split() if len(raw) > 11 else []
        offlimits = len(raw) > 10 and raw[10].strip().lower() == "true"
        coll = next((c for c in ftags if c.startswith("collection_")), None)
        catalogue = {"collection_joja": "Joja Furniture Catalogue", "collection_junimo": "Junimo Catalogue",
                     "collection_retro": "Retro Catalogue", "collection_trash": "Trash Catalogue",
                     "collection_wizard": "Wizard Catalogue"}.get(coll)
        cflag = False
        if not catalogue:
            if not offlimits or qid in ("(F)1402", "(F)1680", "(F)1466", "(F)1468"):
                catalogue = "General Catalogue"
            elif qid in shop_ids or f'"{qid}"' in blob_other or f"{qid}" in blob_other:
                catalogue = "Non-Catalogue"
            else:
                catalogue, cflag = "Unobtainable", True
        ft, n = v.get("type"), name
        sub = {"armchair": "Armchairs", "bench": "Benches", "bookcase": "Bookcases", "chair": "Chairs",
               "couch": "Couches", "dresser": "Dressers", "fireplace": "Fireplaces", "fishtank": "Fish Tanks",
               "lamp": "Lamps & Wall Sconces", "sconce": "Lamps & Wall Sconces", "long table": "Long Tables",
               "rug": "Rugs", "table": "Tables", "torch": "Torches", "window": "Windows", "bed": "Beds",
               "bed double": "Beds", "bed child": "Beds", "other": "Special Items"}.get(ft)
        sflag = False
        if ft == "painting":
            if "Banner" in n: sub = "Banners"
            elif "Poster" in n: sub = "Movie Posters"
            elif re.search(r"Wall|Clock|Wreath|Sign|Flag|Trophy|Mask|Shield|Calendar|Mirror|Shelf|Hanging|Board|Antler|Map", n):
                sub, sflag = "Wall Hangings", True
            else: sub = "Paintings"
        elif ft == "decor":
            if "Cushion" in n: sub = "Cushions"
            elif "Divider" in n: sub = "Floor Dividers"
            elif re.search(r"\bDoor\b", n): sub = "Decorative Doors"
            elif re.search(r"\bTV\b|Television", n): sub = "TVs"
            elif re.search(r"Plant|Fern|Palm|Cactus|Cacti|Bonsai|Tree|Flower|Topiary|Bamboo|Ivy|Lily|Orchid|Succulent|Bush|Hydrangea|Pot\b|Planter|Tulip|Daffodil|Rose|Bouquet|Vine|Moss|Mushroom", n):
                sub, sflag = "Decorative Plants", True
            else:
                bb = v.get("boundingBoxSize") or {}
                sub = "Small Decorations" if bb.get("width", 1) <= 1 and bb.get("height", 1) <= 1 else "Large Decorations"
                sflag = True
        if sub is None: sub, sflag = "Special Items", True
        P("Decorations", catalogue, "Furniture", sub, why=f"furniture type '{ft}'", flag=cflag or sflag)
    elif t == "Mannequin": P("Wearables", "Mannequins")
    elif t == "Hat": P("Wearables", "Hats")
    elif t == "Shirt": P("Wearables", "Shirts")
    elif t == "Pants": P("Wearables", "Pants")
    elif t == "Boots": P("Wearables", "Footwear")
    elif t == "Trinket": P("Wearables", "Trinkets")
    elif t == "Weapon":
        wt = str(v.get("type"))
        P("Weapons", {"0": "Sword", "3": "Sword", "1": "Dagger", "2": "Club", "4": "Slingshot"}.get(wt, "Unobtainable"),
          why=f"weapon type {wt}")
    elif t == "Tool":
        if v.get("class") == "FishingRod": P("Fishing", "Rods")
        else: P("Tools", why=f"tool class {v.get('class')}")
    elif t == "Object":
        if typ == "Ring": P("Wearables", "Rings")
        elif qid in hospital: P("Clinic", why="sold at the clinic", flag=True)
        elif name in ANIMAL:
            a = ANIMAL[name]
            P("Farming", ANIMAL_GROUP[a], a, why="animal product", flag=a == "Sheep" or name == "Void Egg")
        elif "slime_item" in tags or "slime_egg_item" in tags or "Slime Egg" in name or name in ("Slime", "Petrified Slime"):
            P("Farming", "Slime Hutch")
        elif typ == "Arch":
            if "doll_item" in tags: P("Artifacts", "Dolls")
            elif tags & {"prehistoric_item", "bone_item", "fossil_item", "dinosaur_item"}: P("Artifacts", "Prehistoric")
            elif "scroll_item" in tags: P("Artifacts", "Scrolls")
            elif name in ARTIFACT_TOOLS: P("Artifacts", "Tools and Weapons", flag=True)
            else: P("Artifacts", "Other")
        elif name in ("Fossilized Skull", "Fossilized Spine", "Fossilized Tail", "Fossilized Leg", "Fossilized Ribs",
                      "Snake Skull", "Snake Vertebrae", "Mummified Bat", "Mummified Frog"):
            P("Artifacts", "Prehistoric", why="fossil (no artifact type in data)", flag=True)
        elif cat_ == -102: P("Books", "Power")
        elif cat_ == -103: P("Books", "Skills")
        elif name == "Secret Note": P("Farming", "Secret Notes", flag=True)
        elif name == "Journal Scrap": P("Mining", "Secret Notes", flag=True)
        elif "ore_item" in tags: P("Mining", "Ore")
        elif "Geode" in name or name in ("Artifact Trove", "Mystery Box", "Golden Mystery Box"):
            P("Mining", "Minerals", "Geodes", flag=name in ("Mystery Box", "Golden Mystery Box", "Artifact Trove"))
        elif cat_ == -2: P("Mining", "Minerals", "Foraged Minerals" if name in FORAGED_MINERALS else "Gems")
        elif cat_ == -12: P("Mining", "Minerals", "Geode Minerals")
        elif name in RESOURCES or cat_ in (-15, -16):
            P("Resources", flag=name in ("Dragon Tooth", "Mixed Seeds", "Mixed Flower Seeds", "Hay", "Moss", "Lumber"))
        elif cat_ == -28: P("Monster Loot")
        elif cat_ == -999 or typ == "Litter": P("Trash", "Litter")
        elif cat_ == -20: P("Trash")
        elif cat_ == -21: P("Fishing", "Bait")
        elif cat_ == -22: P("Fishing", "Tackle")
        elif cat_ == -19: P("Farming", "Fertilizer")
        elif cat_ == -26 or cat_ == -27: P("Farming", "Artisan Goods")
        elif cat_ == -7: P("Recipes", "Cooked Items")
        elif name in COOKING_INGREDIENTS or name == "Qi Seasoning":
            P("Recipes", "Cooking", why="cooking ingredient", flag=True)
        elif cat_ == -4 or (typ == "Fish" and cat_ in (0, -20) and "Jelly" in name):
            spots = []
            if "fish_legendary_family" in tags: spots.append("Legendary II")
            elif "fish_legendary" in tags: spots.append("Legendary")
            if "fish_crab_pot" in tags: spots.append("Crab Pots")
            for tg, label in (("fish_lake", "Lake"), ("fish_river", "River"), ("fish_ocean", "Ocean"),
                              ("fish_night_market", "Night Market")):
                if tg in tags: spots.append(label)
            if fish_is_night(key): spots.append("Night")
            if not spots:
                P("Fishing", "Fish", why="location tags: " + ",".join(sorted(x for x in tags if x.startswith("fish_"))),
                  flag=True)
            for s in spots: P("Fishing", "Fish", s, flag=s == "Night")
        elif cat_ == -23: P("Foraging", "The Beach", why="beach shellfish/coral")
        elif typ == "Fish" and name in ("Seaweed", "Green Algae", "White Algae"):
            P("Fishing", "Fish", why="caught while fishing", flag=True)
        elif cat_ == -81 or "forage_item" in tags:
            locs = []
            for tg, label in (("forage_item_beach", "The Beach"), ("forage_item_desert", "The Desert"),
                              ("forage_item_mines", "The Mines"), ("forage_item_cave", "The Mines")):
                if tg in tags and label not in locs: locs.append(label)
            if name in ISLAND_FORAGE: locs.append("Ginger Island")
            seasons = [s.title() for s in ("spring", "summer", "fall", "winter") if f"season_{s}" in tags]
            for s in seasons: P("Foraging", s)
            for l in locs: P("Foraging", l)
            if not paths: P("Foraging", "Basic", why="no season or location tag", flag=True)
        elif name == "Sweet Gem Berry": P("Farming", "Crops", "Special Crops", flag=True)
        elif name == "Lost Book": P("Books", why="museum lost book", flag=True)
        elif name in ("Coffee", "Stardrop Tea"): P("Recipes", "Cooked Items", why="drink", flag=True)
        elif name in ("Hedge", "Decorative Pot"): P("Recipes", "Crafting", "Decor", flag=True)
        elif name == "Spirit Torch": P("Recipes", "Crafting", "Lighting", flag=True)
        elif cat_ in (-75, -79, -80):
            if name in SPECIAL_CROPS: P("Farming", "Crops", "Special Crops", flag=True)
            else: P("Farming", "Crops", flag="fruit_tree_item" in tags, why="fruit-tree fruit" if "fruit_tree_item" in tags else "")
        elif cat_ == -74:
            if "tree_seed_item" in tags or "Sapling" in name or name == "Mystic Tree Seed":
                P("Farming", "Trees", why="sapling / tree seed", flag=True)
            else: P("Farming", "Seeds")
        elif cat_ in (-5, -6, -18, -14): P("Farming", why=f"animal product category {cat_}", flag=True)
        elif qid in qi_shop or "Qi" in name or name == "Golden Walnut":
            P("Master Qi", why="Qi item", flag=True)
        elif typ == "Quest": P("Other", "Quest Items", flag=True)
        elif qid in crafted:
            r = crafted[qid]
            c = CRAFT_CAT.get(r, "Misc")
            P("Recipes", "Crafting", c, why=f"crafted ({r})", flag=r in CRAFT_CHECK or r not in CRAFT_CAT)
        else: P("Other", why=f"type {typ} category {cat_}", flag=True)
    elif t == "BigCraftable":
        if qid in crafted:
            r = crafted[qid]
            c = CRAFT_CAT.get(r, "Misc")
            P("Recipes", "Crafting", c, why=f"crafted ({r})", flag=r in CRAFT_CHECK or r not in CRAFT_CAT)
        elif name in BC_STATUES: P("Recipes", "Crafting", "Statues", why="non-recipe statue", flag=True)
        elif name in BC_SEASONAL: P("Decorations", "Seasonal Decor", why="seasonal decoration", flag=True)
        elif name in BC_DECOR: P("Decorations", "Decor Craftables", BC_DECOR[name], why="decorative craftable", flag=True)
        elif name in BC_ANIMAL: P("Farming", "Animal Equipment", why="animal building equipment", flag=True)
        else: P("Recipes", "Crafting", "Misc", why="non-recipe machine/craftable", flag=True)

    out.append(dict(key=name, name=name, qid=qid, kind=t, paths=paths, check=check, reason=reason))

json.dump(out, open(sys.argv[2] if len(sys.argv) > 2 else "proposals.json", "w", encoding="utf8"), indent=1)
print(len(out), "addable items;", sum(o["check"] for o in out), "flagged")
from collections import Counter
c = Counter(" > ".join(p) for o in out for p in o["paths"])
for k, n in sorted(c.items()): print(f"{n:5}  {k}")
