export const ALL_PARTS = ["hall", "cmg", "wheel", "laser", "battery", "sada", "pump", "dish", "gputray", "astronaut"] as const;
export type PartName = (typeof ALL_PARTS)[number];
