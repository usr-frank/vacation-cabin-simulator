// Identifiers for the cabin's interactive props. Pure data shared by the ECS,
// the views and the UI.

export const PROP_IDS = [
  'woodpile',
  'stove',
  'coffee',
  'broom',
  'calendar',
  'bed',
  'binder',
  'skillet',
  'rocker',
  'lamp',
  'lantern',
  'radio',
] as const;
export type PropId = (typeof PROP_IDS)[number];
