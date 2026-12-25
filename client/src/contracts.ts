import type { Camera, Scene, WebGLRenderer } from 'three';
import type { ClientMsg, ServerMsg, View } from '../../shared/protocol.ts';

export interface Settings {
  sensitivity: number;
  fov: number;
  headBob: boolean;
  reducedFlicker: boolean;
  captions: boolean;
  textScale: number;
  quality: 'low' | 'medium' | 'high';
  master: number;
  voice: number;
  microphone: boolean;
  /** Action name to KeyboardEvent.code. */
  keys: Record<Action, string>;
}

export type Action = 'forward' | 'back' | 'left' | 'right' | 'run' | 'interact' | 'lantern' | 'role' | 'chat' | 'menu';

/** What the crosshair is on. The controller owns it; the interface and audio only read it. */
export type Focus =
  | { kind: 'errand' }
  | { kind: 'trace'; id: string }
  /** A spot someone else has already searched. Nothing to press; the interface explains it. */
  | { kind: 'searched'; id: string }
  | { kind: 'snuff'; target: string }
  /** Wisps: interact flickers it, the lantern key breathes on it (draws if lit, kindles if dark). */
  | { kind: 'lamp'; id: string; lit: boolean }
  | null;

export type Unsubscribe = () => void;

/** On-screen controls. Every call is ignored while the interface is open, and opening it releases them all. */
export interface Pad {
  /** Thumbstick, each axis -1 to 1. Near full tilt runs. Send 0, 0 on release. */
  steer(forward: number, right: number): void;
  /** Camera drag in CSS pixels, scaled by `sensitivity`. */
  turn(dx: number, dy: number): void;
  /** The same as holding, then letting go of, the bound key. */
  press(action: 'interact' | 'lantern'): void;
  release(action: 'interact' | 'lantern'): void;
}

/** The only way modules talk to each other or to the server. */
export interface Game {
  readonly view: View | null;
  readonly focus: Focus;
  readonly settings: Readonly<Settings>;
  /** True while the player controls the camera: the pointer is locked or, on touch, the interface is closed. */
  readonly captured: boolean;
  /** A phone or tablet: on-screen controls and no pointer lock. Fixed for the life of the page. */
  readonly touch: boolean;
  readonly pad: Pad;
  send(msg: ClientMsg): void;
  onMessage(fn: (msg: ServerMsg) => void): Unsubscribe;
  onConnection(fn: (state: 'connecting' | 'open' | 'lost') => void): Unsubscribe;
  updateSettings(patch: Partial<Settings>): void;
  onSettings(fn: (settings: Readonly<Settings>) => void): Unsubscribe;
  /** While true, movement and look input are ignored and the pointer is free. False does not recapture it. */
  setInterfaceOpen(open: boolean): void;
  /** Hands the camera to the player. Resolves false when the browser refuses the pointer lock; always true on touch. */
  capture(): Promise<boolean>;
}

/** Per-frame modules. `dt` is seconds since the last frame, already clamped. */
export interface FrameModule {
  update(dt: number, view: View): void;
  dispose(): void;
}

/** client/src/world/index.ts: village, water, fog, sky, lamps, Great Candle, traces, post-processing. */
export type CreateWorld = (game: Game, scene: Scene, camera: Camera, renderer: WebGLRenderer) => FrameModule & {
  render(dt: number): void;
  resize(width: number, height: number): void;
};

/** client/src/actors/index.ts: other players, wisps, lanterns, the local player's hands. */
export type CreateActors = (game: Game, scene: Scene, camera: Camera) => FrameModule;

/** client/src/ui/index.ts: title, lobby, HUD, moot, chat, settings, captions, ending. Runs before a view exists. */
export type CreateUi = (game: Game, root: HTMLElement) => { dispose(): void };

/** client/src/audio/index.ts: synthesised ambience, effects, music and proximity voice. */
export type CreateAudio = (game: Game, camera: Camera) => FrameModule & {
  /** Call from every user gesture: does nothing while sound runs, and revives it after a phone call or a locked screen. */
  unlock(): Promise<void>;
};
