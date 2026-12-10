// What the README shows. Edit this file when the UI changes; the scripts stay the same.
// Every scene is a path + query on the built app (web/dist), so it is reproducible.

export const VIEWPORT = { width: 1600, height: 900 };

// Still images written to docs/img/<name>.png (2× pixel density).
// `scrollTo` scrolls a landing-page section into view first (its reveal animations then play).
export const SHOTS = [
  { name: "hero", path: "", settle: 5000 },
  { name: "satellite", path: "lab?preset=ai1_150kw&view=satellite", settle: 5000 },
  { name: "station", path: "lab?preset=station_100mw&view=satellite", settle: 5000 },
  { name: "globe", path: "lab?preset=constellation_sync&view=globe", settle: 6000 },
  { name: "optimiser", path: "lab?view=pareto", settle: 3000 },
];

// Demo video: shots with an optional caption. Durations in seconds.
// Actions run at a time offset inside the shot:
//   { type: "scroll", at, over, to: "<css selector>" | <px>, offset }  smooth scroll (landing page)
//   { type: "orbit",  at, over, dx, dy, from: [fx, fy] }                 drag the 3D view from a point of the viewport (fractions; default empty sky above the model)
//   { type: "click",  at, selector }
export const VIDEO = {
  fps: 30,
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
      path: "lab?preset=ai1_150kw&view=satellite",
      seconds: 6,
      caption: "Compose a satellite block by block, at real scale",
      actions: [{ type: "orbit", at: 0.8, over: 4, dx: 160, dy: -25 }],
    },
    {
      path: "lab?preset=station_100mw&view=satellite",
      seconds: 5,
      caption: "Assemble a 100 MW station from 1,000 docked cells",
      actions: [{ type: "orbit", at: 0.5, over: 4, dx: -200, dy: 30 }],
    },
    {
      path: "lab?preset=constellation_sync&view=globe",
      seconds: 6,
      caption: "200 small satellites: the laser links (red) are the bottleneck",
    },
    {
      path: "lab?view=pareto",
      seconds: 5,
      caption: "NSGA-II searches 19 design variables for the Pareto front",
    },
    {
      path: "",
      start: ".closing",
      seconds: 4,
    },
  ],
};
