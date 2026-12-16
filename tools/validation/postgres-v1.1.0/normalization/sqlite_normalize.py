import json, sqlite3, unicodedata, re, pathlib

def label_py(x: str) -> str:
    # Candidate C steps in Python (shared-algorithm reference for SQLite UDF):
    s = x.strip().lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"\s+", " ", s)
    return s

def email_strip_py(x: str) -> str:
    s = x.strip().lower()
    if "@" in s:
        local, domain = s.split("@", 1)
        local = local.split("+", 1)[0].replace(".", "")
        return f"{local}@{domain}"
    return s

con = sqlite3.connect(":memory:")
con.create_function("label_py", 1, label_py)
con.create_function("email_strip_py", 1, email_strip_py)
cur = con.cursor()
battery = json.loads(pathlib.Path(__file__).with_name("battery.json").read_text(encoding="utf-8"))
out = {"labels": [], "emails": [], "sqlite_version": sqlite3.sqlite_version}
for item in battery["labels"]:
    a, c = cur.execute("SELECT lower(trim(?)), label_py(?)", (item["input"], item["input"])).fetchone()
    out["labels"].append({"id": item["id"], "a": a, "c": c})
for item in battery["emails"]:
    lo, st = cur.execute("SELECT lower(trim(?)), email_strip_py(?)", (item["input"], item["input"])).fetchone()
    out["emails"].append({"id": item["id"], "lower": lo, "strip": st})
pathlib.Path(__file__).with_name("results_sqlite.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print("sqlite done", out["sqlite_version"])
