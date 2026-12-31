// What the README shows. Edit this file when the UI changes; the scripts stay the same.
// Every scene is a path + query on the built app (web/dist), so it is reproducible.

export const VIEWPORT = { width: 1600, height: 900 };

// Still images written to docs/img/<name>.webp (2x pixel density).
// `scrollTo` scrolls a landing-page section into view first (its reveal animations then play).
// `click` presses a control once the page has settled, then waits `settle` again.
export const SHOTS = [
  { name: "hero", path: "", settle: 5000 },
  { name: "components", path: "components", settle: 2500 },
  { name: "gallery", path: "station", settle: 2500 },
  { name: "satellite", path: "station?preset=ai1_150kw", settle: 7000, click: "text=Recenter" },
  { name: "station", path: "station?preset=station_100mw", settle: 8000 },
  { name: "assembly", path: "station?mode=assembly", settle: 20000 },
  { name: "globe", path: "orbit?preset=constellation_sync", settle: 12000 },
  { name: "optimiser", path: "optimiser", settle: 5000 },
];

// Demo video: shots with an optional caption. Durations in seconds.
// `step: 2` draws every second frame, for the heaviest 3D scenes.
// `gfx=mid` pins the graphics level: software WebGL would otherwise step it down mid-shot.
// Actions run at a time offset inside the shot:
//   { type: "scroll", at, over, to: "<css selector>" | <px>, offset }  smooth scroll (landing page)
//   { type: "orbit",  at, over, dx, dy, from: [fx, fy] }                 drag the 3D view from a point of the viewport (fractions; default empty sky above the model)
//   { type: "click",  at, selector }
export const VIDEO = {
  fps: 24,
  shots: [
    {
      path: "",
      seconds: 13,
      actions: [
        { type: "scroll", at: 3.2, over: 2.2, to: ".section", offset: -60 },
        { type: "scroll", at: 6.6, over: 2, to: "#findings", offset: -40 },
        { type: "scroll", at: 9.6, over: 2, to: "#answer", offset: -40 },
      ],
    },
    {
      path: "components",
      seconds: 3.5,
      caption: "Every part of an AI satellite, with its sources",
    },
    {
      path: "station",
      seconds: 3.5,
      caption: "Announced projects rebuilt part by part, and your own designs",
    },
    {
      path: "station?preset=ai1_150kw&gfx=mid",
      step: 2,
      seconds: 6,
      caption: "Compose a satellite block by block, at real scale",
      actions: [{ type: "orbit", at: 0.8, over: 4, dx: 160, dy: -25 }],
    },
    {
      path: "station?preset=station_100mw&gfx=mid",
      step: 2,
      seconds: 5,
      caption: "Past one launch, it is assembled in orbit: here 100 MW",
      actions: [{ type: "orbit", at: 0.5, over: 4, dx: -200, dy: 30 }],
    },
    {
      path: "orbit?preset=constellation_sync&gfx=mid",
      step: 2,
      seconds: 6,
      caption: "200 small satellites: the laser links are the bottleneck",
    },
    {
      path: "optimiser",
      seconds: 5,
      caption: "Every combination of today's parts, ranked by cost per kWh",
    },
    {
      path: "",
      start: ".closing",
      seconds: 4,
    },
  ],
};
