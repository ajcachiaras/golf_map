"""Build data.js from an 18Birdies archive. Keeps only round data: no account, friends, feed or chat.

Usage: python tools/build_data.py path/to/18Birdies_archive.json tools/geo.json data.js
"""
import json, sys, re
from datetime import datetime

archive, geo_path, out_path = sys.argv[1:4]
d = json.load(open(archive, encoding="utf-8"))["myData"]
geo = json.load(open(geo_path, encoding="utf-8"))
names = {c["clubId"]: c["name"].strip() for c in d["clubData"]["playedClubs"]}

rounds = sorted(d["activityData"]["rounds"], key=lambda r: r["timestamp"])
course_idx, courses, out = {}, [], []
for r in rounds:
    st = r["stats"]; hs = r.get("holeStrokes") or []
    hp = sum(1 for h in hs if h)
    if hp == 0:
        continue  # empty scorecards
    cid = r["clubId"]["id"]
    if cid not in course_idx:
        # Prefer a measured shot's GPS point (it is on the course); otherwise use geo.json.
        name = names[cid]
        g = geo.get(name)
        shot = next((e["startPoint"] for x in rounds if x["clubId"]["id"] == cid for e in x.get("shotEntries") or []), None)
        if shot is not None and not (g and g.get("prefer")):
            lat, lon, approx = shot["latitude"], shot["longitude"], False
        elif g:
            lat, lon, approx = g["lat"], g["lon"], g.get("approx", False)
        else:
            sys.exit(f"No location for {name!r}: add its lat/lon to geo.json")
        course_idx[cid] = len(courses)
        courses.append({"name": re.sub(r"^(CLOSED - |\[Closed\] )", "", name),
                        "closed": bool(re.match(r"^(CLOSED - |\[Closed\] )", name)),
                        "lat": round(lat, 5), "lon": round(lon, 5), "approx": approx})
    shots =[[f'{e["stickTypeAndNumber"]["type"]} {e["stickTypeAndNumber"]["number"]}', round(e["distanceInYards"]),
              round(e["startPoint"]["latitude"], 6), round(e["startPoint"]["longitude"], 6),
              round(e["endPoint"]["latitude"], 6), round(e["endPoint"]["longitude"], 6), e["holeNumber"]]
             for e in r.get("shotEntries") or []]
    out.append({
        "d": datetime.fromtimestamp(r["timestamp"] / 1000).strftime("%Y-%m-%d"),
        "c": course_idx[cid], "h": len(hs), "hp": hp,
        "s": r["strokes"], "tp": r["score"],
        "diff": float(r["roundHandicap"]) if r.get("roundHandicap") else None,
        "dist": [st["birdies"] + st["eagles"] + st["aces"] + st["doubleEagleOrBetter"], st["pars"], st["bogeys"], st["doubleBogeyOrWorse"]],
        "fw": [st["fairwayMiddles"], st["fairwayLefts"], st["fairwayRights"], st["fairwayHoleCount"]] if st["fairwayHoleCount"] else None,
        "gir": [st["gir"], st["girLefts"], st["girRights"], st["girShorts"], st["girLongs"], st["girHoleCount"]] if st["girHoleCount"] else None,
        "putts": st["putts"] if hp <= st["putts"] <= 3 * hp else None,
        "hs": hs, "shots": shots,
    })

with open(out_path, "w", encoding="utf-8") as f:
    f.write("// Generated from an 18Birdies account-data export. Round data only.\n")
    f.write("window.GOLF = ")
    json.dump({"generated": datetime.now().strftime("%Y-%m-%d"), "courses": courses, "rounds": out}, f, separators=(",", ":"))
    f.write(";\n")
print(len(courses), "courses,", len(out), "rounds,", sum(len(r["shots"]) for r in out), "shots ->", out_path)
print("approx:", [c["name"] for c in courses if c["approx"]])
