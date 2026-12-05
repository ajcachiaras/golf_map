# Golf Map

An interactive map of every round I've logged in 18Birdies: where I played, how I scored, and the shots I measured.

**Live:** https://ajcachiaras.github.io/golf_map/

- Each dot is a course. Its size is how many rounds I've played there, and its color is how I score there against my handicap at the time of each round, compared with how far over my handicap I usually play. The handicap is rebuilt from 18Birdies' per-round differentials (best 8 of the previous 20).
- Click a course for its rounds, and click a round for the scorecard, fairways, greens, putts, and any measured shots (drawn on satellite imagery).
- Filter by year, 9 or 18 holes, and whether to include unfinished rounds.

It's a static page (Leaflet, OpenStreetMap and Esri tiles), so there's nothing to build or install.

## Updating the data

1. Request a fresh archive at https://18birdies.com/download-account-data/ (you get `18Birdies_archive.json`).
2. Regenerate the data file:

   ```bash
   python tools/build_data.py path/to/18Birdies_archive.json tools/geo.json data.js
   ```

3. Commit and push `data.js`.

`build_data.py` keeps round data only (dates, courses, scores, stats, measured shots). It drops the account, friends, feed and chat sections of the archive. Courses get their location from a measured shot when there is one, otherwise from `tools/geo.json`. A new course with neither will stop the script, so add its coordinates to `geo.json` (from OpenStreetMap) first.
