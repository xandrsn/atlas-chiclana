# ATLAS · Chiclana (web build)

A playable 3D map of Chiclana de la Frontera built from public data: drive a car, fly a helicopter or walk the real streets (about 205 km², real buildings, roads, trees, pools and the sea). This repo is the static web client. It runs with no server.

- Play: https://atlas-chiclana.vercel.app (deployed from this repo)
- Data (baked, tag `v2`): https://github.com/xandrsn/atlas-chiclana-data
- Generator (make your own map on your PC): https://github.com/xandrsn/atlas-generator

Made by [Charlie Andersen](https://charlieandersen.vercel.app).

## What is different from the local version

The local version runs with `npm start` (a small Node server). The web build runs the v2 engine (low-poly baked cells streamed by workers) and and drops the server:

| Feature | Web build |
|---|---|
| Map data | Loaded from `raw.githubusercontent.com/xandrsn/atlas-chiclana-data/v4/data/` |
| Orthophoto (PNOA) | Loaded straight from the IGN WMTS (it sends `Access-Control-Allow-Origin: *`) |
| Terrain | Baked into the v2 cells (IGN MDT05) |
| `/api/*` (street names, lobby) | Off: answered with 404 by the fetch shim in `public/index.html` |
| Multiplayer | Not in the v2 engine |
| Other maps (Madrid, Cádiz, Sevilla) | Not published; the map is forced to Chiclana (`maps.json` enables only it) |

Your own map: `npm run generate -- --lat 36.41 --lon -6.15 --radius 3 --name mymap` in https://github.com/xandrsn/atlas-generator.

## Phones

On a touch screen the game always plays in landscape: held upright (rotation lock, or an iPhone, where a page cannot lock the orientation) the page is drawn turned 90 degrees (`public/ui/landscape.js`; hold the phone with its top to the left). Where the browser allows it (Android) the first tap goes full screen and locks landscape; the ⛶ button by the pause one asks again, and on an iPhone explains "Add to Home Screen" (the manifest opens it full screen). Controls (`public/ui/touch.js`): drag on the left to walk, drive or fly (push to the rim on foot to run), drag anywhere else to look; round buttons under the right thumb change with the vehicle (jump / run, gas / brake / handbrake / flip, up / down, get in / out). Tap the radar for the map, the pause button for the menu (cheats). `?turn=0` turns the page turning off. Phones start on the low quality preset. `?touch` forces these controls on a PC, `?touch=0` turns them off.

## Run locally

Open `public/index.html` through any static file server, or deploy the repo as is (`vercel.json` serves `public/`). Three.js is loaded from jsDelivr at a pinned version (0.170.0).

## Credits and data sources

- Orthophoto PNOA © Instituto Geográfico Nacional, CC BY 4.0
- Buildings and addresses © Dirección General del Catastro, CC BY 4.0
- Terrain MDT05 © Instituto Geográfico Nacional / CNIG, CC BY 4.0
- Roads, limits, places and parks © OpenStreetMap contributors, ODbL
- Monuments: Wikidata (CC0)

Licence of this code: not yet chosen (all rights reserved until a licence is added).
