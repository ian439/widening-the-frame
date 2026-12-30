// Widening the Frame: the story for each stop.
// EDIT FREELY: the text for every stop. Then run: node ../tools/words.mjs (it copies the words into index.html). notes = the short lines shown in ?present mode (you do the talking). In body, a string is a sentence; a list ["...", "..."] is bullet points.
// Places: farm, chadwick, selib (the Produce Pop-Up, outside the Science & Engineering Library). Coordinates are metres
// from the centre of the map (x east, y north).
// view: { at: site key or [x, y], dist: metres from target, pitch: degrees above horizontal, heading: degrees (0 = looking north) }
// frame: how wide the lit "frame" is in metres (the rest of the map dims). null = no frame.
// layers: which map layers this stop turns on (the reader can still toggle them).

export const STOPS = [
  {
    id: "intro",
    notes: [
      "Following the food from where it's grown to where students eat it, and who does the work along the way.",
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
      "Students do the planting and the weeding.",
    ],
    mapNote: "Gold frame = the Farm, where the food starts",
    place: "UCSC Farm",
    eyebrow: "Stop 1 · UCSC Farm",
    title: "Growing the food",
    body: [
      "The UCSC Farm grows vegetables, fruit and flowers organically.",
      [
        "Students do the planting and weeding.",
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
      "Most farm photos show the crop. I wanted the people back in the frame.",
    ],
    mapNote: "The frame widens: the people doing the harvest",
    place: "UCSC Farm",
    eyebrow: "Stop 2 · UCSC Farm",
    title: "The harvest",
    body: [
      "Harvest here is done by hand.",
      "Esteva shows that \"development\" is not a neutral word. When Truman called much of the world \"underdeveloped\" in 1949, being developed started to mean looking like the United States, and everyone else was behind.",
      "Farm photos do something similar on a small scale. They show the crop and leave out the students who did the work.",
    ],
    readings: ["Esteva (1992)"],
    media: [
      { type: "photo", src: "media/harvest_ian_pull.jpg", thumb: "media/harvest_ian_pull_t.jpg", caption: "Pulling carrots by hand, with more students working the rows behind.", w: 2000, h: 1333 },
      { type: "photo", src: "media/harvest_ian_bunch.jpg", thumb: "media/harvest_ian_bunch_t.jpg", caption: "Carrying a bunch of carrots out of the rows.", w: 2000, h: 1333 },
      { type: "photo", src: "media/harvest_ian_rows.jpg", thumb: "media/harvest_ian_rows_t.jpg", caption: "Harvesting in the carrot beds.", w: 2000, h: 1333 },
      { type: "photo", src: "media/harvest_ian_persimmons.jpg", thumb: "media/harvest_ian_persimmons_t.jpg", caption: "Picking persimmons off the branch by hand.", w: 2000, h: 1333 },
    ],
    view: { at: "farm", dist: 950, pitch: 33, heading: -28 },
    frame: 260,
    layers: { frame: true },
  },
  {
    id: "water",
    notes: [],
    mapNote: "Dry-farm plot on the Farm (exact spot approximate)",
    place: "UCSC Farm · dry farm plot",
    eyebrow: "Stop 3 · Dry farm",
    title: "Growing on what's already in the ground",
    body: [
      "Dry-farmed tomatoes get almost no irrigation.",
      "Sachs argues that once development took over, the environment became one more thing to manage so growth could keep going.",
      "Dry farming goes the other way. It works with the water the land already has instead of bringing in more.",
    ],
    readings: ["Sachs (1992)"],
    note: "The pin is on the Farm. The exact plot is approximate.",
    media: [
      { type: "photo", src: "media/dryfarm_staked.jpg", thumb: "media/dryfarm_staked_t.jpg", caption: "Dry-farmed tomatoes, staked in rows.", w: 2000, h: 1333 },
      { type: "video", src: "media/dryfarm_close.mp4", poster: "media/dryfarm_close_poster.jpg", caption: "Checking dry-farmed tomatoes on the vine.", w: 1080, h: 1920 },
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
      "The Farm and the Chadwick Garden both feed the Pop-Up (gold) and the Cowell Coffee Shop (pink).",
    ],
    mapNote: "Gold lines = Farm and Chadwick to the Pop-Up · pink lines = Farm and Chadwick to the Cowell Coffee Shop",
    place: "Farm → Science & Engineering Library",
    eyebrow: "Stop 5 · The route",
    title: "Where the food goes",
    body: [
      "Produce goes from the Farm to the Pop-Up at the Science & Engineering Library. The Chadwick Garden sends produce there too, and both send some to the Cowell Coffee Shop's free meals (pink lines).",
      "Sachs says the Brundtland Report made sustainable development \"the conceptual roof for both violating and healing the environment.\"",
      "You can see that here. The Farm heals soil, and the university keeps building around it. Turn on Campus to see how much.",
    ],
    readings: ["Sachs (1992)"],
    route: "farm_selib",
    view: { at: [-170, -90], dist: 3300, pitch: 56, heading: 0 },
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
        "48% of UC undergrads were food insecure in 2024.",
      ],
    ],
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
    title: "Cooking the food",
    body: [
      "The Cowell Coffee Shop is a free, student-run cafe, open since 2018.",
      [
        "The Farm and the Chadwick Garden supply produce for its meals.",
        "Prep, cooking, serving and dishes are all student work.",
        "The \"What's in season?\" board lists the quarter's produce.",
      ],
    ],
    media: [
      { type: "photo", src: "media/cowell_cook.jpg", thumb: "media/cowell_cook_t.jpg", caption: "Cooking on the stove in the shop's kitchen. Photo: Kate Heppell", w: 2000, h: 1333 },
      { type: "photo", src: "media/cowell_serve.jpg", thumb: "media/cowell_serve_t.jpg", caption: "Serving food across the counter. Photo: Kate Heppell", w: 2000, h: 1333 },
      { type: "photo", src: "media/cowell_board.jpg", thumb: "media/cowell_board_t.jpg", caption: "The \"What's in season?\" board: spring quarter produce. Photo: Kate Heppell", w: 2000, h: 1333 },
      { type: "video", src: "media/givingday_cowell.mp4", poster: "media/givingday_cowell_poster.jpg", caption: "The Cowell Coffee Shop, from the Center's Giving Day reel.", w: 1080, h: 1920 },
    ],
    view: { at: "cowell", dist: 900, pitch: 36, heading: 200 },
    frame: 1700,
    layers: { frame: true, campus: true, route: true },
  },
  {
    id: "beyond",
    notes: [
      "All of this is unceded Awaswas land, and the Amah Mutsun are working to care for it again.",
    ],
    mapNote: "No frame, no outlines: one continuous land",
    place: "The whole map",
    eyebrow: "Stop 8 · Beyond the map",
    title: "What this map can't show",
    body: [
      "All of this is unceded land of the Awaswas-speaking Uypi Tribe. The Amah Mutsun Tribal Band is restoring care of it.",
      "Hazlewood makes maps together with communities in Ecuador's Chocó region and asks what official maps leave out. This map has the same gap. It shows roads and buildings, not whose land it is.",
      "Ortiz, an Acoma Pueblo poet, writes \"Nothing is separate from us.\" He is writing about his own people, not the people of this land, but the point holds here: the land and the people on it can't be split apart.",
      "The Universal Declaration of the Rights of Mother Earth (2010) says land and water should have rights of their own, not just value as resources.",
    ],
    readings: ["Hazlewood (2023)", "Ortiz, \"Continuance\"", "Rights of Mother Earth (2010)"],
    view: { at: [0, -600], dist: 5600, pitch: 30, heading: 172 },
    frame: null,
    layers: { beyond: true },
  },
  {
    id: "promise",
    notes: [
      "Thank you to the students who grow, harvest, give out and cook the food on this campus.",
    ],
    mapNote: "Back at the UCSC Farm",
    place: "Back in the rows",
    eyebrow: "Stop 9 · Back in the rows",
    title: "Thank you",
    body: [
      "Thank you to the students who grow, harvest, give out and cook the food on this campus.",
      "This project is about their work.",
    ],
    media: [
      { type: "photo", src: "media/rows_ian_spade.jpg", thumb: "media/rows_ian_spade_t.jpg", caption: "Students in the carrot beds on harvest morning.", w: 2000, h: 1333 },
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

// ---------------------------------------------------------------- how a stop's words become HTML
// app.js builds the live panel with this, and tools/words.mjs writes the same words into index.html.
// straight quotes typed above come out as proper ones on the page
export const curl = (s) => String(s).replace(/(^|[\s([—–-])"/g, "$1“").replace(/"/g, "”").replace(/(^|[\s([—–“-])'/g, "$1‘").replace(/'/g, "’");
export const esc = (s) => curl(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function stopHTML(s, k, { present = false, media = "", lens = "", fill = (q) => q } = {}) {
  const head = s.intro ? `<h1>${esc(s.title)}</h1>` : `<h2>${esc(s.title)}</h2>`;
  const eyebrow = s.intro ? s.eyebrow : `Stop ${k} of ${STOPS.length - 1} · ${s.place}`;
  let html = `<p class="eyebrow">${esc(eyebrow)}</p>${head}${media}${lens}`;
  // a string is a line of text; a list is bullet points
  if (present && s.notes) html += `<div class="body notes">${s.notes.map((q) => `<p>${esc(fill(q))}</p>`).join("")}</div>`;
  else html += `<div class="body">${s.body.map((p) => (Array.isArray(p) ? `<ul class="pts">${p.map((q) => `<li>${esc(fill(q))}</li>`).join("")}</ul>` : `<p>${esc(fill(p))}</p>`)).join("")}</div>`;
  if (s.readings) html += `<ul class="readings">${s.readings.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`;
  if (s.note) html += `<p class="stop-note">${esc(s.note)}</p>`;
  if (s.intro && !present) {
    html += `<div class="cta-row"><button class="begin" type="button" data-a="play">Play the walk <svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/></svg></button>
        <span class="or">or press Next to go at your own pace</span></div>
      <ul class="key" aria-label="How to read the map">
        <li><i class="k-frame"></i><span>The gold frame widens at every stop.</span></li>
        <li><i class="k-beam"></i><span>Pillars of light mark the stops. The ring on the ground tightens as you arrive.</span></li>
        <li><i class="k-print"></i><span>Glass panels are photos and video of the work, floating over where it happens. Click one to open it.</span></li>
        <li><i class="k-route"></i><span>The gold lines are the produce’s routes from the Farm and the Chadwick Garden to the Pop-Up; the pink lines go from both to the Cowell Coffee Shop.</span></li>
      </ul>
      <dl class="intro-meta"><div><dt>Places</dt><dd>${Object.keys(SITES).length}</dd></div><div><dt>Stops</dt><dd>${STOPS.length - 1}</dd></div><div><dt>By</dt><dd><a href="https://ianmalone.com/" target="_blank" rel="noopener">Ian Malone</a></dd></div></dl>`;
  }
  return html;
}
