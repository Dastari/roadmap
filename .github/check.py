"""Validate the reviewed public feed and its links before deployment."""
import json, re
from pathlib import Path

def check(ok):
    if not ok:
        raise ValueError("Invalid roadmap data")

root = "https://github.com/Nado306/paydirt/"
data = json.loads(Path("data.json").read_bytes())
check(set(data) == {"items","releases","synced","updated","error"} and data["error"] is None)
rows = {r["id"]:r for r in data["items"]}
versions = {r["id"] for r in data["releases"]}
check(len(rows) == len(data["items"]) > 0 and len(versions) == len(data["releases"]) > 0)
for r in data["releases"]:
    key = r["id"]
    check(set(r) == {"id","name","date","status","summary","url"})
    check(key == "next" or re.fullmatch(r"v\d+\.\d+\.\d+",key))
    check(r["url"] == root + ("issues/283" if key=="next" else "releases/tag/"+key))
    check(r["status"] != "Live" or (key != "next" and r["date"]))
for n, r in rows.items():
    check(type(n) is int and n>0 and r["kind"] in {"issue","pr"})
    check(set(r)==set("id kind title summary area type model eta status releases updated url image progress related".split()))
    check(r["url"] == root + ("pull/" if r["kind"]=="pr" else "issues/")+str(n))
    check(set(r["releases"]) <= versions and r["image"] is None)
    check(all(n in rows[m]["related"] and n!=m for m in r["related"]))
    for field in ("title","summary","area","type","model","eta"):
        check(not re.search(r"[<>@/\\]|https?:",r[field] or ""))
print(len(rows), "reviewed entries across",len(versions),"release records")
