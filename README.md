# homebox-map

Maps of racks and bins for finding stored things, on top of [HomeBox](https://github.com/sysadminsmedia/homebox) (the
inventory). People see a map's racks, each rack's shelves from the floor up, the bins on them and what is in each bin;
anyone signed in moves, adds and resizes bins. Everything is kept in HomeBox: maps, racks and bin positions as custom
fields, a map's floor plan as a picture attached to it. A HomeBox group can have several maps, and each person starts
on the one they last picked.

## Develop

Node 24 (`.nvmrc`).

```bash
npm install
npm run dev        # the app on port 5180; open it at http://localhost:7790 (below)
npm test           # unit tests, JUnit in test-results/junit.xml
npm run type-check
npm run ci:lint
npm run build
```

The same commands work in PowerShell.

## A local HomeBox

Docker runs HomeBox 0.27.1 and an nginx proxy that puts the map and HomeBox's API on one origin (HomeBox sends no CORS
headers, so the browser can only call it from its own origin):

```bash
npm run homebox:up      # HomeBox at http://localhost:3100, the proxy at http://localhost:7790
npm run seed            # a sample map, its racks, levels and sample bins; again changes nothing
npm run seed -- --dry-run
npm run homebox:down    # stop (data kept); homebox:reset also deletes the data
```

The first `homebox:up` writes `dev/.env` (git-ignored) with HomeBox's API key pepper. Add `HOMEBOX_DEV_EMAIL` and
`HOMEBOX_DEV_PASSWORD` there, any values: the seed signs in with them and makes the account the first time. The seed
draws the made-up "Floorspace" plan in `dev/floorspace.yml`; `--floorplan <path>` reads a space's own plan in the same
format (room names may come from an `areas.yml` beside it) and `--name <map>` names the map. It only writes to a
HomeBox on localhost. It also writes a `Map: <link>` line into the HomeBox
description of the map, each rack and shelf, and every bin on a shelf, so HomeBox's own pages link to the map at
http://localhost:7790/ (`--map-url <address>` for another, or empty for none).

**Maps in HomeBox.** A map is a top-level HomeBox location with `map_width` and `map_height` number fields (its size
in any units). The locations in it with `map_x`, `map_y`, `map_w` and `map_h` are its racks, drawn at that box; a
rack's name without "Rack " is its short name (`Rack A` is A). A rack's locations are its levels, from the floor up in
the order of the number their names end in (`A0`, `A1`, `A2`), and a level's locations are its bins. A bin's
`map_level` is its shelf, `map_x` its place in the shelf's order and `map_w` its width; a shelf takes any number of
bins and scrolls sideways when they do not fit. A picture attached to the map's location (the primary photo) is drawn
under the racks. The seed attaches its floor plan twice: as a PNG, the primary picture (HomeBox previews a PNG or JPEG,
but keeps an SVG as plain text it will not show), and as `Floor plan (SVG source)`, a file to download and edit. Each person's start map is kept
in their HomeBox user settings under `homeboxMap`.

The map writes each number both as the field's number and as its text, because HomeBox's own pages show and edit
only the text; a whole number typed into a field in HomeBox (Edit, Custom fields) wins, so a map's size can be set
there too. HomeBox shows a picture only when it recognises the file as one: attach a PNG or JPEG, not an SVG.

**Editing.** Anyone signed in can edit a rack (HomeBox lets every member change entities): drag bins along a shelf or
onto another one, set a bin's width with the slider or by typing it, add, rename, take off the map or delete them, or
bring a HomeBox location from elsewhere onto a shelf. Changes stay in the page until Save, which first checks that
nobody changed those bins in HomeBox meanwhile, and only deletes empty bins. A saved bin's HomeBox description gets a
`Map: <link>` line back to it on the map, and so do the rack, its shelves and the map when they lack one. **Lay out
the map** moves and resizes racks on the floor plan (drag a rack, or its corner), adds, renames and deletes them, sets
how many shelves each has, and sets the map's size, with the same undo and save; a rack or shelf that still holds
things is never deleted.

**New map** (beside the rack buttons) makes a map from a name and a size: a top-level HomeBox location with `map_width` and
`map_height`, shown at once, empty, ready to draw and lay out.

**Draw the floor plan** edits the picture under the racks: walls (solid, or dashed for an open edge between rooms),
rooms, benches, round things (a column, a round table), door gaps over a wall, odd shapes (an outline with as many
corners as you like, for an L-shaped room or an angled counter), labels, furniture seen from above (sofa, armchair,
chair, desk, table, round table, bed, bookcase, cabinet, plant), and pictures (SVG, PNG, JPEG, GIF or WebP) from your
computer. Shapes drag to move; a wall's ends, an odd shape's corners and anything else's far corner drag to resize;
boxes, furniture, labels and pictures turn by any angle, by the round arrow at their top right or by typing it, and the
map's size can be changed there too. In **Lay out the map** a rack can be turned the same way, and drawn as a picture
(SVG, PNG, JPEG, GIF or WebP) instead of a plain box, for a corner unit or a round carousel; the picture is kept as
an attachment titled `Map picture` on the rack's location and its turn as the `map_rotate` field. Saving writes the drawing as the map's `Floor plan (SVG source)` and a PNG of it as the map's picture, in place
of the old ones; pictures attached to the map in HomeBox by hand stay. A map with only a picture opens it as one
picture to draw over, and so does an SVG drawn in another program.

**Finding things.** The search box asks HomeBox (names, descriptions, `#<asset id>` labels) and lists each match with
the bin that holds it, even inside a box in the bin; choosing one opens its rack with the bin picked. **Print bin
labels** on a rack makes 2 × 1¼ inch labels whose QR codes open the map at each bin.

## Run it in Docker

The image (`Dockerfile`) is nginx serving the built map at `/map/` and passing everything else (HomeBox's pages, its
API and live updates) to HomeBox, so both share one address and people sign in with their HomeBox account. Where
nginx finds HomeBox is the `HOMEBOX_URL` setting (default `http://homebox:7745`). `deploy/docker-compose.yml` runs
HomeBox 0.27.1 and the map together: copy the folder to the host, add a `deploy/.env` with the API key pepper, and
start it.

```bash
cd deploy
echo "HBOX_AUTH_API_KEY_PEPPER=$(openssl rand -base64 48)" > .env   # keep it: a new one voids every API key
docker compose up -d --build     # HomeBox at http://<host>:3100/, the map at http://<host>:3100/map/
```

```powershell
cd deploy
$b = [byte[]]::new(48); [Security.Cryptography.RandomNumberGenerator]::Fill($b)
"HBOX_AUTH_API_KEY_PEPPER=$([Convert]::ToBase64String($b))" | Set-Content .env   # keep it: a new one voids every API key
docker compose up -d --build     # HomeBox at http://<host>:3100/, the map at http://<host>:3100/map/
```

`MAP_PORT` in `.env` changes the port. Put a TLS proxy in front for anything beyond a private network.

`npm run docker:smoke` checks the image the same way, on a throwaway HomeBox it removes afterwards: it builds the
image, makes a test account, signs in, seeds the racks, and waits for a live update, all through the map's container.
`--keep` leaves it running at http://127.0.0.1:7792/map/ (`--token-file <path>` writes the test account's session token
to a file, for signing a browser in), and `npm run docker:smoke -- --down` removes it.

## Icon

The tab icon (`public/favicon.svg`, `public/apple-touch-icon.png`) is HomeBox's own, copied from HomeBox 0.27.1 so the
two apps look related. It is HomeBox's artwork under HomeBox's licence, AGPL-3.0.
