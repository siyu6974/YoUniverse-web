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
- **Many figures are tiny.** A quarter to a half are two or three stars: a pair, a short bar, a small triangle.
  They get names as real as the big ones (Three Stars, Sign of Three, the Widow).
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

## The order of work: cluster, link, name, draw

1. **Cluster.** Take a patch of sky, of any size from a couple of degrees to a quarter of the sky, and pick out
   its brightest stars. `scripts/propose-figures.mjs` does this in several ways (random patches, very wide
   patches, tiny groups, even regions); using more than one way gives a more varied sky.
2. **Link.** Join those stars simply: a chain, a branching tree, or an outline with one closed loop.
3. **Name.** Look at the shape and ask what these people would see in it. Never start from a list of names and
   force shapes to fit; if a shape suggests nothing, drop it and take another.
4. **Draw.** Artwork comes last and follows the shape that already exists.
