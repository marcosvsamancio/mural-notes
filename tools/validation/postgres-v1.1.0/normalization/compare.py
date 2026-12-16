import json, pathlib, unicodedata

base = pathlib.Path(__file__).parent
battery = json.loads((base / "battery.json").read_text(encoding="utf-8"))
pg = json.loads((base / "results_pg.json").read_text(encoding="utf-8"))
sq = json.loads((base / "results_sqlite.json").read_text(encoding="utf-8"))
js = json.loads((base / "results_js.json").read_text(encoding="utf-8"))

def esc(s):
    if s is None: return "NULL"
    return "".join(ch if 32 <= ord(ch) < 0x110000 and ch.isprintable() else f"\\u{{{ord(ch):04x}}}" for ch in s) if any(ord(c) > 126 for c in s) else s

def codepoints(s):
    if s is None: return "NULL"
    return " ".join(f"U+{ord(c):04X}" for c in s)

lines = []
lines.append(f"PG: {pg.get('pg_version')} collate={pg.get('db_collation')} ctype={pg.get('db_ctype')} unaccent={pg.get('unaccent_available')}")
lines.append(f"SQLite: {sq.get('sqlite_version')}  Node: {js.get('node_version')}")
lines.append("")
lines.append("## Labels — candidate A (lower+trim) vs candidate C (trim/collapse/unaccent-or-NFD-strip/lower)")
lines.append("| id | input (codepoints) | PG-A | PG-C | SQLite-A | SQLite-C(UDF) | JS-A | JS-C | C all equal? |")
inp = {x["id"]: x["input"] for x in battery["labels"]}
def idx(arr): return {x["id"]: x for x in arr}
assignments = [(pg["labels"], "a"), (pg["labels"], "c")]
sqm, pgm, jsm = idx(sq["labels"]), idx(pg["labels"]), idx(js["labels"])
for it in battery["labels"]:
    i = it["id"]
    cs = [pgm[i]["c"], sqm[i]["c"], jsm[i]["c"]]
    lines.append(f"| {i} | {esc(it['input'])} ({codepoints(it['input'])}) | {esc(pgm[i]['a'])} | {esc(pgm[i]['c'])} | {esc(sqm[i]['a'])} | {esc(sqm[i]['c'])} | {esc(jsm[i]['a'])} | {esc(jsm[i]['c'])} | {'YES' if cs[0]==cs[1]==cs[2] else 'NO — '+repr(cs)} |")
lines.append("")
lines.append("## Emails — lower+trim vs exploratory strip (+tag/dots)")
lines.append("| id | input | PG-lower | PG-strip | SQLite-lower | SQLite-strip | JS-lower | JS-strip |")
em = {x["id"]: x["input"] for x in battery["emails"]}
sqm, pgm, jsm = idx(sq["emails"]), idx(pg["emails"]), idx(js["emails"])
for it in battery["emails"]:
    i = it["id"]
    lines.append(f"| {i} | {esc(it['input'])} | {esc(pgm[i]['lower'])} | {esc(pgm[i]['strip'])} | {esc(sqm[i]['lower'])} | {esc(sqm[i]['strip'])} | {esc(jsm[i]['lower'])} | {esc(jsm[i]['strip'])} |")
out = "\n".join(lines) + "\n"
(base / "comparison.md").write_text(out, encoding="utf-8")
print(out)
