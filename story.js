// Widening the Frame: the story for each stop.
// EDIT FREELY: the text for every stop. notes = the short lines shown in ?present mode (you do the talking). In body, a string is a sentence; a list ["...", "..."] is bullet points.
// Places: farm, chadwick, selib (the Produce Pop-Up, outside the Science & Engineering Library). Coordinates are metres
// from the centre of the map (x east, y north).
// view: { at: site key or [x, y], dist: metres from target, pitch: degrees above horizontal, heading: degrees (0 = looking north) }
// frame: how wide the lit "frame" is in metres (the rest of the map dims). null = no frame.
// layers: which map layers this stop turns on (the reader can still toggle them).

export const STOPS = [
  {
    id: "intro",
    notes: [
      "This is our campus. I'm following the food from where it's grown to where students eat it, and looking at who does the work along the way.",
    ],
    mapNote: "Whole campus: the Farm at the bottom, the Pop-Up, Chadwick Garden and Cowell up the hill",
    eyebrow: "The work behind the food",
    title: "Widening the Frame",
    body: [
      "Food on this campus is grown, sold and cooked by students.",
      [
        "Grown and harvested at the UCSC Farm.",
        "Given out at low or no cost at the Produce Pop-Up.",
        "Cooked and served at the Cowell Coffee Shop.",
        "Each stop widens the frame to show who does that work.",
      ],
    ],
    view: { at: [-20, -420], dist: 3600, pitch: 24, heading: 172 },
    frame: null,
    layers: { frame: true },
    intro: true,
  },
  {
    id: "rows",
    notes: [
      "This is the UCSC Farm. Students and apprentices do the planting and the weeding.",
      "It's a classroom as much as it's a farm.",
    ],
    mapNote: "Gold frame = the Farm, where the food starts",
    place: "UCSC Farm",
    eyebrow: "Stop 1 · UCSC Farm",
    title: "Growing the food",
    body: [
      "The UCSC Farm grows vegetables, fruit and flowers organically.",
      [
        "Students and apprentices do the planting and weeding.",
        "It's a working farm and a classroom at the same time.",
      ],
    ],
    media: [
      { type: "photo", src: "media/farm_tractor_crew.jpg", thumb: "media/farm_tractor_crew_t.jpg", caption: "Transplanting: one person drives, two ride the planter and set seedlings into the bed, one checks the row.", w: 2000, h: 1333 },
      { type: "photo", src: "media/farm_dahlias.jpg", thumb: "media/farm_dahlias_t.jpg", caption: "Dahlias, grown for cut flowers.", w: 2000, h: 1333 },
    ],
    view: { at: "farm", dist: 760, pitch: 36, heading: 14 },
    frame: 240,
    layers: { frame: true },
  },
  {
    id: "work",
    notes: [
      "Harvest here is all done by hand.",
      "Most farm photos show the crop. I wanted the people back in the frame.",
    ],
    mapNote: "The frame widens: the people doing the harvest",
    place: "UCSC Farm",
    eyebrow: "Stop 2 · UCSC Farm",
    title: "The harvest",
    body: [
      "Harvest here is done by hand.",
      [
        "Esteva: \"development\" sorts people into ahead and behind.",
        "Farm photos often show the crop and leave out the people.",
        "Here the people and the work are the point.",
      ],
    ],
    readings: ["Esteva (1992)"],
    media: [
      { type: "photo", src: "media/harvest_carrots_fork.jpg", thumb: "media/harvest_carrots_fork_t.jpg", caption: "Harvesting carrots: one student loosens the bed with a digging fork, the other pulls them by their tops. Photo: Cerise Contreras", w: 2000, h: 1333 },
      { type: "photo", src: "media/harvest_carrots_pull.jpg", thumb: "media/harvest_carrots_pull_t.jpg", caption: "Pulling carrots, with the first ones laid out on the soil. Photo: Cerise Contreras", w: 2000, h: 1333 },
      { type: "photo", src: "media/harvest_kale_crate.jpg", thumb: "media/harvest_kale_crate_t.jpg", caption: "Carrying a crate of just-cut kale out of the rows. Photo: Carolyn Lagattuta", w: 2000, h: 1333 },
      { type: "photo", src: "media/harvest_persimmons.jpg", thumb: "media/harvest_persimmons_t.jpg", caption: "Picking persimmons off the branch by hand. Photo: Cerise Contreras", w: 2000, h: 1333 },
    ],
    view: { at: "farm", dist: 950, pitch: 33, heading: -28 },
    frame: 260,
    layers: { frame: true },
  },
  {
    id: "water",
    notes: [
      "These tomatoes are dry farmed. They live on the water the soil held onto from winter.",
    ],
    mapNote: "Dry-farm plot on the Farm (exact spot approximate)",
    place: "UCSC Farm · dry farm plot",
    eyebrow: "Stop 3 · Dry farm",
    title: "Growing on what's already in the ground",
    body: [
      "Dry-farmed tomatoes get almost no irrigation. The roots reach for water the soil held from winter.",
      [
        "Sachs: \"environment\" turns into a resource to manage.",
        "Dry farming works inside the land's limits instead.",
      ],
    ],
    readings: ["Sachs (1992)"],
    note: "Pin placed on the Farm; exact plot to confirm.",
    media: [
      { type: "photo", src: "media/dryfarm_staked.jpg", thumb: "media/dryfarm_staked_t.jpg", caption: "Dry-farmed tomatoes, staked in rows.", w: 2000, h: 1333 },
      { type: "video", src: "media/dryfarm_tomato.mp4", poster: "media/dryfarm_tomato_poster.jpg", caption: "Checking dry-farmed tomatoes on the vine.", w: 1080, h: 1920 },
    ],
    view: { at: "farm", dist: 1350, pitch: 30, heading: 150 },
    frame: 420,
    layers: { frame: true },
  },
  {
    id: "chadwick",
    notes: [
      "The official story says organic farming here started in 1967.",
      "Before that this hill was a lime ranch, and before that it was Awaswas land.",
    ],
    mapNote: "Alan Chadwick Garden, started 1967, up the hill from the Farm",
    place: "Alan Chadwick Garden",
    eyebrow: "Stop 4 · Alan Chadwick Garden",
    title: "Where the story usually starts",
    body: [
      "The official story: organic farming at UCSC starts here, in 1967.",
      [
        "Before that, this hillside was the Cowell lime ranch.",
        "Before that, it was Awaswas land.",
        "The garden is one layer, not the first one.",
      ],
    ],
    media: [
      { type: "photo", src: "media/chadwick_dig.jpg", thumb: "media/chadwick_dig_t.jpg", caption: "Turning a bed by hand in the garden.", w: 2000, h: 1333 },
      { type: "photo", src: "media/chadwick_light.jpg", thumb: "media/chadwick_light_t.jpg", caption: "Redwoods over the garden.", w: 1333, h: 2000 },
    ],
    view: { at: "chadwick", dist: 1050, pitch: 31, heading: 196 },
    frame: 760,
    layers: { frame: true, campus: true },
  },
  {
    id: "route",
    notes: [
      "The gold line is the trip the food takes up the hill to the Pop-Up.",
      "The pink lines go to the Cowell Coffee Shop.",
    ],
    mapNote: "Gold line = Farm to the Pop-Up · pink lines = to the Cowell Coffee Shop",
    place: "Farm → Science & Engineering Library",
    eyebrow: "Stop 5 · The route",
    title: "The food walks uphill",
    body: [
      "Produce goes from the Farm to the Pop-Up at the Science & Engineering Library: {route_km} km, about {route_climb} m of climb.",
      [
        "Some goes to the Cowell Coffee Shop's free meals (pink line).",
        "Turn on Campus to see what grew up around the Farm.",
        "Sachs: \"sustainable\" can become a reason to keep building.",
      ],
    ],
    readings: ["Sachs (1992)"],
    route: "farm_selib",
    view: { at: [-110, -150], dist: 3000, pitch: 38, heading: 200 },
    frame: 1250,
    layers: { frame: true, campus: true, route: true },
  },
  {
    id: "popup",
    notes: [
      "Students run the Pop-Up and give out produce cheap or free.",
      "Almost half of UC undergrads were food insecure in 2024, so this matters.",
    ],
    mapNote: "The Produce Pop-Up, outside the Science & Engineering Library",
    place: "Produce Pop-Up",
    eyebrow: "Stop 6 · Produce Pop-Up",
    title: "Getting it to students",
    body: [
      "Students run the Produce Pop-Up, a twice-weekly farm stand with produce at low or no cost.",
      [
        "They set up, stock, weigh and take payment.",
        "Toney: \"We live in food deserts with limited healthy food options\" (p. 80).",
        "A campus with a farm on it can still be one. 48% of UC undergrads were food-insecure in 2024.",
      ],
    ],
    readings: ["Toney (2021)"],
    media: [
      { type: "photo", src: "media/popup_weigh.jpg", thumb: "media/popup_weigh_t.jpg", caption: "Weighing produce and taking payment at the Pop-Up table. Photo: Aidan Mullen", w: 2000, h: 1333 },
      { type: "photo", src: "media/popup_stock.jpg", thumb: "media/popup_stock_t.jpg", caption: "Setting out citrus and beets from the crates. Photo: Aidan Mullen", w: 2000, h: 1333 },
      { type: "video", src: "media/givingday_popup.mp4", poster: "media/givingday_popup_poster.jpg", caption: "The Pop-Up, from the Center's Giving Day reel.", w: 1080, h: 1920 },
    ],
    view: { at: "selib", dist: 620, pitch: 32, heading: 20 },
    frame: 1600,
    layers: { frame: true, campus: true, route: true },
  },
  {
    id: "cowell",
    notes: [
      "The Cowell Coffee Shop is a free cafe run by students.",
      "They cook meals with produce from the Farm.",
    ],
    mapNote: "The Cowell Coffee Shop, Cowell College",
    place: "Cowell Coffee Shop",
    eyebrow: "Stop 7 · Cowell Coffee Shop",
    title: "Cooking it",
    body: [
      "The Cowell Coffee Shop is a free, student-run cafe, open since 2018.",
      [
        "The Farm supplies produce for its meals ({cowell_km} km). Pop-Up leftovers can come here too ({left_km} km).",
        "Prep, cooking, serving and dishes are all student work.",
        "The \"What's in season?\" board lists the quarter's produce.",
        "Grown, sold and cooked, all on one campus.",
      ],
    ],
    media: [
      { type: "photo", src: "media/cowell_cook.jpg", thumb: "media/cowell_cook_t.jpg", caption: "Cooking on the stove in the shop's kitchen. Photo: Kate Heppell", w: 2000, h: 1333 },
      { type: "photo", src: "media/cowell_serve.jpg", thumb: "media/cowell_serve_t.jpg", caption: "Serving food across the counter. Photo: Kate Heppell", w: 2000, h: 1333 },
      { type: "photo", src: "media/cowell_board.jpg", thumb: "media/cowell_board_t.jpg", caption: "The \"What's in season?\" board: spring quarter produce. Photo: Kate Heppell", w: 2000, h: 1333 },
    ],
    view: { at: "cowell", dist: 900, pitch: 36, heading: 200 },
    frame: 1700,
    layers: { frame: true, campus: true, route: true },
  },
  {
    id: "beyond",
    notes: [
      "Here the map drops its outlines. All of this is unceded Awaswas land, and the Amah Mutsun are working to care for it again.",
      "A map can't really draw that.",
    ],
    mapNote: "No frame, no outlines: one continuous land",
    place: "The whole map",
    eyebrow: "Stop 8 · Beyond the map",
    title: "What this map can't show",
    body: [
      "All of this is unceded land of the Awaswas-speaking Uypi Tribe. The Amah Mutsun Tribal Band is restoring care of it.",
      [
        "Hazlewood: what's \"beyond the map\" is what official maps leave out.",
        "That can't be drawn as a line, so the outlines drop away.",
        "Ortiz (Acoma Pueblo): \"Nothing is separate from us.\" A Native voice, not a stand-in for this land's people.",
        "Rights of Mother Earth: what if this land and water had rights of their own?",
      ],
      "The work still matters. The questions are whose land, whose work, and who's missing.",
    ],
    readings: ["Hazlewood (2023)", "Ortiz, \"Continuance\"", "Rights of Mother Earth (2010)"],
    view: { at: [0, -600], dist: 5600, pitch: 30, heading: 172 },
    frame: null,
    layers: { beyond: true },
  },
  {
    id: "promise",
    notes: [
      "Every meal on this map starts with this work.",
      "If I'm going to show it, I should name the people doing it and ask before I take their picture.",
    ],
    mapNote: "Back to the first frame: the people doing the work",
    place: "Back in the rows",
    eyebrow: "Stop 9 · Back in the rows",
    title: "Credit the people doing the work",
    body: [
      "Every meal on this map starts with this work. Showing it means:",
      [
        "Name the people doing it.",
        "Show the whole job, not just the crop.",
        "Ask before close-ups. Keep Pop-Up shoppers out unless they say yes.",
      ],
      "Why: Toney warns about \"the faces in the photos\" (p. 81). Smiles wants communities \"doing the telling\" (p. 259). Atleo asks for \"protocols\" (p. 8).",
    ],
    readings: ["Toney (2021)", "Smiles (2023)", "Atleo (2011)"],
    media: [
      { type: "photo", src: "media/harvest_kale_bunch.jpg", thumb: "media/harvest_kale_bunch_t.jpg", caption: "Holding a bunch of just-cut kale in the brassica rows. Photo: Erin Foley", w: 2000, h: 1333 },
    ],
    view: { at: "farm", dist: 820, pitch: 34, heading: 14 },
    frame: 240,
    layers: { frame: true },
    end: true,
  },
];

export const SITES = {
  farm: { label: "UCSC Farm" },
  chadwick: { label: "Chadwick Garden" },
  selib: { label: "Produce Pop-Up" },
  cowell: { label: "Cowell Coffee Shop" },
};

export const LAYERS = [
  { id: "frame", name: "The CfA frame", hint: "Farm, garden and Pop-Up outlines" },
  { id: "campus", name: "Campus", hint: "Buildings around the Farm" },
  { id: "route", name: "Food route", hint: "Farm to the S&E Library" },
  { id: "beyond", name: "Beyond the map", hint: "Awaswas · Uypi land" },
];

export const REFERENCES = [
  "Atleo, E. R. (Umeek). (2011). Introduction. In Principles of tsawalk: An indigenous approach to global crisis (pp. 1–8). UBC Press.",
  "Esteva, G. (1992). Development. In W. Sachs (Ed.), The development dictionary: A guide to knowledge as power. Zed Books.",
  "Hazlewood, J. A. (2023). Be(y)on(d) the map: Collaboratively activating geographies of (De)CO2loniality/H2Ope in the Ecuadorian Chocó borderlands. Environment and Planning E: Nature and Space, 6(3), 1463–1500. https://doi.org/10.1177/25148486231182994",
  "Ortiz, S. J. (n.d.). Continuance [Poem displayed on wall, photographed by J. Hazlewood, 2015]. Indian Pueblo Cultural Center.",
  "Sachs, W. (1992). Environment. In W. Sachs (Ed.), The development dictionary: A guide to knowledge as power. Zed Books.",
  "Smiles, D. (2023). Anishinaabeg in space. In J. F. Salazar et al. (Eds.), The Routledge handbook of social studies of outer space (pp. 252–262). Routledge. https://doi.org/10.4324/9781003280507-23",
  "Toney, H. M. (2021). Collards are just as good as kale. In A. E. Johnson & K. K. Wilkinson (Eds.), All we can save: Truth, courage, and solutions for the climate crisis (pp. 75–83). One World.",
  "World People's Conference on Climate Change and the Rights of Mother Earth. (2010). Universal declaration of the rights of Mother Earth.",
];
