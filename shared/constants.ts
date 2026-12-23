/** Distances are metres, durations are seconds unless the name says otherwise. */
export const MIN_SEATS = 5;
export const MAX_SEATS = 10;

export const PHASE_SECONDS = { day: 120, moot: 90, night: 75 } as const;

/** One movement input always covers exactly this much time, on both client and server. */
export const INPUT_DT = 1 / 60;
export const SNAPSHOT_HZ = 15;

export const WALK_SPEED = 3.2;
export const RUN_SPEED = 5;
export const WISP_SPEED = 7;
export const PLAYER_RADIUS = 0.35;
export const EYE_HEIGHT = 1.62;

export const INTERACT_REACH = 2;
export const SNUFF_REACH = 1.6;
export const LAMP_RADIUS = 4.5;
/** A carried lantern protects its holder only. */
export const LANTERN_OIL_SECONDS = 40;
/** Living players receive positions only for people inside this range. */
export const SIGHT_RANGE = 30;
export const VOICE_RANGE = 16;

/** Lamps lit at dusk. One of them burns out at each of these seconds into the night. */
export const NIGHT_LAMPS = 5;
export const LAMP_BURNOUT_SECONDS = [20, 35, 50] as const;
/** A lamp gutters for this long before it burns out. */
export const LAMP_WARNING_SECONDS = 4;
/** A Hollow senses the nearest living Fenfolk inside this range at night. */
export const HUNT_SENSE_RANGE = 6;

/** The moot closes once every living ballot is set and unchanged for this long. */
export const MOOT_SETTLE_SECONDS = 10;
/** After this much of the day, most of the living gathering in the moothouse rings the bell. */
export const GATHER_AFTER_SECONDS = 45;
export const GATHER_BELL_SECONDS = 10;

export const ERRAND_SECONDS = 8;
export const RESIDUE_CARRIED = 2;
export const REJOIN_GRACE_SECONDS = 120;
export const CHAT_MAX = 240;
export const NAME_MAX = 18;

export function hollowCount(seats: number): number {
  if (seats >= 10) return 3;
  return seats >= 7 ? 2 : 1;
}

export function waxGoal(seats: number): number {
  return (seats - hollowCount(seats)) * 3;
}
