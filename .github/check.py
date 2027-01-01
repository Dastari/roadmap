"""Validate the reviewed public feed and its links before deployment."""
import hashlib, json, re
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
    check(key in {"next", "following"} or re.fullmatch(r"v\d+\.\d+\.\d+",key))
    coming = key in {"next", "following"}
    plan = r"(milestone|issues)/[1-9]\d*" if coming else re.escape("releases/tag/"+key)
    check(re.fullmatch(re.escape(root) + plan, r["url"]))
    check(not coming or re.fullmatch(r"(After )?\d+\.\d+\.\d+", r["name"]))
    check(r["status"] != "Live" or (key not in {"next", "following"} and r["date"]))
    for field in ("name", "summary"):
        check(not re.search(r"[<>@/\\]|https?:", r[field] or ""))
media = set()
base_keys = set("id kind title summary area type model eta status releases updated url image progress related".split())
for n, r in rows.items():
    check(type(n) is int and n>0 and r["kind"] in {"issue","pr"})
    check(base_keys <= set(r) <= base_keys | {"commitment"})
    check(r.get("commitment") in {None, "Commitment", "Candidate"})
    check(r["url"] == root + ("pull/" if r["kind"]=="pr" else "issues/")+str(n))
    check(set(r["releases"]) <= versions)
    if r["image"] is not None:
        check(r["kind"]=="pr" and set(r["image"])=={"thumb","full"})
        for src in r["image"].values():
            check(re.fullmatch(r"/roadmap/media/[a-f0-9]{64}\.jpg", src))
            path = Path(src.removeprefix("/roadmap/"))
            raw = path.read_bytes()
            check(not path.is_symlink() and raw.startswith(b"\xff\xd8") and raw.endswith(b"\xff\xd9"))
            check(hashlib.sha256(raw).hexdigest()==path.stem)
            media.add(path)
    check(all(n in rows[m]["related"] and n!=m for m in r["related"]))
    for field in ("title","summary","area","type","model","eta"):
        check(not re.search(r"[<>@/\\]|https?:",r[field] or ""))
print(len(rows), "reviewed entries across",len(versions),"release records")
if Path("media").exists():
    check(not Path("media").is_symlink() and set(Path("media").iterdir())==media)
