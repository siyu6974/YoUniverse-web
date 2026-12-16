# Style guide for generated sky cultures

Generated cultures should read like the sky cultures people actually made. This guide is measured from the four
Earth cultures bundled with the app (Western, Chinese, Bugis and Mandar, from Stellarium), using
the same star catalogue. Regenerate the numbers by re-running the measurements if the bundled cultures change.

## What real cultures look like

| | Western (88) | Chinese (252) | Bugis (12) | Mandar (6) |
|---|---|---|---|---|
| Stars per figure, low / typical / high | 3 / 6 / 17 | 2 / 4 / 9 | 2 / 5 / 10 | 2 / 10 / 17 |
| Size across in degrees, low / typical / high | 6 / 17 / 41 | 2 / 8 / 21 | 4 / 17 / 40 | 4 / 25 / 36 |
| Length of one link in degrees, typical / long | 5 / 10 | 3 / 7 | 4.5 / 23 | 4.6 / 9 |
| Faintest star in a figure, typical magnitude | 4.5 | 5.2 | 3.2 | 3.8 |
| Simple chains (no branch, no loop) | 30% | 85% | 58% | 50% |
| Figures with a closed loop | 55% | 8% | 33% | 50% |
| Figures of three stars or fewer | 25% | 35% | 50% | 17% |
| Stars shared between figures | under 1% | under 1% | 21% | 0% |

What follows from this:

- **Sizes vary a lot inside one culture.** A sky has a handful of huge figures 30 to 45 degrees across, a majority
  between 8 and 20 degrees, and many small ones under 6 degrees. A culture where every figure is the same size
  looks machine-made.
- **Real skies also have pairs and short bars**, a quarter to a half of their figures. Do not copy this in a generated
  sky: there they read as filler (see the rules below).
- **Cultures differ in how they join stars.** The Chinese sky is almost all short chains of faint stars, hundreds
  of them, like entries in a register. The Western sky likes closed outlines and bodies with limbs. The seafarers'
  skies use only the brightest stars and few figures. Pick a habit for your culture and keep to it.
- **The same stars can be read very differently.** The seven stars of the Big Dipper are a ladle, a plough, a
  wagon, a bear's hindquarters, and with Arcturus and Spica added, one huge figure spanning a quarter of the sky.
  Wide figures built only from first-rank stars sit comfortably alongside small ones.
- **Bright stars come first.** The brightest star visible is in a figure in every culture; faint stars only fill in.
- **Stars are almost never shared**, except where a culture deliberately reuses one bright star in two figures.
- **Names are concrete and close to home.** Net, Well, Willow, Stomach, Rotten Gourd, Decayed Mortar, Winnowing
  Basket, Incomplete House, Ray Fish, Pushed Plough, Widow Before Marriage. Most are tools, animals, buildings,
  food, body parts, officials and relatives; only a few are heroes or gods. They reflect a livelihood: the Bugis
  and Mandar skies are ships, sharks, rays and fishing nets; the Chinese sky is a court with walls, markets,
  granaries and officers; the Western southern sky is 18th-century navigators' instruments.
- **A name fits its shape loosely.** People named what a shape reminded them of, given what mattered to them.
  A bent chain of four stars is a plough to a farmer and a ray's tail to a fisherman.

## Rules for a generated sky

`scripts/check-culture.mjs` insists on the first three and on lines that do not cross; look at the rest in the app. They
matter more than matching the numbers above.

1. **At least three stars in a figure**, and mostly four to eight. No pairs.
2. **Bright stars first.** Every star brighter than 1.8 is in a figure, and 85% of those brighter than 2.5. Start a figure
   from its brightest stars and add a faint one only where the shape needs it. A figure whose stars are mostly faint is
   not a figure anyone would see: its brightest must reach magnitude 3.0, and half of them 3.6. No link is longer than
   30 degrees.
3. **Every figure has a drawing.** If a shape gives you nothing to draw, it is not a figure yet.
4. **Figures keep out of each other's way.** Their lines never cross, and one drawing does not lie on another.
5. **Use the whole sky.** The tools read the Gaia stars in `public/data/deep` as well as the base catalogue. Without those
   files the brightest star overhead can be missing, so do not design a sky on a machine that lacks them.
6. **Twenty-five to thirty good figures beat fifty.** Empty sky between them is fine.

## The order of work: cluster, link, name, draw

1. **Cluster.** Take a patch of sky, of any size from a couple of degrees to a quarter of the sky, and pick out
   its brightest stars. `scripts/propose-figures.mjs` does this in several ways (random patches, very wide
   patches, small groups, even regions); using more than one way gives a more varied sky. A fifth way, idea
   first, is described at the end of this guide.
2. **Link.** Join those stars simply: a chain, a branching tree, or an outline with one closed loop.
3. **Name.** Look at the shape and ask what these people would see in it. Do not take a list of names and
   force them onto shapes already found; if a shape suggests nothing, drop it and take another.
4. **Draw.** Artwork comes last and follows the shape that already exists.
5. **Name the stars.** When the figures are settled, see "Names for stars" below.

## Names for stars

People name the stars they use, not all of them: the dozen or three brightest, the one that never moves, the odd red
one. Run `node scripts/name-stars.mjs data/cultures/<file>.json` for the brightest stars from that place, with their
colour, their figure and where on it they sit. Then add `stars` to the file: `{ "star": id, "name": ..., "note": ... }`.

- **Name their sun first.** It heads the list, marked as home. It is the one star everybody there knows.
- **Name the ten brightest, and about twenty in all.** `check-culture.mjs` insists on the ten.
- **Most names say what the star does in its figure**: the hock, the bait, the coal in her lap. Check its place on the
  line before calling it a tip or a tail. A bright star in no figure gets a name that says so.
- **Say nothing about the star that is not so.** Red means it is red in the list; brightest means it is first.
- **The note is one or two short sentences in the voice of the culture**, and adds something the figure's story did not say.
- **Vary the form**: a thing, a person, a warning, a place on the trail. Do not give every star "The X of Y".

## The other order: idea first

A few figures in every real sky were not found but put there. A people's most important things (their ancestor,
their animal, the tool they live by) get a place among the brightest stars, and the stars are chosen to suit the
subject. Scorpius looks like a scorpion because someone went looking for one.

Use this for the handful of centrepieces of a culture, four to six figures, not for the whole sky:

1. **Choose the subject** from the culture's world sheet: something these people could not leave out.
2. **Draw it once**, as line art on a 512 by 512 canvas in the culture's own hand, and mark five to seven joints
   on it (nose, hump, hoof) joined as a stick figure. Both go in `data/cultures/ideas/<culture>/`.
3. **Find the stars.** `node scripts/idea-figure.mjs find` searches the culture's sky for bright stars that sit on
   those joints, at any size, turn or mirror image. Look at the contact sheet. If nothing sits within a few percent
   of the figure's size, change the sketch or drop the idea; do not accept a loose fit.
4. **Apply it.** `node scripts/idea-figure.mjs apply` adds the figure, places the drawing so that every star lies
   as close to its joint as possible, and retires the plainer figures whose stars it took. Centrepieces get first
   call on bright stars, as they do in real skies, but do not break up a figure that already works.

Keep centrepieces mostly mid-sized (10 to 30 degrees). No more than about a third of a sky's figures
should be wider than 30 degrees.
