# ALFRED Portal

Ice, weather and sea level at 13 places on the western Arctic coast, from Utqiaġvik to Ulukhaktok.

**https://hlantuit.github.io/alfred-portal/**

One front page and one page for each place: a forecast in words, the newest satellite images on a map that can be moved, 48 hours and ten days of weather with the range of the models, sea level, rivers, webcams, and how the season compares with every year since 1991.

## How it works

The pages are plain HTML, CSS and JavaScript without a build tool. A visitor's browser asks the public services itself each time a page opens, so what it shows is always the newest: forecasts, warnings, stations, tide gauges, river gauges and satellite images. The repository stores **no pictures**. It holds only a few small data files for the things a browser cannot ask for, and a job on GitHub renews them every hour.

| Where | What |
|---|---|
| `data/places.json` | All settings: places, stations, gauges, webcams, marine zones. Change a place here. |
| `scripts/build_pages.py` | Writes all pages, including the tables of sources. Run it after every change of a setting, a text or anything in `docs/assets`. |
| `docs/assets/` | Look (`portal.css`), shared parts (`core.js`), front page (`front.js`), place pages (`place.js`), typeface. |
| `scripts/update.py` | The hourly job: webcam addresses, sea level of two models, river statistics, season, a spare copy of the forecast. |
| `scripts/check.py` | The weekly check of every link and every data source. |
| `scripts/build_coast.py`, `build_front_coast.py`, `build_font.py` | Run once: coastlines and typeface. |

```
py scripts/build_pages.py                       write all pages
py -m http.server 8795 -d docs                  look at them on http://localhost:8795/
py scripts/check.py http://localhost:8795/      check them
```

### The time on NASA's daily images

NASA puts all passes of one UTC day and satellite together into one image and does not say which pass is seen where. Laying the seams of the images over the computed orbits (December 2026) showed the rule, and `passes.daily` in `docs/assets/core.js` uses it to write the time on the image:

- Night camera (`VIIRS_*_DayNightBand`): at each point the southbound pass that came closest overhead that day. It is not always the newest pass.
- Colour (`VIIRS_*_CorrectedReflectance_TrueColor`): at each point the last northbound pass with the sun at least 8 degrees high. Where there was none, the image is solid black, not transparent.

The time itself is calculated for each place (`flight` in `docs/assets/core.js`): NASA's catalogue says where the satellite was at which moment, and the orbit gives the rest. It needs the local time at which each satellite crosses the equator going north, in December 2026 13:25 for NOAA-21 and 13:33 for NOAA-20 (`node` in the list `SAT`). These times drift slowly. The weekly check compares them with the published orbits and says when they need a correction.

The single passes in colour on the pages of the places need no rule, only the same calculation.

### The page as an app

Every page can be put on the home screen of a phone or installed on a computer (`install()` in `docs/assets/core.js`). Chrome and Edge ask with one tap; for all others the button shows the steps by hand. Each page has its own `manifest.json`, so the icon opens the place it was added from.

## Jobs on GitHub

| Job | When | What |
|---|---|---|
| `update.yml` | every hour | Runs `scripts/update.py` and saves what changed. It starts itself again each hour, because GitHub's own schedule is not reliable. |
| `check.yml` | Mondays | Runs `scripts/check.py`. If something is broken and still broken 50 minutes later, it opens an issue with the list. When everything works again, it closes the issue. If all is fine, nothing happens. |

To run either at once: Actions, choose the job, Run workflow.

## Sources

Every page ends with a table of its sources and links. It is written by `build_pages.py` from what the page really shows.

## The earlier portal

The portal of July to December 2026, with its programs, data files and generated pictures, was removed at the end of December 2026. The history still has all of it: `352231643` is the last commit with the programs, `d9c528d16` the last one with the pictures. To see one file from there: `git show 352231643:<path>`.
