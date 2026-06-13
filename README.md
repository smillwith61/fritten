# 🍟 Fritten-Fritz – Imbiss Simulator

A small 3D voxel German Imbiss ("Frittenbude") simulator built with Three.js –
fry Pommes, grill Bratwurst, chop Currywurst, serve hungry voxel customers,
survive the Rush Hour and shoo the fries-stealing pigeon.

## How to run

The game uses ES modules, so it needs to be served over HTTP (opening
`index.html` directly via `file://` will not work).

Pick whichever you have installed, run it in this folder, then open the URL:

```powershell
# Python
python -m http.server 8123

# or Node
npx http-server -p 8123
# or
npx serve -l 8123
```

Then open **http://localhost:8123** in a modern browser (Chrome/Edge/Firefox)
and click **„Schicht starten!"**. Three.js is loaded from a CDN via import map,
so an internet connection is needed on first load.

## Controls

| Input | Action |
|---|---|
| **WASD** | Move |
| **Mouse** | Look around |
| **E** | Pick up / place / put in fryer / serve |
| **Left click** | Flip wurst, chop currywurst, shoo the pigeon |
| **Esc** | Pause |

## How to play

1. Customers line up at the three counter windows; their orders appear as cards at the top.
2. **Pommes:** grab raw fries → fryer → wait for the green window (ding!) → take out.
3. **Bratwurst:** raw wurst → grill → **flip it with a click** → take off in time.
4. **Currywurst:** grill a wurst, chop it 3× on the cutting board, then add Currysoße.
5. Grab a **tray**, park it on the assembly island, load food onto it, add sauces
   (sauce always lands on the *last* matching item on your tray), grab drinks from the fridge.
6. Hold the tray and press **E** at the customer's counter window to serve.
7. Earn money + tips (faster = bigger tip), build combos, keep your reputation up,
   and buy upgrades at the Großhandel between days.

Watch out for the overheating fryer, „EXTRA VIEL MAYO" regulars, and the pigeon. 🐦

## Code structure

| File | Responsibility |
|---|---|
| `js/main.js` | Bootstrap, pointer lock, main loop |
| `js/game.js` | Game state, economy, day cycle, events, shop |
| `js/world.js` | Shack, street, props, lighting |
| `js/voxel.js` | Voxel/box helpers, billboards, hitboxes |
| `js/items.js` | Food data model + voxel food meshes |
| `js/orders.js` | Order generation, pricing, matching |
| `js/stations.js` | Fryer, grill, cutting board, sauces, fridge, assembly, serving, trash |
| `js/customers.js` | Voxel customers, queue, patience, reactions |
| `js/player.js` | FPS controls, raycast interaction, held item |
| `js/particles.js` | Steam, bubbles, smoke, splashes, confetti |
| `js/audio.js` | Procedural WebAudio sounds |

**Adding a new dish:** add a component kind in `js/orders.js` (label, price,
matcher) and a mesh case in `js/items.js`. Stations are generic – anything
`raw` of type `fries`/`schnitzel` fits the fryer, `wurst` fits the grill.
