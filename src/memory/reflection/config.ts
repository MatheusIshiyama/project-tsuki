// ? Reflection runs per visibility bucket, after extraction, in the background.
// ? These numbers are a starting mechanism, not measured quality. Calibrate
// ? them against real reflections once the memory bank has volume.

// ? New non-reflection memories since the last reflection pass before an
// ? automatic pass runs.
export const REFLECTION_TRIGGER_THRESHOLD = 10;

// ? A reflection must cite at least this many preference or episode memories
// ? from its own visibility bucket. Facts are read context, never evidence.
export const REFLECTION_MIN_EVIDENCE = 3;

// ? Caps on what one bucket sends to the model, newest first.
export const REFLECTION_MAX_EVIDENCE = 40;
export const REFLECTION_MAX_FACTS = 20;
export const REFLECTION_MAX_EXISTING_REFLECTIONS = 20;

// ? Most add or update operations accepted from one bucket in one pass.
export const REFLECTION_MAX_OPERATIONS = 3;
