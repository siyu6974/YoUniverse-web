# YoUniverse

See the night sky from any corner of the galaxy and create your own sky culture.

This is the web remake of the Unity project of the same name. It runs in any browser with WebGL2, on desktop, phones and tablets, with no plugin and no server.

## What it does

- **120,000 real stars** from the HYG catalogue, drawn in one GPU draw call, and about 11 million more from Gaia, of which only those in view of where you are get loaded.
- **Fly anywhere.** `W A S D` to fly, `Q`/`E` to sink and rise, `Shift` to go faster, drag to look, scroll or pinch to zoom. On touch screens there is a flight pad; on a phone, Fly brings it out. You gather speed up to the one set on the toolbar and slow down after letting go; meanwhile stars ahead turn blue and stars behind turn red. That is a picture rather than physics: real light could not keep up with you.
- **A home of your own.** Every visitor gets a random home beside a star somewhere within 1,500 light-years of the Sun.
- **Sky cultures.** Constellations are tied to the place they were drawn from. Fly away and the figures bend. Select a figure and circle it to see how its stars really lie in depth. Western, Chinese, Bugis and Mandar cultures are drawn at Earth.
- **Draw your own.** Connect stars, name the figure, write its story, pin a picture to it.
- **Share.** A share link carries a whole culture in the URL. Opening it flies the visitor to where it was drawn.
- **Beacons.** Places where a culture was drawn blink in the sky. Click one to visit.

## How it stays fast

The original recomputed every star's direction, brightness and size on the CPU each frame and re-uploaded all particles, which is why it was capped at 100,000 stars. Here the catalogue is uploaded to the GPU once. Each frame the CPU sends only the observer position and the camera; the vertex shader does the rest (`src/renderer.ts`). Constellation lines and artwork use the same shader math, so they deform with no CPU work. The observer position is kept in 64-bit floats and sent as a high and a low part so stars stay steady far from the Sun.

## Develop

```bash
npm install
npm run dev      # local server
npm test         # unit tests
npm run build    # production build in dist/
npm run data     # rebuild public/data and public/cultures from data/
npm run check:cultures   # validate every file in data/cultures/
npm run shots            # screenshots of fixed views at desktop and phone sizes, in shots/current
```

Pull requests run the tests, the build and the culture check automatically. To see what a change did to the picture, take screenshots before and after and compare them:

```bash
npm run shots -- --out shots/before      # on main
npm run shots -- --out shots/after       # on your branch
npm run shots -- --compare shots/before shots/after
```

The screenshots use the Chrome installed on your machine. To check a fixed view on a real phone or a simulator, open the dev server with a scene in the address, for example `http://localhost:5173/?scene={"pos":[0,0,0],"look":26311,"culture":"western"}`.

`scripts/sky-from.mjs x y z` lists the bright stars seen from a point, and `scripts/check-culture.mjs file` validates a culture file in `data/cultures/`.

## Run the whole stack with Docker

```bash
docker compose up -d --build
```

This serves the app and its server on http://localhost:8080. Published cultures and uploaded artwork live in the `youniverse-data` volume.

With the server, an own culture gets a **Publish** button. Publishing stores the culture and its uploaded pictures on the server, makes its spot blink in every visitor's sky, and gives it a short link (`#p=<id>`). The browser keeps an edit token, so only the device that published a culture can change or unpublish it. There are no accounts.

Without the server (for example on GitHub Pages) the app still works; sharing then uses links that carry the whole culture, and uploaded pictures travel only in exported files.

| Endpoint | What it does |
| --- | --- |
| `GET /api/cultures` | List published cultures with their vantage points |
| `GET /api/cultures/:id` | One culture |
| `PUT /api/cultures/:id` | Publish or update (`x-edit-token` header to update) |
| `DELETE /api/cultures/:id` | Unpublish (`x-edit-token` header) |
| `GET /api/art/:file` | A stored picture |
| `GET /api/features` | Whether this server can draw line art |
| `POST /api/art/generate` | AI line art for a named figure, returned as a cleaned SVG (40 per hour per address) |

### Artwork for your own figures

After you name a figure the app opens an artwork studio. If the server has an Anthropic API key it draws line art for the figure, which you can keep, redo, or discard and draw yourself on a canvas over your stars. Without a key, and on static hosting, the studio opens straight on the canvas. Either way the picture is tied to every star of the figure, so it bends with the figure as you travel.

**TODO before using the generator:** set `ANTHROPIC_API_KEY` in the environment (or a `.env` file next to `compose.yml`, which git ignores) and restart. `YO_ART_MODEL` optionally picks another Claude model; the default is `claude-opus-5-5`. The generator has only been exercised with a stand-in so far, not with a real key.

For development, run `npm run server` (API on port 8787) next to `npm run dev`.

## Sky culture format

```json
{
  "format": "youniverse-culture", "v": 1,
  "id": "my-culture", "name": "The Lantern Sky", "author": "…", "origin": "mine",
  "vantage": { "pos": [x, y, z], "label": "near Sirius" },
  "constellations": [
    { "id": "heron", "name": "The Heron", "story": "…", "lines": [[32263, 30365, 69452]],
      "artwork": { "src": "https://…", "anchors": [{ "uv": [0.2, 0.3], "star": 32263 }] } }
  ]
}
```

Positions are light-years from the Sun in the equatorial frame. `vantage.up` is optional: the direction that was up for the people who drew the figures, celestial north `[0, 0, 1]` when left out, so `[0, 0, -1]` for a culture of the Southern Hemisphere or any other axis for a tilted home planet. Stars are referenced by HYG catalogue id. `stars` is optional: what the people call single stars, as `{ star, name, note }`; those names are shown in place of the catalogue's while the culture is on. `origin` is `traditional`, `ai`, `mine` or `shared`. Cultures written by an AI carry `origin: "ai"` and are labelled "AI-generated" everywhere they appear; a share link cannot remove that mark or claim to be traditional.


## Deep sky files

The Gaia stars (about 125 MB) are kept out of this branch. They live on the branch `deep-sky-data`, and the site build puts them in `public/data/deep`. To have them in a local or Docker build:

```bash
git fetch --depth 1 origin deep-sky-data && mkdir -p public/data/deep && git archive FETCH_HEAD | tar -x -C public/data/deep
```

Whatever serves them must answer range requests; GitHub Pages and the server in this repository do. `scripts/fetch-gaia.mjs` and `scripts/build-deep-sky.mjs` made them. Saved sky cultures refer to their stars by position in these files, so a new set needs new ids.

## The map

`src/map.ts` draws the known sky from outside: a ball as wide as at least 60% of the stars one would see are known (the shares
are in `src/edge.ts`), with a floor along the plane of the galaxy through the Sun. Everything has a stem down, or up, to the floor, so its height
can be read. The pyramid is what is in view, as wide and as tall as the screen shows it, as far as the edge. The small one keeps ahead at the back. `src/chart.ts` is the large one, which
is turned by hand and flies to what is tapped.

## The Milky Way

Near the Sun the glow is a picture, `public/data/milky-way.jpg`, of the summed light of every Gaia star fainter than magnitude 10. Between 300 and 1,600 light-years out it gives way to a model of the galaxy (`src/milkyway.ts`), since the distances of most of those stars are not known well enough to move them. The arms and dust clouds of the model are invented. To make the picture again:

```bash
node scripts/fetch-gaia-light.mjs data/source/gaia-light   # 28 MB from the Gaia archive
node scripts/build-milky-way.mjs data/source/gaia-light milky-way.ppm
```

## Nebulae and galaxies

`src/objects.ts` lists 24 nebulae and two galaxies. Their positions, distances and sizes are rounded published values, mostly as collected on their Wikipedia pages. The Pleiades haze is the exception: it sits at the distance this app's star catalogue gives the cluster, so that it surrounds the stars it belongs to.

Each nebula has its own shape, drawn by hand in `scripts/nebula-shapes.mjs` after survey photographs (the Digitized Sky Survey and the Northern Sky Narrowband Survey, looked at through the CDS HiPS service; no pixels were copied). From Earth it shows its real outline, rims, filaments and dark lanes: the Veil is three bright broken pieces and some fainter ones, the Trifid is split by its lanes, the Pelican lies across a gulf from North America. The depth is a guess from what is known of each, such as a bowl for Orion, a shell for the Veil and a barrel around a longer bubble for the Ring. The finest detail is invented. To change a shape, edit it, then run `node scripts/build-nebulae.mjs nebulae.ppm` and turn the result into `public/data/nebulae.jpg` (on a Mac: `sips -s format jpeg -s formatOptions 94 nebulae.ppm --out public/data/nebulae.jpg`). The shapes and the list in `src/objects.ts` must be in the same order.

`src/nebulae.ts` draws them as clouds with depth in a small picture that is enlarged to the screen (420 pixels on the long side for touch screens, 720 otherwise).

## Credits and licences

- Code: GNU General Public License, version 2 or any later version (see `LICENSE`). The data files keep their own licences, listed below and in each culture file.
- Deep sky and the Milky Way: [Gaia](https://www.cosmos.esa.int/gaia) data release 3, ESA/Gaia/DPAC.
- Star data: [HYG database](https://github.com/astronexus/HYG-Database) by David Nash, CC BY-SA 4.0. Positions, brightness, colours and names from `hygxyz.csv`; star motions from version 4.1 (see `scripts/extract-motion.mjs`). Repacked, no values changed.
- The app shows the same credits under ? then "Credits and licences".
- Traditional sky cultures: [Stellarium sky cultures](https://github.com/Stellarium/stellarium-skycultures), converted by `scripts/build-cultures.mjs`, which lists the author and licence of each. Egyptian, Korean, Navajo, Aztec and Inuit are GNU GPL v2.0; the others are CC BY-SA.
- Western and Inuit illustrations by Johan Meuris, Free Art License. Boorong, Romanian and Hawaiian illustrations CC BY-SA, Aztec GNU GPL v2.0.
- The cultures in `data/cultures/ai-*.json` are AI-generated examples, not human traditions.
