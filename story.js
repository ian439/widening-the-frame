// Widening the Frame: the story for each stop.
// EDIT FREELY: the text for every stop. In body, a string is a sentence; a list ["...", "..."] is bullet points.
// Places: farm, chadwick, selib (the Produce Pop-Up, outside the Science & Engineering Library). Coordinates are metres
// from the centre of the map (x east, y north).
// view: { at: site key or [x, y], dist: metres from target, pitch: degrees above horizontal, heading: degrees (0 = looking north) }
// frame: how wide the lit "frame" is in metres (the rest of the map dims). null = no frame.
// layers: which map layers this stop turns on (the reader can still toggle them).

export const STOPS = [
  {
    id: "intro",
    mapNote: "Whole campus: the Farm sits at the bottom, the Pop-Up and Chadwick Garden up the hill",
    eyebrow: "A record of transformation",
    title: "Widening the Frame",
    body: [
      "I photograph the UCSC Farm for my job at the Center for Agroecology.",
      [
        "Start: one of my usual Farm photos.",
        "Each stop: the frame pulls back and a reading adds a layer.",
        "The question: who does the Farm's picture leave out?",
      ],
    ],
    view: { at: [-20, -420], dist: 3600, pitch: 24, heading: 172 },
    frame: null,
    layers: { frame: true },
    intro: true,
  },
  {
    id: "rows",
    mapNote: "Gold frame = what my CfA photos usually show",
    place: "UCSC Farm",
    eyebrow: "Stop 1 · UCSC Farm",
    title: "The frame I'm paid to make",
    body: [
      "My usual shot: long rows, fog light, no people.",
      "It's true. It's not the whole picture.",
    ],
    media: [
      { type: "photo", src: "media/farm_dahlias.jpg", thumb: "media/farm_dahlias_t.jpg", caption: "Dahlias at the Farm, September 2, 2026", w: 2000, h: 1333 },
      { type: "photo", src: "media/farm_rows.jpg", thumb: "media/farm_rows_t.jpg", caption: "Rows at the Farm, October 21, 2026", w: 1333, h: 2000, tw: 640 },
    ],
    captions: {
      then: 'Fog lifting over the fall rows at the UCSC Farm. Come see where your food grows.',
      now: 'Rows at the UCSC Farm, October 21. Someone planted and weeded every row. None of them are in the shot.',
    },
    view: { at: "farm", dist: 760, pitch: 36, heading: 14 },
    frame: 240,
    layers: { frame: true },
  },
  {
    id: "work",
    mapNote: "The frame widens: the people and work around the rows",
    place: "UCSC Farm",
    eyebrow: "Stop 2 · UCSC Farm",
    title: "Who's in the rows",
    body: [
      "Pull back: students and apprentices do the planting, weeding and harvest.",
      [
        "Esteva: \"development\" sorts people into ahead and behind.",
        "My photos sell the Farm as a model and leave out the workers.",
        "So: show the people doing the work, and name them.",
      ],
    ],
    readings: ["Esteva (1992)"],
    media: [
      { type: "photo", src: "media/farm_tractor_crew.jpg", thumb: "media/farm_tractor_crew_t.jpg", caption: "Transplanting with the tractor crew, September 10, 2026", w: 2000, h: 1333 },
      { type: "photo", src: "media/farm_harvest.jpg", thumb: "media/farm_harvest_t.jpg", caption: "Carrot harvest, October 21, 2026", w: 2000, h: 1333 },
    ],
    captions: {
      then: 'Hands in the soil: our students and apprentices learn by doing.',
      now: 'Transplanting with the tractor crew, September 10. Name them. Show them the photo before the Center posts it.',
    },
    view: { at: "farm", dist: 950, pitch: 33, heading: -28 },
    frame: 260,
    layers: { frame: true },
  },
  {
    id: "water",
    mapNote: "Dry-farm plot on the Farm (exact spot approximate)",
    place: "UCSC Farm · dry farm plot",
    eyebrow: "Stop 3 · Dry farm",
    title: "Growing on what's already in the ground",
    body: [
      "Dry-farmed tomatoes get almost no irrigation. The roots chase the water winter left in the soil.",
      [
        "Sachs: \"environment\" turns into a resource to manage.",
        "This plot works the other way, inside the land's limits.",
      ],
    ],
    readings: ["Sachs (1992)"],
    note: "Pin placed on the Farm; exact plot to confirm.",
    media: [
      { type: "photo", src: "media/dryfarm_staked.jpg", thumb: "media/dryfarm_staked_t.jpg", caption: "Staked dry-farmed tomato rows at the field day, September 2, 2026", w: 2000, h: 1333 },
      { type: "video", src: "media/dryfarm_tomato.mp4", poster: "media/dryfarm_tomato_poster.jpg", caption: "Checking the dry-farmed tomatoes, July 30, 2026", w: 1080, h: 1920 },
    ],
    captions: {
      then: 'Dry-farmed tomatoes: big flavor, almost no water.',
      now: "Dry-farmed tomatoes, September 2. They live on winter's water, inside the land's limits.",
    },
    view: { at: "farm", dist: 1350, pitch: 30, heading: 150 },
    frame: 420,
    layers: { frame: true },
  },
  {
    id: "chadwick",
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
      { type: "photo", src: "media/chadwick_light.jpg", thumb: "media/chadwick_light_t.jpg", caption: "Light through the redwoods in the Chadwick Garden, February 4, 2026", w: 1333, h: 2000 },
      { type: "photo", src: "media/chadwick_dig.jpg", thumb: "media/chadwick_dig_t.jpg", caption: "Turning a bed in the Chadwick Garden, February 4, 2026", w: 2000, h: 1333 },
    ],
    captions: {
      then: 'The Alan Chadwick Garden, where organic farming at UCSC began in 1967.',
      now: 'The Chadwick Garden, February 4. Started in 1967, on a lime ranch, on Awaswas land.',
    },
    view: { at: "chadwick", dist: 1050, pitch: 31, heading: 196 },
    frame: 760,
    layers: { frame: true, campus: true },
  },
  {
    id: "route",
    mapNote: "Gold line = the produce's route, Farm to the Science & Engineering Library",
    place: "Farm → Science & Engineering Library",
    eyebrow: "Stop 5 · The route",
    title: "The food walks uphill",
    body: [
      "Farm produce goes uphill to the Pop-Up at the Science & Engineering Library: {route_km} km, about {route_climb} m of climb.",
      [
        "Turn on Campus to see what grew up around the Farm.",
        "Sachs: \"sustainable\" can become a reason to keep building.",
        "The Farm is the green corner of a campus that keeps growing.",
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
    mapNote: "The Produce Pop-Up, outside the Science & Engineering Library",
    place: "Produce Pop-Up",
    eyebrow: "Stop 6 · Produce Pop-Up",
    title: "Who the Farm feeds",
    body: [
      "The Pop-Up sells cheap Farm produce to students.",
      [
        "Cheap kale helps. It doesn't fix why students can't afford food.",
        "Toney: \"We live in food deserts with limited healthy food options\" (p. 80).",
        "A campus with a farm on it can still be one.",
        "The line is part of the Farm's picture too.",
      ],
    ],
    readings: ["Toney (2021)"],
    media: [
      { type: "video", src: "media/givingday_popup.mp4", poster: "media/givingday_popup_poster.jpg", caption: "The Pop-Up outside the Science & Engineering Library, from the Giving Day reel I edited for the Center", w: 1080, h: 1920 },
    ],
    captions: {
      then: 'Fresh, affordable organic produce from the Farm, right on campus!',
      now: "The Pop-Up line shows how many students can't afford store prices. I keep shoppers' faces out of the frame.",
    },
    view: { at: "selib", dist: 620, pitch: 32, heading: 20 },
    frame: 1600,
    layers: { frame: true, campus: true, route: true },
  },
  {
    id: "beyond",
    mapNote: "No frame, no outlines: one continuous land",
    place: "The whole map",
    eyebrow: "Stop 7 · Beyond the map",
    title: "What this map can't show",
    body: [
      "All of this is unceded land of the Awaswas-speaking Uypi Tribe. The Amah Mutsun Tribal Band is restoring care of it.",
      [
        "Hazlewood: what's \"beyond the map\" is what official maps leave out.",
        "I can't draw that as a line, so the outlines drop away.",
        "Ortiz (Acoma Pueblo): \"Nothing is separate from us.\" A Native voice, not a stand-in for this land's people.",
        "Rights of Mother Earth: what if this land and water had rights of their own?",
      ],
      "The Farm still does real good. I just ask more now: whose land, whose work, who's missing?",
    ],
    readings: ["Hazlewood (2023)", "Ortiz, \"Continuance\"", "Rights of Mother Earth (2010)"],
    view: { at: [0, -600], dist: 5600, pitch: 30, heading: 172 },
    frame: null,
    layers: { beyond: true },
  },
  {
    id: "promise",
    mapNote: "Back to the first frame, with new rules for filling it",
    place: "Back in the rows",
    eyebrow: "Stop 8 · Back in the rows",
    title: "What I owe the people in my photos",
    body: [
      "Back in the rows. I can't take the same photo now. My new rules:",
      [
        "Ask before close-ups.",
        "Name the people doing the work.",
        "Send them the photos before the Center posts them.",
        "Keep Pop-Up shoppers out unless they say yes.",
      ],
      "Why: Toney warns about \"the faces in the photos\" (p. 81). Smiles wants communities \"doing the telling\" (p. 259). Atleo asks for \"protocols\" (p. 8).",
    ],
    readings: ["Toney (2021)", "Smiles (2023)", "Atleo (2011)"],
    media: [
      { type: "photo", src: "media/farm_field_worker.jpg", thumb: "media/farm_field_worker_t.jpg", caption: "In the carrot field, October 21, 2026", w: 1333, h: 2000, tw: 640 },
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
