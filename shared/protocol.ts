export type PlayerId = string;
export type Side = 'fen' | 'hollow';
export type Phase = 'lobby' | 'day' | 'moot' | 'night' | 'over';
export type Status = 'living' | 'snuffed' | 'banished';
export type PlaceId = 'moothouse' | 'chandlery' | 'smokehouse' | 'reed-loft' | 'peat-kiln' | 'ferry';
export type Residue = 'beeswax' | 'eel-scale' | 'reed-pollen' | 'peat-ash' | 'river-silt';
export type Ballot = PlayerId | 'empty-chair';

/**
 * One INPUT_DT of movement. forward and right are in [-1, 1].
 * Yaw is radians about +Y: 0 faces -Z and positive turns left, as in three.js.
 */
export interface MoveInput {
  seq: number;
  forward: number;
  right: number;
  yaw: number;
  run: boolean;
}

export type ClientMsg =
  /** An empty room creates one; its five-letter code comes back in `welcome`. */
  | { t: 'join'; room: string; name: string; token?: string }
  | { t: 'seats'; count: number }
  | { t: 'start' }
  | { t: 'move'; inputs: MoveInput[] }
  | { t: 'lantern'; on: boolean }
  | { t: 'errand'; active: boolean }
  | { t: 'take-trace'; id: string }
  | { t: 'show-evidence'; id: string }
  | { t: 'snuff'; target: PlayerId }
  | { t: 'flicker'; lamp: string }
  /** Wisps only: kindle a dark lamp or draw from a lit one. */
  | { t: 'breathe'; lamp: string; kind: 'kindle' | 'draw' }
  | { t: 'vote'; ballot: Ballot }
  | { t: 'chat'; text: string }
  | { t: 'rtc'; to: PlayerId; data: unknown }
  | { t: 'again' };

export interface PlayerView {
  id: PlayerId;
  name: string;
  seat: number;
  bot: boolean;
  connected: boolean;
  /** Deaths at night become public at dawn; wisps learn them at once. */
  status: Status;
  /** Null when out of sight, or a wisp hidden from the living. Never infer a death from it. */
  pos: { x: number; z: number; yaw: number; moving: boolean } | null;
  lantern: boolean;
  working: boolean;
  /** Embers this wisp holds. Present only on wisps, and only when the viewer is a wisp too. */
  embers?: number;
  /** Present only once revealed to this viewer: banished, a fellow Hollow, or the round is over. */
  side?: Side;
}

/** Sent from the dawn after the snuffing, and to the living only within SIGHT_RANGE. */
export type TraceView = { id: string; x: number; z: number } & (
  | {
      taken: false;
      residue: Residue;
      /** Direction the culprit left in, same convention as MoveInput.yaw. */
      heading: number;
    }
  /** Someone collected it. The disturbed spot stays until the next dawn and says nothing of who or what. */
  | { taken: true }
);

export interface Evidence {
  id: string;
  residue: Residue;
  heading: number;
  foundAt: PlaceId | 'boardwalk';
  day: number;
}

export interface SelfView {
  id: PlayerId;
  side: Side | null;
  status: Status;
  x: number;
  z: number;
  /** Last input applied by the server, for prediction replay. */
  ackSeq: number;
  oil: number;
  residue: Residue[];
  errand: { place: PlaceId; progress: number; done: boolean } | null;
  evidence: Evidence[];
  canSnuff: PlayerId | null;
  /**
   * Hollow at night only: the nearest living Fenfolk within HUNT_SENSE_RANGE and what stands in the way.
   * Null once the night's snuffing is spent. The interface must not name someone standing in the dark.
   */
  hunt:
    | { target: PlayerId; state: 'ready' | 'far' | 'lantern' | 'lamp' }
    /** Nobody is in range: a rough, occasional direction to the nearest Fenfolk, never who or how far. */
    | { state: 'distant'; heading: number; /** Seconds since this direction was true. */ age: number }
    | null;
  snuffUsed: boolean;
  flickerUsed: boolean;
  /** Wisps only; zero for the living. */
  embers: number;
  breathsLeft: number;
}

export interface View {
  t: 'view';
  tick: number;
  phase: Phase;
  /** Seconds left in the phase; null in the lobby and when over. */
  remaining: number | null;
  /** Set while the phase is about to end early. Cancelled if a ballot changes or people leave the moothouse. */
  closing: { why: 'settled' | 'gathered'; seconds: number } | null;
  /** By day, how many people have worked today at the place the viewer stands in. Hollow errands count too. */
  notches: { place: PlaceId; count: number } | null;
  /** By day once the bell can ring: how many of the living are in the moothouse. */
  gathering: { inside: number; living: number } | null;
  /** Embers over the fen. Always empty for the living until the round is over. */
  embers: { id: string; x: number; z: number }[];
  /** Counts rounds in this room from 1, so a reload keeps the same number. */
  round: number;
  day: number;
  seats: number;
  host: PlayerId;
  /** Updated at dawn only, so a Hollow's empty errand is not exposed at once. */
  wax: number;
  waxGoal: number;
  players: PlayerView[];
  self: SelfView;
  traces: TraceView[];
  litLamps: string[];
  shown: { by: PlayerId; evidence: Evidence }[];
  ballots: Record<PlayerId, Ballot>;
  outcome: { winner: Side; reason: 'hollow-banished' | 'candle-complete' | 'hollow-parity' } | null;
}

export type GameEvent =
  | { kind: 'phase'; phase: Phase; day: number }
  /** `near` is the place closest to the trace, so the living know where to start looking. */
  | { kind: 'dawn'; lost: { id: PlayerId; near: PlaceId }[]; waxAdded: number }
  | { kind: 'verdict'; banished: PlayerId | null; side?: Side }
  | { kind: 'snuffed-you' }
  /** Sent to the culprit alone, never to partners, wisps or Fenfolk. */
  | { kind: 'you-snuffed' }
  | { kind: 'flicker'; lamp: string }
  | { kind: 'errand-done'; place: PlaceId };

export type ServerMsg =
  | { t: 'welcome'; id: PlayerId; room: string; token: string }
  | View
  | { t: 'event'; event: GameEvent }
  /** Wisps also receive what the living say in the moot, as 'moot'. The living never receive 'wisp'. */
  | { t: 'chat'; from: PlayerId; text: string; channel: 'near' | 'moot' | 'wisp' | 'lobby' }
  | { t: 'rtc'; from: PlayerId; data: unknown }
  | { t: 'error'; code: 'no-room' | 'room-full' | 'in-progress' | 'bad-message' | 'not-allowed'; text: string };
