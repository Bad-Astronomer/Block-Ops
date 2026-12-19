import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  SAFFRON,
  MUDLINE,
  MAPS,
  mapAt,
  mapById,
  COMBAT,
  ATTACHMENTS,
  SLOT,
  SLOT_COUNT,
  copyNades,
  WEAPONS,
  initPhysics,
  GRENADES,
  eyeOf,
  throwStart,
  blastShare,
  type BoomMsg,
  type GrenadeDef,
  type GrenadeIds,
  type GrenadeArea,
  type FlashMsg,
  type KillcamMsg,
  type MigrateMsg,
  mapVariantId,
  type RosterEntry,
  flashBlind,
  FLASH_BLIND,
  sanitizeAttachments,
  modsFor,
  modsFrom,
  sameMods,
  type WeaponMods,
  type AttSlot,
  PLAYER,
  TICK_DT,
  applyTuning,
  encodeInput,
  punchRad,
  speedMulOf,
  type AckMsg,
  type DamageMsg,
  type DeathMsg,
  type HitMsg,
  type SpecStateMsg,
  SPEC_F,
  FIRE_MODES,
  type LoadoutIds,
  type AttachmentSet,
  type MatchMsg,
  type MapDef,
  type MoveInput,
  type ShotMsg,
  type SnapshotMsg,
  type SpawnMsg,
  type WeaponInput,
  applyDowned, applyMounted, mgClampAim, MG, NOT_WIRE, throughMapWire, DEEP_MUD, applyMud, inDeepMud, SHELL_WHISTLE, BUY_HOLD, ZOMBIES_NADES, AIRDROP,
  BOT_WORDS, CHEAT_GUNS, KICKED_CODE, SPEED_RANGE, commandsFor, findCommand, findGun, noCheats, parseCommand, type CheatFlags, type LoadoutIds as Ids } from '@blockops/shared';

const NO_HIDDEN_NADES: readonly string[] = [];
import { Input } from '../input/Input.ts';
import { Renderer } from '../render/Renderer.ts';
import { buildMapMeshes, preloadMapAssets } from '../render/MapBuilder.ts';
import { preloadWeaponFiles } from '../render/WeaponModels.ts';
import { preloadAcoustics } from '../audio/Acoustics.ts';
import { preloadZombieVoices } from '../audio/ZombieVoice.ts';
import { runJobs, type Job, type Progress } from '../assets/Preload.ts';
import { createSky } from '../render/Sky.ts';
import { StormFx } from '../render/Storm.ts';
import { Acoustics } from '../audio/Acoustics.ts';
import { MenuMusic } from '../audio/MenuMusic.ts';
import { Viewmodel } from '../render/Viewmodel.ts';
import { Finale } from './Finale.ts';
import { FIN_QUIET, FIN_BOSS, FIN_PHONE, FIN_WON, FINALE, GENERATOR, MAJOR_P2, zombiesMapDef, type ZResults } from '@blockops/shared';
/** After the Major's scream, this long (s) of nothing before his theme hits. */
const BOSS_MUSIC_PAUSE = 0.6;
import { FirstPersonArms } from '../render/character/FirstPersonArms.ts';
import { defaultSkinTexture } from '../render/character/DefaultSkins.ts';
import { OPTIC_BODY_LAYER, captureScene, lensActive } from '../render/Optics.ts';
import { Effects } from '../render/Effects.ts';
import { Beams } from '../render/Beams.ts';
import type { ReticleChoice } from '../render/Reticles.ts';
import { MAX_LIGHTS, clearFlashlights, enableFlashlights, pointLights, setFlashlight } from '../render/Flashlights.ts';
import { smokeLighting } from '../render/AreaFx.ts';
import { WEAPON_MATERIAL } from '../render/WeaponModels.ts';
import { Sfx, stepKindOf } from '../audio/Sfx.ts';
import { ATT_BIT, Hud, type ChatSuggest } from '../ui/Hud.ts';
import { headUrl } from '../ui/HudIcons.ts';
import type { ResultsData } from '../ui/ResultsTablet.ts';
import type { BoardData, BoardRow } from '../ui/Scoreboard.ts';
import type { PracticeInfo } from '../ui/LoadoutPanel.ts';
import { Announcer } from '../ui/Announcer.ts';
import type { Settings } from '../ui/settings.ts';
import type { NetSession } from '../net/Net.ts';
import { RemotePlayers } from '../net/RemotePlayers.ts';
import { Physics } from './Physics.ts';
import { Player, type PendingInput } from './Player.ts';
import { Weapon } from './Weapon.ts';
import { Targets } from './Targets.ts';
import { ClientGrenades } from './Grenades.ts';
import { ZombiesClient } from './ZombiesClient.ts';
import { ZombiesHud } from '../ui/ZombiesHud.ts';
import { GASSER_CLOUD, gasFx } from '../render/GasFx.ts';
import { ZombiesWorld } from './ZombiesWorld.ts';
import { ShellArcs } from './ShellArcs.ts';
import { skinStore } from '../net/Skins.ts';
import { ATT_VISUALS, RAIL_PAIRS, modelFilesFor, visualFor, type WeaponVisual } from './WeaponCatalog.ts';

const MAX_PITCH = Math.PI / 2 - 0.01;
/** Flashlights also light other players and the practice dummies (and whatever they hold). */
const FL_CHARACTERS = { deep: true, clone: [WEAPON_MATERIAL] };
/**
 * Largest shadow box half-size (m). Maps wider than this get a box that follows the camera, so shadow texels stay
 * small (the PCF filter's noise shows up as dither when they are stretched over a whole big map).
 */
const SHADOW_R = 40;
const SUN_DIST = 60;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
/** Radians per mouse count at sensitivity 1.0 (≈ CS:GO/Valorant-ish scale). */
const MOUSE_RAD = 0.0011;
const MAX_PENDING = 180; // 3 s of unacked inputs before we stop recording

/** Zombies fog distance (m) in a trench and with your eyes above ground. */
const ZFOG_TRENCH = 30, ZFOG_SURFACE = 20;
const NEUTRAL: Omit<MoveInput, 'yaw'> = { forward: 0, right: 0, jump: false, crouch: false, sprint: false, ads: false };

/** Per-match state. Practice = local targets; online = server-authoritative with prediction. */
interface Session {
  kind: 'practice' | 'online';
  physics: Physics;
  player: Player;
  weapon: Weapon;
  targets: Targets | null;
  net: NetSession | null;
  remotes: RemotePlayers | null;
  pending: PendingInput[];
  seq: number;
  /** Online combat state (practice: always alive, 100 HP). */
  alive: boolean;
  hp: number;
  /** `t`: when (performance.now ms). */
  death: { killer: number; at: THREE.Vector3; respawnAt: number; t: number } | null;
  lastKiller: number;
  kills: { t: number }[];
  /** Health per player (room setting; practice 100). */
  maxHp: number;
  /** For "loadout changes apply right away just after spawning" (CS buy time, mirrored on the server). */
  spawnedAt: number;
  firedSinceSpawn: boolean;
  /** Grenades (practice: local authority; online: the server's + your own throw's instant copy). */
  nades: ClientGrenades;
}

/** Bodies that clear smoke around them (just you; the buffer allows more). */
/** Behind the main menu, always: Mudline at night in its thunderstorm (owner 2026-12-13). */
const MENU_MAP = mapAt(MUDLINE, 'night', 'rain');
/** World speed during the end-of-match finale. */
const FINALE_SLOWMO = 0.25;
/** How much harder the finale bursts are than a normal death (cube count, speed). */
const FINALE_BURST = 1.9;
const MAX_BODIES = 4;

/** Shot sound family of a weapon id. */
/** Loadout changes apply immediately within this window after spawning, if you haven't fired (server: LOADOUT_GRACE_TICKS). */
const LOADOUT_GRACE_MS = 10_000;
/**
 * Spectating (docs/design/SPECTATOR.md): the bodycam over the right shoulder of whoever you watch (owner, 2026-12-17:
 * third person, "an angle like bodycam"). Metres behind their eyes / to their right / above; how fast the view follows
 * their aim (1/s); how long Zombies shows your death card before it switches to a teammate (ms).
 */
const SPEC_CAM = { back: 2.1, side: 0.85, up: 0.32, follow: 14, afterDeath: 2500 };
/** Your arms on a machine gun, in the world camera (1 = the character's own arms; the viewmodel uses 0.5). Owner,
 * 2026-12-17, from screenshots: at 0.75 the fists hid the gun's back end. */
const MG_ARM_SCALE = 0.55;
/** Muzzle flash and molotov light colours. */
const MUZZLE_COLOR = 0xffb867;
const FIRE_COLOR = 0xff7a26;
/**
 * Smoke's brightness on a map with no light near it: from the map's sky light (ambient + sun/moon), relative to a
 * bright day map (Saffron by day = 1, so day smoke keeps its bright grey). Night maps come out dark.
 */
const HTML_ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escHtml = (t: string) => t.replace(/[&<>"']/g, (c) => HTML_ESC[c]!);

function smokeBaseOf(map: MapDef): number {
  const lum = (hex: number) => {
    const c = new THREE.Color(hex);
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  };
  const light = (m: { ambient: MapDef['ambient']; sun: MapDef['sun'] }) => m.ambient.intensity * lum(m.ambient.sky) + m.sun.intensity * lum(m.sun.color) * 0.45;
  return Math.max(0.09, Math.min(1, light(map) / light(SAFFRON)));
}

/**
 * Game shell: renderer, scene, input, HUD, audio live for the whole page;
 * a Session (practice or online) is created per match.
 * Loop: fixed 60 Hz simulation + render every animation frame with interpolation.
 */
/** The match's server quiet this long (ms): CONNECTION LOST goes up. Snapshots come many times a second. */
const NET_QUIET_MS = 2500;
/** …and this long: give up, leave the room, back to the menu. */
const NET_GIVE_UP_MS = 15000;

export class Game {
  readonly input: Input;
  readonly renderer: Renderer;
  readonly sfx = new Sfx();
  /** The current map's baked sound map (reverb, loudness of tight spaces): docs/design/ACOUSTICS.md. */
  private acoustics = new Acoustics();
  /** Results-screen music (original 8-bit pieces in audio/MenuMusic.ts): a fanfare or a lament, then a quiet loop. */
  private victoryMusic = new MenuMusic(() => this.sfx.musicOut(), 'victory');
  private defeatMusic = new MenuMusic(() => this.sfx.musicOut(), 'defeat');
  /** Zombies: the Major's fight (from the crater shaking until the helicopter takes off). */
  private bossMusic = new MenuMusic(() => this.sfx.musicOut(), 'boss');
  private occRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  readonly hud = new Hud();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(90, 1, 0.05, 400);
  private sky: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  /** Lit lamps of the current map (night): real point lights for players, plus a flat list for lighting the gun. */
  private lamps: { x: number; y: number; z: number; range: number; r: number; g: number; b: number }[] = [];
  private readonly vmSky = new THREE.Color();
  private readonly vmGround = new THREE.Color();
  private readonly vmKey = new THREE.Color();
  private readonly vmSkyBase = new THREE.Color();
  private shadowFollow = false;
  private readonly sunDir = new THREE.Vector3();
  private readonly sunX = new THREE.Vector3();
  private readonly sunY = new THREE.Vector3();
  private effects = new Effects();
  /** Zombies test mode: the server's horde, drawn (online sessions). */
  private zombies: ZombiesClient | null = null;
  /** The current map's baked light, storm map, props and sound map are in (setMap). */
  private mapReady: Promise<void> = Promise.resolve();
  /** The gun in your hands is built (selectSlot). */
  private vmReady: Promise<void> = Promise.resolve();
  /** Zombies HUD (wave, points, break); switches itself on when the room sends Zombies state. */
  private zhud = new ZombiesHud();
  /** Zombies map pieces (gates, wall-buys); made when the room first sends Zombies state. */
  private zworld: ZombiesWorld | null = null;
  /** The finale's pieces (second generator, field telephone, helicopter). */
  private zfinale: Finale | null = null;
  private heliSound: { move(x: number, y: number, z: number): void; stop(): void } | null = null;
  /** The two generators' hum while they run (owner, 2026-12-19). */
  private genHums: ({ stop(): void } | null)[] = [null, null];
  private spotFrom = new THREE.Vector3();
  private spotDir = new THREE.Vector3();
  private doorFrom = new THREE.Vector3();
  /** Zombies: shells arcing in and the far-off front flashing. */
  private shellArcs: ShellArcs | null = null;
  private mapMid = new THREE.Vector3();
  /** You're down (Zombies): crawl, pistol only (the server applies the same). */
  private zDowned = false;
  /** Seconds of gas-blurred view left (a Gasser's cloud). */
  private zGas = 0;
  private zDownedIds: number[] = [];
  /** The map's own fog, put back when you leave a Zombies room. */
  private zFogBase: { near: number; far: number } | null = null;
  /** Standing in deep mud (Zombies): slowed, and drawn sunk in a little. */
  private inMud = false;
  private mudSink = 0;

  /**
   * Zombies: ground fog (owner, round 4). Thicker than the map's, and thickest once your eyes are above ground, so
   * long shots from the surface are hard and you can't see to the end of a trench. Blends as you climb out.
   */
  private zMarks = Array.from({ length: 16 }, () => ({ x: 0, y: 0, n: 0, kind: 'breach', label: '', edge: false, ang: 0 }));
  private zGateMarks = Array.from({ length: 12 }, () => ({ x: 0, y: 0, z: 0, open: false }));
  private zMgMarks = Array.from({ length: 3 }, () => ({ x: 0, y: 0, z: 0, ready: false }));
  /** The machine gun you're on (−1: none), this frame. */
  private onMg = -1;
  /** Your arms on a machine gun (world camera) and its grips this frame. */
  private readonly mgArms = new FirstPersonArms(defaultSkinTexture('swat'));
  private readonly mgGripL = new THREE.Vector3();
  private readonly mgGripR = new THREE.Vector3();
  /** The last 'zmg' (it can come before the Zombies world is built). */
  private lastZMg: number[] | null = null;
  private mgMuzzle = new THREE.Vector3();
  private mgEnd = new THREE.Vector3();
  private mgDir = new THREE.Vector3();
  private mgNormal = new THREE.Vector3();
  /** Holding E for a buy: on what (the prompt's text) and for how long (s). */
  private zHoldKey = '';
  private zHoldT = 0;
  private zHoldLatch = false;
  private zMarkPos = new THREE.Vector3();
  private zMarkCam = new THREE.Vector3();
  /**
   * An objective's marker at world point `p` (owner, 2026-12-18: always on screen): over it when you can see it, else
   * pinned to the edge of the screen on the side it's on, an arrow pointing the way (behind you: the bottom edge).
   * Fills in m's x, y, edge and ang (the arrow's angle on screen, radians, 0 = right, y down).
   */
  private markAt(m: { x: number; y: number; edge: boolean; ang: number }, p: THREE.Vector3) {
    const cam = this.camera;
    const v = this.zMarkCam.copy(p).applyMatrix4(cam.matrixWorldInverse); // camera space: x right, y up, looking down −z
    p.project(cam);
    const W = innerWidth, H = innerHeight;
    if (v.z < 0 && Math.abs(p.x) <= 0.92 && Math.abs(p.y) <= 0.88) {
      m.x = (p.x * 0.5 + 0.5) * W;
      m.y = (-p.y * 0.5 + 0.5) * H;
      m.edge = false;
      return;
    }
    // Off screen: the way to it from the middle of the screen (in front: where it projects; behind: its side and height,
    // turned down so "behind you" reads as the bottom edge).
    let dx: number, dy: number;
    if (v.z < 0) { dx = p.x * W; dy = -p.y * H; }
    else { dx = v.x; dy = -v.y; if (Math.abs(dx) < 1e-3 && dy < 1e-3) dy = 1; if (dy < Math.abs(dx) * 0.35) dy = Math.abs(dx) * 0.35; }
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const hx = W / 2 - 80, hy = H / 2 - 56; // (room for the marker itself)
    const t = Math.min(Math.abs(dx) > 1e-4 ? hx / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-4 ? hy / Math.abs(dy) : Infinity);
    m.x = W / 2 + dx * t;
    m.y = H / 2 + dy * t;
    m.edge = true;
    m.ang = Math.atan2(dy, dx);
  }
  /** Damaged barricades near you (20 m), open ones further (40 m), as HUD markers over them. */
  private breachMarks() {
    const w = this.zworld;
    if (!w) return;
    const planks = w.breachPlanks;
    let count = 0;
    const cam = this.camera;
    for (const m of this.zMarks) m.edge = false;
    // After the telephone the barricades, gates and machine guns are no use any more (owner, 2026-12-19): no markers.
    const done = (this.zfinale?.stage ?? 0) >= FIN_QUIET;
    w.layout.breaches.forEach((br, b) => {
      const n = planks[b] ?? 5;
      if (done) return;
      if (n >= 5 || count >= this.zMarks.length) return;
      if (w.fogState === 2 && br.z > 0) return; // the south is sealed: its barricades are nothing to you now
      const p = this.zMarkPos.set(br.x, br.y + 1.55, br.z);
      if (cam.position.distanceTo(p) > (n === 0 ? 40 : 20)) return;
      p.project(cam);
      if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) return;
      const m = this.zMarks[count++]!;
      m.x = (p.x * 0.5 + 0.5) * innerWidth;
      m.y = (-p.y * 0.5 + 0.5) * innerHeight;
      m.n = n;
      m.kind = 'breach';
      m.label = '';
    });
    // Exit gates you've set: shut, or open (the horde can walk in).
    const ng = done ? 0 : w.gateMarks(this.zGateMarks);
    for (let k = 0; k < ng && count < this.zMarks.length; k++) {
      const gm = this.zGateMarks[k]!;
      const p = this.zMarkPos.set(gm.x, gm.y, gm.z);
      if (cam.position.distanceTo(p) > 40) continue;
      p.project(cam);
      if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) continue;
      const m = this.zMarks[count++]!;
      m.x = (p.x * 0.5 + 0.5) * innerWidth;
      m.y = (-p.y * 0.5 + 0.5) * innerHeight;
      m.n = 0;
      m.kind = gm.open ? 'gate-open' : 'gate-shut';
      m.label = '';
    }
    // Teammates who are down (owner, 2026-12-16): a red skull over them, their name and how far, from anywhere.
    const net = this.s?.net;
    for (const id of this.zDownedIds) {
      if (!net || id === net.myId || count >= this.zMarks.length) continue;
      const pos = this.s?.remotes?.positionOf(id);
      if (!pos) continue;
      const p = this.zMarkPos.set(pos.x, pos.y + 1.3, pos.z);
      const d = cam.position.distanceTo(p);
      const m = this.zMarks[count++]!;
      this.markAt(m, p);
      m.n = 0;
      m.kind = 'down';
      m.label = `${(net.roster.get(id)?.name ?? 'DOWN').toUpperCase()} ${Math.round(d)} m`;
    }
    // The Crossing: while the gas comes, the bunker's north door is where to go (owner, 2026-12-16).
    const cm = w.crossingMark;
    if (cm && cam.position.z > cm.z && count < this.zMarks.length) {
      const p = this.zMarkPos.set(cm.x, cm.y, cm.z);
      const d = cam.position.distanceTo(p);
      const m = this.zMarks[count++]!;
      this.markAt(m, p);
      m.n = 5;
      m.kind = 'way';
      m.label = `NORTH ${Math.round(d)} m`;
    }
    // The generator, once it can be started: a point of interest from anywhere (owner, 2026-12-16).
    const gm = w.generatorMark;
    if (gm && count < this.zMarks.length) {
      const p = this.zMarkPos.set(gm.x, gm.y, gm.z);
      const d = cam.position.distanceTo(p);
      const m = this.zMarks[count++]!;
      this.markAt(m, p);
      m.n = 5;
      m.kind = 'power';
      m.label = `${Math.round(d)} m`;
    }
    // The finale's objective: the generator, the telephone, the crater, the helicopter.
    const fm = this.zfinale?.mark();
    if (fm && count < this.zMarks.length) {
      const p = this.zMarkPos.set(fm.x, fm.y, fm.z);
      const d = cam.position.distanceTo(p);
      const m = this.zMarks[count++]!;
      this.markAt(m, p);
      m.n = 5;
      m.kind = fm.label === 'GENERATOR' || fm.label === 'TELEPHONE' ? 'power' : 'way';
      m.label = `${fm.label} ${Math.round(d)} m`;
    }
    // The north's machine guns nobody's on (owner, 2026-12-16): broken (to fix) or ready, within 35 m.
    const nm = done ? 0 : w.mgMarks(this.zMgMarks);
    for (let k = 0; k < nm && count < this.zMarks.length; k++) {
      const mm = this.zMgMarks[k]!;
      const p = this.zMarkPos.set(mm.x, mm.y, mm.z);
      const d = cam.position.distanceTo(p);
      if (d > 35 || d < 2) continue;
      p.project(cam);
      if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) continue;
      const m = this.zMarks[count++]!;
      m.x = (p.x * 0.5 + 0.5) * innerWidth;
      m.y = (-p.y * 0.5 + 0.5) * innerHeight;
      m.n = 5;
      m.kind = 'mg';
      m.label = mm.ready ? 'MG' : 'MG BROKEN';
    }
    // The airdrop crate once it's down: where it is and how far.
    const a = w.airdropAt;
    if (a && count < this.zMarks.length) {
      const p = this.zMarkPos.set(a.x, a.y + 1.6, a.z);
      const d = cam.position.distanceTo(p);
      const m = this.zMarks[count++]!;
      this.markAt(m, p);
      m.n = 5;
      m.kind = a.heli ? 'ammo' : 'supplies';
      m.label = `${Math.round(d)} m`;
    }
    this.zhud.setBreachMarks(this.zMarks, count);
  }

  private zombieFog() {
    const fog = this.scene.fog as THREE.Fog;
    this.zFogBase ??= { near: fog.near, far: fog.far };
    const up = THREE.MathUtils.clamp((this.camera.position.y + 0.4) / 1.2, 0, 1); // trench eye ~ -0.4, surface ~ 1.6
    fog.near = Math.min(this.zFogBase.near, THREE.MathUtils.lerp(3, 1.5, up));
    fog.far = Math.min(this.zFogBase.far, THREE.MathUtils.lerp(ZFOG_TRENCH, ZFOG_SURFACE, up));
  }
  private viewmodel: Viewmodel;
  private scoped = false;
  /** Loadout slot the player wants (0 = primary, 1 = secondary, 2 = melee). */
  private wantSlot = 0;
  /** Z = toggle aim (trackpad players can't hold right-click). Cleared on weapon switch, death, pause. */
  private aimToggle = false;
  /** Rail device (laser / flashlight) on — T toggles; starts on. Sent with every input (others see it; the laser's
   *  hip-fire bonus only counts while it's on). */
  private railOn = true;
  /** Skin texture whose head is on the health bar (redrawn when it changes). */
  private hudHeadTex: THREE.Texture | null = null;
  /** Kill feed / event log / streak banners / killcam card. */
  private announcer!: Announcer;
  /** When each player respawns (performance.now ms), from 'death' messages: team heads' countdowns. */
  private respawnAt = new Map<number, number>();
  private teamHeadsKey = '';
  private teamHeadsSkins = -1;
  /** Per-frame head-state pass (bound once; no closure per frame). */
  private headPass: { s: Session | null; now: number } = { s: null, now: 0 };
  private readonly updateHead = (r: RosterEntry) => {
    const s = this.headPass.s!;
    const net = s.net!;
    const me = r.id === net.myId;
    const dead = me ? !s.alive : (s.remotes?.isDead(r.id) ?? false);
    const mate = r.team === (net.roster.get(net.myId)?.team ?? 0);
    const at = this.respawnAt.get(r.id) ?? 0;
    this.hud.setHeadState(r.id, dead, mate ? (at - this.headPass.now) / 1000 : -1);
  };
  /** This match: who killed you (killer id → times) and whom you killed (victim id → times), for the results tablet. */
  private killedBy = new Map<number, number>();
  private killedWho = new Map<number, number>();
  /** Id of the map being played online (map vote: which card is the current one). */
  private mapId = 'saffron';
  private finaleAt = new THREE.Vector3();
  /** World time scale (1 = normal; the end-of-match finale slows it). */
  private timeScale = 1;
  /**
   * End-of-match finale (owner 2026-12-13): time slows, the losing team explodes one by one (nearest first), then the
   * results tablet. `due` = real-time ms per explosion; `show` = when the tablet comes up.
   */
  private finale: { s: Session; t: number; queue: { id: number; at: number }[]; show: number; data: ResultsData; me: boolean } | null = null;

  private boardT = 0;
  /** Practice session counters (MATCH tab): bullets fired, bullets that hit a dummy, of those in the head. */
  private prac = { shots: 0, hits: 0, heads: 0, t0: 0 };

  /** Practice: what the MATCH tab shows instead of a scoreboard. Null outside practice. */
  practiceInfo(): PracticeInfo | null {
    const s = this.s;
    if (!s || s.kind !== 'practice') return null;
    return {
      map: this.map.name,
      variant: mapVariantId(this.mapId, this.map.time ?? 'day', this.map.weather ?? 'clear'),
      targets: this.score,
      shots: this.prac.shots,
      hits: this.prac.hits,
      heads: this.prac.heads,
      seconds: (performance.now() - this.prac.t0) / 1000,
      loadout: [this.settings.loadout[0], this.settings.loadout[1]],
    };
  }

  /** The live scoreboard (Tab tablet, MATCH tab): everyone's K / D / A, HS %, ping, who's dead. Null outside a match. */
  scoreboard(): BoardData | null {
    const s = this.s;
    const net = s?.net;
    if (!s || !net) return null;
    const myTeam = this.viewTeam(s);
    const m = net.match;
    const zombies = net.lastZHud !== null; // (the horde client exists in every online game; only Zombies sends 'zhud')
    const wave = net.lastZHud?.[0] ?? 0;
    const rows: BoardRow[] = [];
    const watching: string[] = [];
    for (const r of net.roster.values()) {
      if (r.spec) {
        watching.push(r.name); // spectators: a line under the teams, not a row in one
        continue;
      }
      rows.push({
        id: r.id, name: r.name, team: r.team, kills: r.kills, deaths: r.deaths, assists: r.assists, hs: r.hs ?? 0,
        head: headUrl(skinStore.look(r.id, r.team).tex), bot: r.bot,
        dead: r.id === net.myId ? !s.alive : (s.remotes?.isDead(r.id) ?? false),
        ping: r.id === net.myId ? Math.round(net.pingMs) : (net.pings.get(r.id) ?? -1),
        points: zombies ? (r.id === net.myId ? this.zhud.pointsNow : net.zPoints.get(r.id) ?? 0) : undefined,
        ready: zombies && (net.lastZHud?.indexOf(r.id, 6) ?? -1) >= 0,
      });
    }
    const secs = Math.ceil(net.remaining);
    return {
      zombies,
      mode: zombies ? 'ZOMBIES' : 'TEAM DEATHMATCH',
      map: this.map.name,
      myId: net.myId,
      myTeam,
      scores: !zombies && m ? m.scores : null,
      clock: zombies ? (wave ? `WAVE ${wave}` : 'GET READY') : m?.phase === 'results' ? 'END' : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`,
      goal: zombies ? `${rows.length} IN THE SQUAD` : m ? `FIRST TO ${m.killLimit}` : '',
      rows,
      cheats: m?.cheats ? (m.cheatsHost ? 'host' : 'all') : undefined,
      watching,
    };
  }

  /** Results screen up (between matches)? main.ts frees the mouse for it and keeps the Esc tablet away. */
  get inResults(): boolean {
    return this.matchPhase === 'results';
  }
  /** Called when the results phase starts (true) / the next match starts (false). */
  onResultsPhase: (on: boolean) => void = () => {};
  /** The map vote moved the room: main.ts rejoins the same code on the new map. */
  onMigrate: (m: MigrateMsg & { team: number; wasHost: boolean; spec?: boolean }) => void = () => {};
  /** Killcam numbers from the server, waiting for the 'death' that follows. */
  private killcamNums: KillcamMsg | null = null;
  private beams = new Beams();
  private railRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
  private railFrom = new THREE.Vector3();
  private railTo = new THREE.Vector3();
  private railFwd = new THREE.Vector3();
  private railNdc = new THREE.Vector3();
  private railDir = new THREE.Vector3();
  private railNormal = new THREE.Vector3();
  private aimToggleSlot = -1;
  /** Previous slot, for Q (last weapon). */
  private lastSlot = SLOT.melee as number;
  private tmpFwd = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private lastPredictedHit = 0;
  private lastRemoteShot = new Map<number, number>();
  private matchPhase: MatchMsg['phase'] | null = null;
  private killcamYaw = 0;
  private killcamPitch = 0;
  /** Spectating: the player followed (0 = nobody), the one the server was told about, the bodycam's smoothed aim. */
  private specId = 0;
  private specSent = -1;
  private specOn = false;
  /** Jump straight to the target's aim (just switched) instead of turning to it. */
  private specSnap = true;
  private specYaw = 0;
  private specPitch = 0;
  /** Seconds until the next look for someone to watch, while there's nobody. */
  private specRetry = 0;
  private specPose = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, crouched: false };
  private specRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private specIds: number[] = [];
  /** First person (owner, 2026-12-17: through their eyes, with their gun, ammo and health) or the bodycam; Space. */
  private specFp = true;
  private specSentFp = false;
  /** First person: the watched player's states (60 Hz, 'specst'), drawn on the same clock as everyone else. */
  private specBuf: SpecStateMsg[] = [];
  /** Their weapon, mirrored from those states: the HUD and the gun on screen read it exactly like your own. */
  private specMirror: Weapon | null = null;
  /** While watching in first person: your own weapon, slot and rail switch, put back afterwards. */
  private specOwn: { weapon: Weapon; wantSlot: number; railOn: boolean } | null = null;
  /** The watched player's attachments (their optic, not your saved loadout's). */
  private specAtt: [AttachmentSet, AttachmentSet] | null = null;
  private specKitKey = '';
  private specSwing = false;
  private specCook = false;
  private specHp = -1;
  private specCrouch = 0;
  /** The watched player's slot last put on screen (-1: none yet). */
  private specSlot = -1;
  /** This frame's interpolated view of the watched player. */
  private specView = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ads: 0, punchPitch: 0, punchYaw: 0 };
  /** Saffron by day until a match picks a map: it is also the scene behind the main menu on boot. */
  private map: MapDef = SAFFRON; // replaced by MENU_MAP at the end of the constructor
  private storm: StormFx | null = null;
  /** Storm audio plays only in a match that isn't paused (owner: no rain in the menu). */
  private stormAudible = false;
  private rainExposure = 1;
  /** How bright smoke is on this map with no light nearby: 1 on a bright day map, far less at night. */
  private smokeBase = 1;
  private readonly tmpLight = new THREE.Color();
  private readonly tmpLight2 = new THREE.Color();
  private vmLifted = false;
  private hemi: THREE.HemisphereLight | null = null;
  private s: Session | null = null;

  private acc = 0;
  private lastTime = performance.now();
  private paused = true;
  private score = 0;
  private stepDist = 0;
  private landDip = 0;
  private camRoll = 0;
  /** Explosion screen shake (radians of jitter), decays quickly. */
  private shake = 0;
  /** Flashbang: seconds of white-out left. */
  private blind = 0;
  /** After a throw: when to switch back to the previous weapon (performance.now ms; 0 = none). */
  private switchBackAt = 0;
  private nadeStart = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private bodyBuf = new Float32Array(MAX_BODIES * 3);
  private bodyN = 0;
  private pushBody = (x: number, y: number, z: number) => {
    if (this.bodyN >= MAX_BODIES) return;
    const i = this.bodyN++ * 3;
    this.bodyBuf[i] = x;
    this.bodyBuf[i + 1] = y;
    this.bodyBuf[i + 2] = z;
  };
  private boomPos = new THREE.Vector3();
  private punch = 0;
  private fovCurrent = 90;
  private showStats = false;
  private menuOrbit = 0;
  private stats = { frames: 0, accTime: 0, fps: 0, frameMs: 0, simMs: 0, worst: 0, worstShown: 0, lastErr: 0 };
  private tmpEye = new THREE.Vector3();

  /** DEV: tuning overrides changed (server broadcast or reset on leave), for the F4 panel. */
  onTuning: (overrides: Record<string, number>) => void = () => {};
  /** Your look for the first-person arms (set by main.ts; returns the same object until something changes). */
  armsLook: () => { tex: THREE.Texture; slim: boolean } | null = () => null;

  private netWatch = 0;
  private netLostEl: HTMLElement | null = null;

  /**
   * The match's connection watchdog (owner, 2026-12-19: a dead connection left the game half there, frozen players
   * and missing pieces). The server talks many times a second; quiet for NET_QUIET_MS (or the socket dropped while the
   * SDK tries to get back in) puts CONNECTION LOST over the game, and NET_GIVE_UP_MS of it leaves the room, back to
   * the menu with a line saying why.
   */
  private watchConnection(s: Session, net: NetSession) {
    window.clearInterval(this.netWatch);
    this.netWatch = window.setInterval(() => {
      if (this.s !== s || net.closed) return this.netLost(null);
      const quiet = net.silentMs;
      if (!net.dropped && quiet < NET_QUIET_MS) return this.netLost(null);
      if (quiet >= NET_GIVE_UP_MS && !document.hidden) {
        void this.leave(); // (leaves the room too, which stops the SDK's retries)
        this.onDisconnected('Lost the connection to the game server.');
        return;
      }
      this.netLost(Math.max(0, Math.ceil((NET_GIVE_UP_MS - quiet) / 1000)));
    }, 250);
  }

  /** CONNECTION LOST over the game, with the seconds until it gives up; null hides it (and stops the watchdog). */
  private netLost(secs: number | null) {
    if (secs === null) {
      if (!this.s) window.clearInterval(this.netWatch);
      if (this.netLostEl) this.netLostEl.hidden = true;
      return;
    }
    let el = this.netLostEl;
    if (!el) {
      el = this.netLostEl = document.createElement('div');
      el.id = 'net-lost';
      el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="bars" d="M4 20v-3M9 20v-7M14 20v-3"/><path class="x" d="M15 5l6 6M21 5l-6 6"/></svg><b>CONNECTION LOST<i>.</i><i>.</i><i>.</i></b><span></span>`;
      document.body.append(el);
    }
    el.hidden = false;
    const line = `Reconnecting. Returning to the menu in ${secs}s`;
    const span = el.querySelector('span')!;
    if (span.textContent !== line) span.textContent = line;
  }

  /** Called when an online session ends unexpectedly (server closed / kicked). */
  onDisconnected: (reason: string) => void = () => {};

  constructor(
    canvas: HTMLCanvasElement,
    public settings: Settings,
  ) {
    this.input = new Input(canvas);
    this.renderer = new Renderer(canvas);
    const map = this.map;
    this.hud.minimap?.setMap(map);

    this.scene.fog = new THREE.Fog(map.fog.color, map.fog.near, map.fog.far);
    this.sky = createSky(map);
    this.scene.add(this.sky);
    this.scene.add(new THREE.HemisphereLight(map.ambient.sky, map.ambient.ground, map.ambient.intensity));
    const sunDir = new THREE.Vector3(...map.sun.dir).normalize();
    this.sun = new THREE.DirectionalLight(map.sun.color, map.sun.intensity);
    this.sun.position.copy(sunDir).multiplyScalar(60);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    const r = this.fitShadowBox(map);
    sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 1; sc.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.renderer.onShadowConfig = (_on, size) => {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    };

    smokeLighting.at = (x, y, z, out) => this.smokeLightAt(x, y, z, out);
    this.sfx.envAt = (x, y, z, out) => this.acoustics.sample(x, y, z, out);
    this.sfx.occludedAt = (x, y, z) => this.soundOccluded(x, y, z);
    this.scene.add(this.effects.group);
    this.scene.add(this.beams.group);
    this.viewmodel = new Viewmodel(sunDir);
    this.vmReady = this.viewmodel.setWeapon(visualFor('kv47'));
    this.scene.add(this.camera);
    // Your arms on a machine gun (the viewmodel is hidden then): on the world camera, fists on its grips.
    this.mgArms.setScale(MG_ARM_SCALE);
    this.camera.add(this.mgArms.mesh);
    // The menu backdrop: stormy Mudline (owner). setMap builds its meshes, lamps, acoustics and the storm.
    this.setMap(MENU_MAP);

    this.applySettings(settings);
    window.addEventListener('resize', () => this.onResize());
    this.onResize();
  }

  get inMatch() {
    return this.s !== null;
  }

  /** In a Zombies game (its map pieces are up). */
  get inZombies() {
    return this.s !== null && this.zworld !== null;
  }

  get session(): NetSession | null {
    return this.s?.net ?? null;
  }

  applySettings(s: Settings) {
    this.settings = s;
    this.renderer.setQuality(s.quality);
    this.sfx.setVolume(s.volume);
    this.victoryMusic.setVolume(s.musicVolume);
    this.defeatMusic.setVolume(s.musicVolume);
    this.bossMusic.setVolume(s.musicVolume);
    this.boss2Music.setVolume(s.musicVolume);
    this.showStats = s.showStats;
    this.hud.showDebug(s.showStats);
  }

  /** Shadow box half-size for a map, and whether it has to follow the camera. Resets the sun to the map centre. */
  private fitShadowBox(map: MapDef): number {
    this.sun.castShadow = !map.lightmap; // baked maps carry their shadows in the lightmap
    const whole = Math.max(...map.size) * 0.62;
    this.shadowFollow = whole > SHADOW_R;
    this.sunDir.set(...map.sun.dir).normalize();
    this.sunX.crossVectors(WORLD_UP, this.sunDir).normalize();
    this.sunY.crossVectors(this.sunDir, this.sunX);
    this.sun.target.position.set(0, 0, 0);
    this.sun.position.copy(this.sunDir).multiplyScalar(SUN_DIST);
    return Math.min(whole, SHADOW_R);
  }

  /** Big maps: centre the shadow box on the camera, moving in whole shadow texels so shadow edges don't crawl. */
  private followShadow() {
    if (!this.shadowFollow) return;
    const texel = (SHADOW_R * 2) / this.sun.shadow.mapSize.x;
    const c = this.camera.position;
    const u = Math.round(c.dot(this.sunX) / texel) * texel;
    const v = Math.round(c.dot(this.sunY) / texel) * texel;
    const t = this.sun.target.position;
    t.copy(this.sunX).multiplyScalar(u).addScaledVector(this.sunY, v);
    this.sun.position.copy(t).addScaledVector(this.sunDir, SUN_DIST);
  }

  /** Swap the world (meshes, sky, light, fog) for another map. Only between sessions. */
  private setMap(map: MapDef) {
    if (map === this.map) return;
    this.map = map;
    this.hud.minimap?.setMap(map);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(map.fog.color);
    fog.near = map.fog.near;
    fog.far = map.fog.far;
    this.scene.remove(this.sky);
    this.sky.geometry.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.sky = createSky(map);
    this.scene.add(this.sky);
    for (const c of this.scene.children) {
      if (c instanceof THREE.HemisphereLight) {
        c.color.setHex(map.ambient.sky);
        c.groundColor.setHex(map.ambient.ground);
        c.intensity = map.ambient.intensity;
      }
    }
    this.sun.color.setHex(map.sun.color);
    this.sun.intensity = map.sun.intensity;
    this.sun.position.set(...map.sun.dir).normalize().multiplyScalar(60);
    const sc = this.sun.shadow.camera;
    const r = this.fitShadowBox(map);
    sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r;
    sc.updateProjectionMatrix();
    const old = this.scene.getObjectByName('map');
    if (old) {
      this.scene.remove(old);
      old.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose(); // textures are cached and shared
        }
      });
    }
    const mapRoot = enableFlashlights(buildMapMeshes(map, this.renderer.maxAnisotropy));
    this.scene.add(mapRoot);
    this.setupLamps(map);
    this.mapReady = Promise.all([mapRoot.ready, this.loadAcoustics(map)]).then(() => {});
    this.smokeBase = smokeBaseOf(map);
    pointLights.clear();
    // Thunderstorm (rain card): rain + lightning. Practice schedules its own strikes; online ones come from the server.
    if (this.storm) {
      this.scene.remove(this.storm.object);
      this.storm.dispose();
      this.storm = null;
    }
    if (map.weather === 'rain' && map.storm) {
      this.storm = new StormFx(this.renderer.gl, map, mapRoot, this.scene.fog as THREE.Fog, this.sky.material as THREE.ShaderMaterial, {
        thunder: (dist, delay) => {
          if (this.stormAudible) this.sfx.thunder(dist, delay);
        },
        rain: (on, exposure) => {
          this.rainExposure = exposure;
          if (!on) this.sfx.rain(false);
          else if (this.stormAudible) this.sfx.rain(true, exposure);
        },
      }, true);
      this.scene.add(this.storm.object);
    }
  }

  /**
   * The map's lamps are baked into its lightmap (none is a live light: owner, 2026-12-18). The gun in your hands has
   * its own little light rig, set from the map's time of day; `lightViewmodel` warms it near a lamp (CPU only).
   */
  private setupLamps(map: MapDef) {
    this.lamps = [];
    const c = new THREE.Color();
    // (No THREE.PointLight per lamp any more, owner 2026-12-18: every fixed lamp is baked, none is a live light; the
    // gun in your hands still warms up near one: `lamps`, a few distance checks on the CPU, not a light.)
    for (const l of map.lampsOn ? (map.lights ?? []) : []) {
      if (l.bakedOnly) continue; // (Zombies' baked glows: the lightmap only)
      c.setHex(l.color).multiplyScalar(l.intensity);
      this.lamps.push({ x: l.p[0], y: l.p[1], z: l.p[2], range: l.range, r: c.r, g: c.g, b: c.b });
    }
    // White = the gun's usual daylight; a night map's dim blue moon scales it right down.
    this.vmSkyBase.setHex(map.ambient.sky).multiplyScalar(map.ambient.intensity / 1.35);
    this.vmGround.setHex(map.ambient.ground).multiplyScalar(map.ambient.intensity / 1.35);
    this.vmKey.setHex(map.sun.color).multiplyScalar(map.sun.intensity / 2.3);
    this.viewmodel.setLight(this.vmSkyBase, this.vmGround, this.vmKey);
  }

  /** Night: warm the gun up as you walk under a lamp. A handful of distance checks, no allocations. */
  private lightViewmodel() {
    // Lightning: avatars (hemisphere light) and your gun light up with the map
    const flash = this.storm?.flash ?? 0;
    this.hemi ??= this.scene.children.find((c): c is THREE.HemisphereLight => c instanceof THREE.HemisphereLight) ?? null;
    if (this.hemi) this.hemi.intensity = this.map.ambient.intensity + flash * 1.6;
    // Point lights: flashes (your shots, blasts) light it as before; steady ones (the Major's lantern, fires) only a
    // little (owner, 2026-12-19: in the Major's fight the gun glowed against the dark round it). The gun's own night
    // light is very low (~0.1), and a steady light near you lifted it up to 0.4 while most of what you see, further
    // off, isn't lit by it at all.
    const cp = this.camera.position;
    const pf = pointLights.lightAt(cp.x, cp.y, cp.z, this.tmpLight, 'flash');
    const pfk = Math.min(0.4, Math.max(pf.r, pf.g, pf.b) * 0.35);
    const fr = pf.r, fg = pf.g, fb = pf.b, fpk = Math.max(fr, fg, fb);
    const pst = pointLights.lightAt(cp.x, cp.y, cp.z, this.tmpLight, 'steady');
    const psk = Math.min(0.1, Math.max(pst.r, pst.g, pst.b) * 0.08);
    const spk = Math.max(pst.r, pst.g, pst.b);
    const pl = this.tmpLight2.setRGB(
      (fpk > 0 ? (fr / fpk) * pfk : 0) + (spk > 0 ? (pst.r / spk) * psk : 0),
      (fpk > 0 ? (fg / fpk) * pfk : 0) + (spk > 0 ? (pst.g / spk) * psk : 0),
      (fpk > 0 ? (fb / fpk) * pfk : 0) + (spk > 0 ? (pst.b / spk) * psk : 0),
    );
    const pk = Math.max(pl.r, pl.g, pl.b);
    if (!this.lamps.length && !flash && pk < 0.01) {
      // (Nothing lighting it: back to its plain rig once, not left at the last flash's light.)
      if (this.vmLifted) { this.vmLifted = false; this.viewmodel.setLight(this.vmSkyBase, this.vmGround, this.vmKey); }
      return;
    }
    this.vmLifted = true;
    const p = this.camera.position;
    let r = 0, g = 0, b = 0;
    for (const l of this.lamps) {
      const d2 = (l.x - p.x) ** 2 + (l.y - p.y) ** 2 + (l.z - p.z) ** 2;
      if (d2 >= l.range * l.range) continue;
      const win = 1 - d2 / (l.range * l.range);
      const k = (win * win) / (1 + 0.25 * d2);
      r += l.r * k; g += l.g * k; b += l.b * k;
    }
    const peak = Math.max(r, g, b);
    if (peak > 0.9) {
      const cap = 0.9 / peak;
      r *= cap; g *= cap; b *= cap;
    }
    const fl = flash * 0.7;
    const ps = pk > 0 ? 1 : 0; // (pl is already the lift)
    this.vmSky.setRGB(this.vmSkyBase.r + r + fl + pl.r * ps, this.vmSkyBase.g + g + fl + pl.g * ps, this.vmSkyBase.b + b + fl * 1.1 + pl.b * ps);
    this.viewmodel.setLight(this.vmSky, this.vmGround, this.vmKey);
  }

  // ---------------------------------------------------------------- sessions

  async startPractice(mapId?: string, time?: string, weather?: string, progress?: Progress) {
    await this.leave();
    this.setMap(mapAt(mapById(mapId).def, time, weather));
    const physics = await this.loadWorld(progress, false);
    const player = new Player(physics);
    const sp = this.map.spawns[0]!;
    player.spawn(...sp.p, THREE.MathUtils.degToRad(sp.yaw));
    const targets = new Targets(physics, this.map.targets);
    this.scene.add(enableFlashlights(targets.group, FL_CHARACTERS));
    physics.step();
    const weapon = new Weapon(physics);
    weapon.setLoadout(this.settings.loadout, modsFrom(this.loadoutAtt()), this.settings.nades);
    const nades = new ClientGrenades(physics.world, true, (x, y, z) => this.steam(x, y, z));
    this.scene.add(nades.group);
    this.s = { kind: 'practice', physics, player, weapon, targets, net: null, remotes: null, pending: [], seq: 0, alive: true, hp: COMBAT.maxHp, death: null, lastKiller: 0, kills: [], maxHp: COMBAT.maxHp, spawnedAt: performance.now(), firedSinceSpawn: false, nades };
    this.score = 0;
    this.mapId = mapById(mapId).id;
    this.prac.shots = this.prac.hits = this.prac.heads = 0;
    this.prac.t0 = performance.now();
    this.hud.setMode('practice');
    this.wantSlot = SLOT.primary;
    this.selectSlot(SLOT.primary, true);
    this.hud.setScore(0);
    this.hud.setHealth(COMBAT.maxHp, COMBAT.maxHp);
    await this.settle(progress);
  }

  /** `zombieRoom`: known to be a Zombies room (main.ts knows from the mode or the room list), so its sounds load now. */
  async startOnline(net: NetSession, progress?: Progress, zombieRoom = false) {
    await this.leave();
    const welcome = await net.welcome;
    this.mapId = mapById(welcome.map).id;
    const mapDef = mapById(welcome.map).def;
    this.setMap(mapAt(welcome.zombies || zombieRoom ? zombiesMapDef(mapDef) : mapDef, welcome.time, welcome.weather));
    if (this.storm) this.storm.local = false; // online: the server decides when lightning strikes
    const physics = await this.loadWorld(progress, zombieRoom || net.lastZHud !== null);
    const player = new Player(physics);
    const remotes = new RemotePlayers();
    this.scene.add(enableFlashlights(remotes.group, FL_CHARACTERS));
    remotes.myId = welcome.id;
    const zombies = (this.zombies = new ZombiesClient(this.effects));
    this.scene.add(zombies.group);
    const sfx = this.sfx;
    zombies.sounds = {
      voice: (pool, style, x, y, z, dist, rate, gain, group) => sfx.zombieVoice(pool, style, x, y, z, dist, rate, gain, group),
      breath: (x, y, z) => sfx.zombieBreath(x, y, z),
      step: (x, y, z, dist, heavy) => sfx.zombieStep(x, y, z, dist, heavy),
      slam: (x, y, z, dist, size) => sfx.majorSlam(x, y, z, dist, size),
      burst: (x, y, z, dist) => sfx.smokePop(x, y, z, dist),
      grain: (x, y, z, dist, gain) => sfx.zombieGrain(x, y, z, dist, gain),
      majorStir: (x, y, z, dist, dur) => sfx.majorStir(x, y, z, dist, dur),
      majorClimb: (x, y, z, dist) => sfx.majorClimb(x, y, z, dist),
      majorScream: (x, y, z, dist) => sfx.majorScream(x, y, z, dist),
      majorSlash: (x, y, z, dist, big) => sfx.majorSlash(x, y, z, dist, big),
    };
    net.onZMajor = (m) => {
      zombies.onMajor(m);
      if (m[0] === 2) this.bossCue();
      if (m[0] === 3) this.bossPhase2();
    };
    this.zhud.onWave = (start) => sfx.waveHorn(!start);
    net.onZSnap = (m) => zombies.onSnap(m);
    net.onZEvent = (m) => zombies.onEvent(m);
    net.onZHud = (m) => this.zhud.onState(m);
    net.onZPoints = (m) => {
      this.zhud.onPoints(m);
      if ((m[1] ?? 0) < 0) this.sfx.buy(); // spent points: a buy
    };
    net.onZState = (m) => {
      if (!this.zworld) {
        this.zworld = new ZombiesWorld(this.effects);
        this.scene.add(this.zworld.group);
        this.shellArcs = new ShellArcs();
        this.shellArcs.onDistant = (x, y, z) => this.sfx.distantGun(x, y, z);
        this.scene.add(this.shellArcs.group);
        this.zworld.attachPhysics(physics.world);
        physics.shotPass = throughMapWire(physics.world); // (rounds go through the map's wire in Zombies)
        // Zombies now we know it: off the empty slot 1, onto the pistol.
        if (this.s) this.selectSlot(this.wantSlot, true);
        // Airdrops: the plane's drone along its 1 km pass (over the drop spot halfway), and the crate thudding down.
        this.zworld.onPlane = (x, z, b) => this.sfx.planeFlyover(x - Math.sin(b) * 500, z - Math.cos(b) * 500, x + Math.sin(b) * 500, z + Math.cos(b) * 500, AIRDROP.alt, AIRDROP.plane);
        this.zworld.onCrateLand = (x, y, z, hard) => {
          const d = this.camera.position.distanceTo(this.boomPos.set(x, y, z));
          this.sfx.zombieStep(x, y, z, d, 1);
          // The helicopter's, without a parachute: it comes down hard, the mud thrown up round it.
          if (hard) {
            this.effects.cubeBurst(this.boomPos.set(x, y + 0.2, z), [0x3a3128, 0x2c251e, 0x4a3d30], 0.4);
            if (d < 12) this.shake = Math.max(this.shake, 0.02 * (1 - d / 12));
          }
        };
        this.zworld.onGateOpen = (kind, x, y, z) => this.sfx.gateOpen(kind, x, y, z, this.camera.position.distanceTo(this.boomPos.set(x, y, z)));
        this.zworld.onTear = (x, y, z) => {
          const d = this.camera.position.distanceTo(this.boomPos.set(x, y, z));
          if (d < 45) this.sfx.plankTear(x, y, z, d);
        };
        this.zworld.onPlank = (x, y, z) => {
          // A plank nailed back on: a knock on wood, if you're close enough to hear it.
          if (this.camera.position.distanceTo(this.boomPos.set(x, y, z)) < 14) this.sfx.land(6, 'wood');
        };
        if (s.remotes) s.remotes.sinkAt = (x, y) => (inDeepMud(x, y) ? DEEP_MUD.sink : 0); // others sink in deep mud too
        this.zworld.myId = net.myId;
        // The finale (owner, 2026-12-17): the second generator, the field telephone, the helicopter.
        const fin = (this.zfinale = new Finale());
        this.scene.add(fin.group);
        this.zworld.finale = fin;
        fin.onSirens = () => this.sfx.sirens();
        fin.onRing = (x, y, z) => this.sfx.phoneRing(x, y, z, this.camera.position.distanceTo(this.boomPos.set(x, y, z)));
        fin.onHeli = (here) => {
          this.heliSound?.stop();
          this.heliSound = here ? this.sfx.helicopter() : null;
        };
        fin.onDoorGun = (from, to) => {
          this.doorFrom.copy(from);
          this.effects.tracer(this.doorFrom, to, false);
          this.effects.cubeBurst(to, [0x3a3128, 0x2c251e, 0x4a3d30], 0.35);
          pointLights.flash(from.x, from.y, from.z, MUZZLE_COLOR, 3, 10, 0.05);
          this.sfx.shotAt(from.x, from.y, from.z, this.camera.position.distanceTo(from), 'kv47');
        };
        fin.onWash = (x, y, z) => this.effects.cubeBurst(this.boomPos.set(x, y, z), [0x3a3128, 0x2c251e, 0x4a3d30], 0.25);
        if (net.lastZFin) fin.onFin(net.lastZFin);
        if (net.lastZStim) this.zworld.onStims(net.lastZStim);
        this.zworld.mgs.onSteam = (x, y, z) => this.effects.wisp(this.boomPos.set(x, y - 0.2, z));
        if (s.remotes) {
          // Someone on a machine gun: their torch shines from their eyes along the gun (not from the rifle on their back).
          const zw = this.zworld;
          s.remotes.mounted = (id) => zw.mgs.gunOf(id) >= 0;
          s.remotes.mountGrips = (id, l, r) => {
            const i = zw.mgs.gunOf(id);
            if (i < 0) return false;
            zw.mgs.grips(i, l, r);
            return true;
          };
        }
        this.zworld.mgs.onRepaired = (_i, x, y, z) => {
          this.effects.cubeBurst(new THREE.Vector3(x, y, z), [0x3b3d42, 0x8a7440, 0x2a2c30, 0x4d5238], 0.4);
          this.sfx.gateOpen('iron', x, y, z, this.camera.position.distanceTo(this.boomPos.set(x, y, z)));
        };
        if (this.lastZMg) this.zworld.mgs.onState(this.lastZMg, net.myId);
      }
      this.zworld.onState(m);
      if (net.lastZCrate) net.onZCrate(net.lastZCrate); // the crate's spot may have come before the world existed
    };
    net.onZAmmo = (m) => {
      // Spare ammo per gun slot (+ magazines after a gun swap). A plain top-up (not a swap, not a spawn): the ammo sound.
      const before = (s.weapon.st.reserve[0] ?? 0) + (s.weapon.st.reserve[1] ?? 0);
      if (m.length < 4 && (m[0] ?? -1) + (m[1] ?? -1) > before && performance.now() - s.spawnedAt > 1500) this.sfx.ammo();
      s.weapon.st.reserve[0] = m[0] ?? -1;
      s.weapon.st.reserve[1] = m[1] ?? -1;
      if (m.length >= 4) {
        s.weapon.st.mags[0] = m[2]!;
        s.weapon.st.mags[1] = m[3]!;
      }
    };
    net.onZNades = (m) => {
      for (let k = 0; k < 3; k++) s.weapon.st.mags[3 + k] = m[k] ?? 0;
    };
    net.onZDown = (m) => {
      this.zDowned = m[0] === 1;
      this.zhud.onDown(m);
    };
    net.onZRevive = (m) => this.zhud.onRevive(m, net.roster.get(m[0]!)?.name ?? 'them');
    net.onZDownedList = (m) => (this.zDownedIds = Array.isArray(m) ? m : []);
    net.onZOver = (m) => this.zhud.onOver(m);
    net.onZFin = (m) => {
      this.zfinale?.onFin(m);
      // (Starts once the Major's done screaming: bossCue. Fades out when he dies: owner, 2026-12-18.)
      if (m[0] !== FIN_BOSS) this.bossFight(false);
    };
    net.onZHeli = (m) => this.zfinale?.onHeliMsg(m);
    net.onZWin = (m) => {
      const show = () => this.zhud.onWin(m, (id) => net.roster.get(id)?.name ?? 'Someone');
      // Extracted (owner, 2026-12-18): first the helicopter lifting off and flying away, seen from the ground, then the
      // end screen. No HUD, no gun in hand, nobody standing about at the landing spot while it plays.
      const hud = document.getElementById('hud');
      // (Then the results tablet: the server ends the game about when the helicopter's gone. The game stays hidden.)
      const started = this.zfinale?.startCutscene(() => {});
      if (!started) return show();
      if (hud) hud.style.visibility = 'hidden';
      this.viewmodel.setHidden(true);
      if (this.s?.remotes) this.s.remotes.group.visible = false;
    };
    net.onZStim = (m) => {
      const before = this.zworld?.stims ?? 0;
      this.zworld?.onStims(m);
      this.zhud.setStims(m[0] ?? 0);
      if ((m[0] ?? 0) > before && performance.now() - s.spawnedAt > 1500) this.sfx.weaponGet(); // (picked one up)
    };
    net.onZStimFx = ([, x = 0, y = 0, z = 0]) => this.sfx.stim(x, y + 0.5, z, this.camera.position.distanceTo(this.boomPos.set(x, y, z)));
    net.onZExposed = (m) => this.zhud.setExposed(m[0] === 1);
    net.onZBarrage = (m) => {
      this.zhud.setBarrage(m[0] ?? 0);
      if (this.zworld) this.zworld.barrageUntil = (m[0] ?? 0) > 0 ? performance.now() + (m[0] ?? 0) * 1000 : 0;
    };
    net.onZFog = (m) => this.zworld?.onFog(m);
    net.onZMg = (m) => {
      this.lastZMg = m;
      this.zworld?.mgs.onState(m, net.myId);
    };
    net.onZMgShot = (m) => this.remoteMgShot(m);
    if (net.lastZFog) this.zworld?.onFog(net.lastZFog);
    net.onZGas = ([secs = 0]) => (this.zGas = Math.max(this.zGas, secs));
    net.onZAir = (m) => this.zworld?.onAir(m);
    net.onZGun = (m) => this.zworld?.onGun(m);
    net.onZCrate = (m) => {
      if (!this.zworld) return;
      this.zworld.crateFree = m[0] === 1;
      if (m[1] !== undefined) this.zworld.setCrateSpot(m[1]);
    };
    net.onZGasCloud = ([x = 0, y = 0, z = 0]) => gasFx.cloud(x, y, z, GASSER_CLOUD.r, GASSER_CLOUD.time);
    net.onZShell = ([phase = 0, x = 0, y = 0, z = 0]) => {
      const at = this.boomPos.set(x, y, z);
      const d = this.camera.position.distanceTo(at);
      if (phase === 0) {
        // Our guns firing far off (the shells come in from +Z, ShellArcs), then the whistle.
        this.sfx.artilleryFire(x, y + 60, z + 110);
        this.sfx.incoming(x, y, z, d, SHELL_WHISTLE);
        this.shellArcs?.fire(at, SHELL_WHISTLE);
      }
      else {
        this.sfx.shellImpact(x, y, z, d);
        // The blast itself comes as a normal 'boom'; a shell throws up far more mud.
        this.effects.cubeBurst(at, [0x3a3128, 0x2c251e, 0x4a3d30, 0x3a3128, 0x241e18, 0x4a3d30], 1.8);
        if (d < 14) this.landDip = Math.max(this.landDip, 0.12 * (1 - d / 14)); // a thump through your boots
      }
    };
    player.spawn(welcome.spawn.x, welcome.spawn.y, welcome.spawn.z, welcome.spawn.yaw);
    const weapon = new Weapon(physics);
    weapon.setLoadout(welcome.spawn.loadout, welcome.spawn.mods, welcome.spawn.nades);
    const maxHp = welcome.spawn.maxHp;
    const nades = new ClientGrenades(physics.world, false, (x, y, z) => this.steam(x, y, z));
    this.scene.add(nades.group);
    const s: Session = { kind: 'online', physics, player, weapon, targets: null, net, remotes, pending: [], seq: 0, alive: true, hp: maxHp, death: null, lastKiller: 0, kills: [], maxHp, spawnedAt: performance.now(), firedSinceSpawn: false, nades };
    this.s = s;
    // Zombies messages sent while the map was loading (the session must exist first: ammo goes into its weapon).
    if (net.lastZState) net.onZState(net.lastZState);
    if (net.lastZAmmo) net.onZAmmo(net.lastZAmmo);
    if (net.lastZNades) net.onZNades(net.lastZNades);
    if (net.lastZDown) net.onZDown(net.lastZDown);
    if (net.lastZHud) this.zhud.onState(net.lastZHud);
    if (net.lastZPoints) this.zhud.onPoints(net.lastZPoints);
    this.hud.setHealth(maxHp, maxHp);
    const nameOf = (id: number) => net.roster.get(id)?.name ?? (id === 0 ? 'the void' : `Player ${id}`);

    net.onSnapshot = (snap: SnapshotMsg) => {
      remotes.onSnapshot(snap, net.roster);
      nades.onSnapshot(snap[0], snap[2], snap[3]);
    };
    net.onFlash = ([secs]: FlashMsg) => this.flashed(secs);
    net.onStrike = (m) => this.storm?.strike(m);
    net.onKillcam = (k: KillcamMsg) => (this.killcamNums = k);
    net.onVotes = (tally) => this.hud.results.setVotes(tally, net.myId);
    net.onMigrate = (m) => {
      this.hud.results.setMoving(m.name);
      this.onMigrate(m);
    };
    this.hud.results.onVote = (id) => net.sendVote(id);
    this.hud.results.onResume = () => net.sendZResume();
    net.onCheat = (f) => {
      this.cheat = { ...noCheats(), ...f };
      this.applyCheats(s);
    };
    net.onCmdRes = ([ok, text]) => this.sysLine(ok === 1, text);
    net.onCmdLog = ([id, text]) => {
      const name = net.roster.get(id)?.name ?? 'Someone';
      this.hud.event(`<b>${escHtml(name)}</b><span class="ev-cmd">${escHtml(text)}</span>`, 8000);
    };
    net.onChat = ([id, text]) => {
      this.announcer.chat(id, text, net.roster, net.myId);
      this.sfx.chat();
    };
    net.onBoom = ([id, typeIdx, owner, x, y, z]: BoomMsg) => {
      nades.onBoom(id, owner, net.myId);
      this.boomFx(GRENADES[typeIdx], this.boomPos.set(x, y, z));
    };
    this.announcer ??= new Announcer(this.hud, this.sfx);
    this.announcer.reset();
    net.onRoster = () => {
      this.announcer.onRoster(net.roster, net.myId);
      remotes.myTeam = this.viewTeam(s);
      remotes.onRoster(net.roster);
      this.teamHeadsKey = ''; // line-up changed: rebuild the heads beside the score
    };
    net.onAck = ([seq, state, hp]: AckMsg) => {
      while (s.pending.length && s.pending[0]!.seq <= seq) s.pending.shift();
      this.stats.lastErr = player.reconcile(state, s.pending);
      if (s.alive) {
        s.hp = hp;
        this.hud.setHealth(hp, s.maxHp);
      }
    };
    net.onShot = (id: number, shot: ShotMsg) => this.remoteShot(id, shot);
    net.onHit = ([, , head]: HitMsg) => {
      // Server-confirmed hit: show the marker only if prediction didn't already.
      if (performance.now() - this.lastPredictedHit > 150) {
        this.hud.hit(head === 1);
        this.sfx.hit(head === 1);
      }
    };
    net.onDamage = ([, , ax, az, hpAfter]: DamageMsg) => {
      s.hp = hpAfter;
      this.hud.setHealth(hpAfter, s.maxHp);
      const f = player.feet;
      const attackerYaw = Math.atan2(-(ax - f.x), -(az - f.z));
      let rel = attackerYaw - player.yaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      this.hud.damageFrom(-rel); // + = to the right on screen
      this.sfx.land(5);
    };
    net.onDeath = (m: DeathMsg) => this.onDeath(s, m);
    net.onMatch = (m: MatchMsg) => this.onMatch(s, m, nameOf);
    net.onNotice = (text: string) => {
      // (Big moments stay up a while: owner, 2026-12-19, "air support is here".)
      this.hud.flashToast(text.toUpperCase(), false, /air support is here|called in the chopper|the major is dead/i.test(text) ? 4500 : 700);
      if (/you need|already full|hold the gun|never runs dry/i.test(text)) this.sfx.denied();
    };
    net.onTune = (o) => {
      applyTuning(o); // same values as the server → prediction stays exact
      this.onTuning(o);
    };
    net.onSpawn = (m: SpawnMsg) => {
      this.specOff(s); // (first, so your own weapon is back in s.weapon before it's reset)
      player.spawn(m.x, m.y, m.z, m.yaw);
      s.alive = true;
      s.death = null;
      s.maxHp = m.maxHp;
      s.hp = m.maxHp;
      s.spawnedAt = performance.now();
      s.firedSinceSpawn = false;
      s.weapon.setLoadout(m.loadout, m.mods, m.nades);
      this.selectSlot(this.wantSlot, true);
      this.hud.setHealth(m.maxHp, m.maxHp);
      this.hud.hideDeathCard();
      remotes.setHighlight(0);
      this.viewmodel.setHidden(false);
    };
    net.onSpecState = (m) => {
      if (m[1] !== this.specId) return;
      this.specBuf.push(m);
      if (this.specBuf.length > 40) this.specBuf.shift();
    };
    net.onSpecHit = ([, , head]) => {
      if (!this.specOwn) return;
      this.hud.hit(head === 1);
      this.sfx.hit(head === 1);
    };
    net.onSpecDmg = ([, , ax, az, hpAfter]) => {
      if (!this.specOwn) return;
      const v = this.specView;
      this.specHp = hpAfter;
      this.hud.setHealth(hpAfter, s.maxHp);
      let rel = Math.atan2(-(ax - v.x), -(az - v.z)) - v.yaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      this.hud.damageFrom(-rel);
    };
    net.onSpec = (on) => {
      if (on) {
        // Watching (docs/design/SPECTATOR.md): out of the game at once, no death card; the bodycam takes over.
        s.alive = false;
        s.hp = 0;
        s.death = null;
        this.hud.hideDeathCard();
        this.hud.flashToast('SPECTATING');
      } else if (!this.zworld) this.hud.flashToast('JOINING THE GAME');
    };
    net.onLoadout = (ids: LoadoutIds) => {
      // The server swapped our weapons right away (just spawned, not fired yet). Zombies: a gun bought / picked up.
      const before = [...s.weapon.loadoutIds];
      s.weapon.setLoadout(ids);
      let slot = this.wantSlot;
      if (this.zworld) {
        // Zombies (owner): a gun you just bought, caught or picked up goes straight into your hands; throw the one you
        // hold and you're on the pistol. No toast: guns change hands all the time here.
        let got = -1;
        for (let i = 0; i < 2; i++) if (ids[i] !== before[i] && WEAPONS[ids[i]!]?.kind === 'gun') got = i;
        if (got >= 0) {
          slot = got;
          if (performance.now() - s.spawnedAt > 1500) this.sfx.weaponGet();
        } else if (slot < 2 && WEAPONS[ids[slot]!]?.kind !== 'gun') slot = 1;
      } else if (performance.now() - this.giveAt < 3000) {
        // /give: the new gun straight into your hands.
        this.giveAt = 0;
        for (let i = 0; i < 2; i++) if (ids[i] !== before[i]) slot = i;
        this.applyCheats(s);
      } else this.hud.flashToast('LOADOUT UPDATED');
      this.selectSlot(slot, true);
      this.onLoadoutChanged();
    };
    net.onNades = (ids: GrenadeIds) => {
      s.weapon.setLoadout(s.weapon.loadoutIds, s.weapon.mods, ids);
      this.selectSlot(this.wantSlot, true);
      this.hud.flashToast('GRENADES UPDATED');
      this.onLoadoutChanged();
    };
    net.onMods = (mods: WeaponMods) => {
      // Barrel / underbarrel change applied right away (just spawned, not fired yet); 'loadout' is followed by this too.
      const before = s.weapon.mods;
      s.weapon.setMods(mods);
      this.applyMods(before);
      this.onLoadoutChanged();
    };
    net.onClosed = (code: number) => {
      if (this.s === s) {
        void this.leave();
        if (!net.migrating) this.onDisconnected(code === 1000 ? '' : code === KICKED_CODE ? 'The host removed you from the game.' : code === 4003 ? "Lost the connection to the game and couldn't get back in." : `Disconnected from server (code ${code}).`);
      }
    };
    this.watchConnection(s, net);
    this.hud.setMode('online');
    this.selectSlot(this.wantSlot, true);
    this.hud.setRoom(net.roomName, net.code);
    // The first roster can arrive before these handlers exist: apply it now (my team drives tag logic).
    net.onRoster();
    if (net.spectating) net.onSpec(true); // (joined as a spectator: 'spec' came with the welcome)
    if (net.match) this.onMatch(s, net.match, nameOf);
    await this.settle(progress);
  }

  // ---------------------------------------------------------------- loading (docs/design/LOADING.md)

  /** Model files a match can show: every gun (anyone can carry anything) plus your guns' attachments. */
  private matchModelFiles(): string[] {
    const files = Object.values(WEAPONS)
      .filter((w) => w.kind !== 'grenade')
      .flatMap((w) => modelFilesFor(w.id, false));
    for (const id of this.settings.loadout) files.push(...modelFilesFor(id));
    return files;
  }

  /**
   * Downloads a match's files before joining it (main.ts, while the loading tablet is up): the map's baked light,
   * storm map, props and sound map, the guns, and the horde's voices in Zombies. Building later is then instant.
   */
  matchJobs(pick: { map: string; time?: string; weather?: string }, zombies: boolean): Job[] {
    const entry = mapById(pick.map);
    const def = mapAt(zombies ? zombiesMapDef(entry.def) : entry.def, pick.time, pick.weather);
    const jobs: Job[] = [
      { label: 'Loading the map', weight: 4, run: () => Promise.all([preloadMapAssets(def), preloadAcoustics(entry.id)]) },
      { label: 'Loading the guns', weight: 2, run: () => preloadWeaponFiles(this.matchModelFiles()) },
      { label: 'Warming up physics', weight: 1, run: () => initPhysics() },
    ];
    if (zombies) jobs.push({ label: 'Waking the dead', weight: 2, run: () => preloadZombieVoices() });
    return jobs;
  }

  /** Waits (with the tablet's bar) for the map just set to be complete, then builds its physics. */
  private async loadWorld(progress: Progress | undefined, zombies: boolean): Promise<Physics> {
    const jobs: Job[] = [
      { label: 'Building the map', weight: 4, run: () => this.mapReady },
      { label: 'Loading the guns', weight: 2, run: () => preloadWeaponFiles(this.matchModelFiles()) },
    ];
    if (zombies) jobs.push({ label: 'Waking the dead', weight: 2, run: () => this.sfx.zombiesOn() });
    await runJobs(jobs, (f, label) => progress?.(f * 0.85, label), 25_000);
    progress?.(0.88, 'Building the world');
    return Physics.create(this.map);
  }

  /** Last step of a start: your gun is in your hands and every shader is compiled (no hitch on the first frames). */
  private async settle(progress?: Progress) {
    progress?.(0.92, 'Almost there');
    await runJobs([{ label: 'Almost there', weight: 1, run: () => this.vmReady }], undefined, 5000);
    await this.compileScene();
    progress?.(1);
  }

  /** Compiles every material in the scene now rather than on the first frame that draws it. */
  async compileScene() {
    try {
      await this.renderer.gl.compileAsync(this.scene, this.camera);
    } catch {
      /* not supported: compiles on first draw as before */
    }
  }

  /** The menu backdrop is complete (map, its light and sound, the gun) and compiled: the boot loading tablet waits for this. */
  async menuReady(): Promise<void> {
    await Promise.all([this.mapReady, this.vmReady.catch(() => {})]);
    await this.compileScene();
  }

  private losRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private losDir = new THREE.Vector3();
  private losSession: Session | null = null;
  private losFn: ((from: THREE.Vector3, to: THREE.Vector3) => boolean) | null = null;

  /** Map line-of-sight test for enemy name tags (Rapier ray vs map, ignoring my own capsule). */
  /**
   * Light on a smoke cloud: the map's general brightness, plus lamps (same falloff as the gun's lamp light), muzzle
   * flashes and fires (point lights), and lightning. A day map is ~1 = the smoke's normal bright grey.
   */
  private smokeLightAt(x: number, y: number, z: number, out: THREE.Color): THREE.Color {
    let r = this.smokeBase, g = this.smokeBase, b = this.smokeBase;
    for (const l of this.lamps) {
      const d2 = (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2;
      const reach = l.range * 1.2; // a cloud is big: lit from a little further
      if (d2 >= reach * reach) continue;
      const win = 1 - d2 / (reach * reach);
      const k = (win * win * 1.6) / (1 + 0.12 * d2);
      r += l.r * k; g += l.g * k; b += l.b * k;
    }
    const p = pointLights.lightAt(x, y, z, this.tmpLight);
    const f = (this.storm?.flash ?? 0) * 0.7;
    out.setRGB(Math.min(1.3, r + p.r * 0.8 + f), Math.min(1.3, g + p.g * 0.8 + f), Math.min(1.3, b + p.b * 0.8 + f * 1.05));
    return out;
  }

  /** The sound map for this map (one per map: the same at every time of day and weather). */
  private loadAcoustics(map: MapDef): Promise<void> {
    const entry = MAPS.find((m) => m.def.name === map.name);
    return entry ? this.acoustics.load(entry.id, entry.def) : Promise.resolve();
  }

  /**
   * Sound occlusion: is there map geometry between the camera and (x, y, z)? One ray per sound (shots,
   * explosions); a sound right next to a wall it's on the far side of counts as blocked, one you can see doesn't.
   */
  private soundOccluded(x: number, y: number, z: number): boolean {
    const s = this.s;
    if (!s) return false;
    const c = this.camera.position;
    const dx = x - c.x, dy = y - c.y, dz = z - c.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return false;
    const r = this.occRay;
    r.origin.x = c.x; r.origin.y = c.y; r.origin.z = c.z;
    r.dir.x = dx / len; r.dir.y = dy / len; r.dir.z = dz / len;
    return s.physics.world.castRay(r, len - 0.3, true, undefined, NOT_WIRE, s.player.colliderHandle) !== null;
  }

  private losFor(s: Session) {
    if (this.losSession !== s || !this.losFn) {
      this.losSession = s;
      this.losFn = (from, to) => {
        const d = this.losDir.copy(to).sub(from);
        const len = d.length();
        if (len < 0.01) return true;
        d.multiplyScalar(1 / len);
        const r = this.losRay;
        r.origin.x = from.x; r.origin.y = from.y; r.origin.z = from.z;
        r.dir.x = d.x; r.dir.y = d.y; r.dir.z = d.z;
        if (s.nades.smokeBlocks(from, to)) return false; // smoke hides name tags too
        return s.physics.world.castRay(r, len - 0.05, true, undefined, NOT_WIRE, s.player.colliderHandle) === null;
      };
    }
    return this.losFn;
  }

  /** The Major's theme on (from its opening) or off (a slow fade). Respects the music level. */
  private bossFight(on: boolean, hit = false) {
    on = on && this.settings.musicVolume > 0;
    if (!on) {
      clearTimeout(this.bossTimer);
      if (this.boss2On) this.boss2Music.setPlaying(false, 4);
      this.boss2On = false;
    }
    if (on && !this.bossOn) {
      this.bossMusic.setVolume(this.settings.musicVolume);
      this.bossMusic.restart(hit);
    }
    this.bossOn = on;
    this.bossMusic.setPlaying(on, 4, hit ? 0.02 : 0.6);
  }
  private bossOn = false;
  /** The Major's second phase: its own, harder take on the theme. */
  private boss2Music = new MenuMusic(() => this.sfx.musicOut(), 'boss2');
  private boss2On = false;
  /**
   * The Major's second phase (owner, 2026-12-18): the music cuts out as he goes down on a knee, the title comes up, and
   * the harder theme hits a beat after his roar.
   */
  private bossPhase2() {
    clearTimeout(this.bossTimer);
    this.bossMusic.setPlaying(false, 0.3);
    this.bossOn = false;
    this.zhud.title("THE MAJOR<small>HE'S DRAWN THE MACHETE</small>");
    this.bossTimer = setTimeout(() => {
      if (this.s?.net?.lastZFin?.[0] !== FIN_BOSS || this.settings.musicVolume <= 0) return;
      this.boss2Music.setVolume(this.settings.musicVolume);
      this.boss2Music.restart(true);
      this.boss2Music.setPlaying(true, 4, 0.02);
      this.boss2On = true;
    }, (MAJOR_P2.change + BOSS_MUSIC_PAUSE) * 1000);
  }
  private bossTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The Major screams (owner, 2026-12-18): the theme comes in as he starts to move, a beat after the scream has died
   * away, straight into the riff (its build-up is skipped: his entrance was that).
   */
  private bossCue() {
    clearTimeout(this.bossTimer);
    this.bossTimer = setTimeout(() => {
      if (this.s?.net?.lastZFin?.[0] !== FIN_BOSS) return;
      this.bossFight(true, true);
      // His title drops with the music (owner, 2026-12-19: not before he's even out of the crater).
      this.zhud.title('THE MAJOR<small>KILL HIM</small>');
    }, (FINALE.entrance.scream + BOSS_MUSIC_PAUSE) * 1000);
  }

  /** Start the victory / defeat music from its opening (or stop both: null). Respects the Menu music level. */
  private playResultsMusic(which: 'victory' | 'defeat' | null) {
    for (const [id, mus] of [['victory', this.victoryMusic], ['defeat', this.defeatMusic]] as const) {
      const on = id === which && this.settings.musicVolume > 0;
      if (on) {
        mus.setVolume(this.settings.musicVolume);
        mus.restart();
      }
      mus.setPlaying(on);
    }
  }

  /** True while the results screen is up (everyone frozen). */
  private frozen(s: Session): boolean {
    return s.net?.match?.phase === 'results';
  }

  /** Match phase changes: results card on match end, cleanup when the next match starts. */
  private onMatch(s: Session, m: MatchMsg, nameOf: (id: number) => string) {
    const prev = this.matchPhase;
    this.matchPhase = m.phase;
    if (m.phase === 'results' && prev !== 'results' && m.zres) {
      this.zombiesResults(s, m.zres, nameOf);
    } else if (m.phase === 'results' && prev !== 'results') {
      const myTeam = s.net!.roster.get(s.net!.myId)?.team ?? 0;
      const a = m.awards;
      const awards: { label: string; name: string; value: string }[] = [];
      if (a?.topFragger) awards.push({ label: 'TOP FRAGGER', name: nameOf(a.topFragger), value: `${a.topKills} kill${a.topKills === 1 ? "" : "s"}` });
      if (a?.bestKd) awards.push({ label: 'BEST K/D', name: nameOf(a.bestKd), value: a.kd.toFixed(2) });
      if (a?.headhunter) awards.push({ label: 'HEADHUNTER', name: nameOf(a.headhunter), value: `${a.headshots} headshot${a.headshots === 1 ? "" : "s"}` });
      const net = s.net!;
      const head = (id: number, team: number) => headUrl(skinStore.look(id, team).tex);
      const duel = (map: Map<number, number>) =>
        [...map]
          .map(([id, count]) => {
            const r = net.roster.get(id);
            return { id, count, name: r?.name ?? nameOf(id), head: head(id, r?.team ?? 0) };
          })
          .sort((a, b) => b.count - a.count);
      this.startFinale(s, m.winner ?? -1, {
        winner: m.winner ?? -1,
        myTeam,
        myId: net.myId,
        scores: m.scores,
        map: this.map.name,
        rows: [...net.roster.values()].filter((r) => !r.spec).map((r) => ({ id: r.id, name: r.name, team: r.team, kills: r.kills, deaths: r.deaths, assists: r.assists, hs: r.hs ?? 0, head: head(r.id, r.team), bot: r.bot })),
        awards,
        killedBy: duel(this.killedBy),
        killed: duel(this.killedWho),
        current: mapVariantId(this.mapId, this.map.time ?? 'day', this.map.weather ?? 'clear'),
        heads: new Map([...net.roster.values()].map((r) => [r.id, head(r.id, r.team)])),
      });
      if (m.winner === myTeam) this.sfx.kill();
      // Victory or defeat music while everyone waits for the next match (a draw is a defeat)
      this.playResultsMusic(m.winner === myTeam ? 'victory' : 'defeat');
    } else if (m.phase === 'playing' && prev === 'results') {
      if (this.zResults) this.zombiesResultsOff(s);
      this.zhud.clearOver(); // (a resume doesn't go back to wave 0, which is what clears it otherwise)
      this.playResultsMusic(null);
      this.endFinale(s);
      this.hud.hideResults();
      this.onResultsPhase(false);
      this.killedBy.clear();
      this.killedWho.clear();
      s.kills = [];
      s.lastKiller = 0;
      this.hud.flashToast('NEW MATCH');
    }
  }

  /**
   * Zombies is over (owner, 2026-12-18): the results tablet (everyone's points, kills, downs, deaths, pick-ups; the map
   * vote) over the main menu's slow orbit of the map, the game itself hidden: no HUD, no gun, no zombies, nobody.
   */
  private zResults = false;
  private zombiesResults(s: Session, z: ZResults, nameOf: (id: number) => string) {
    const net = s.net!;
    const head = (id: number, team: number) => headUrl(skinStore.look(id, team).tex);
    const ids = z.rows.map((r) => r[0]);
    this.zResults = true;
    this.setGameHidden(s, true);
    this.hud.showResults({
      winner: z.extracted ? 0 : 1,
      myTeam: 0,
      myId: net.myId,
      scores: [0, 0],
      map: this.map.name,
      rows: [],
      awards: [],
      killedBy: [],
      killed: [],
      current: mapVariantId(this.mapId, this.map.time ?? 'day', this.map.weather ?? 'clear'),
      heads: new Map([...net.roster.values()].map((r) => [r.id, head(r.id, r.team)])),
      z,
      names: new Map(ids.map((id) => [id, net.roster.get(id)?.name ?? nameOf(id)])),
      host: net.isHost,
    });
    this.onResultsPhase(true);
    this.playResultsMusic(z.extracted ? 'victory' : 'defeat');
  }
  private zombiesResultsOff(s: Session) {
    this.zResults = false;
    this.setGameHidden(s, false);
  }
  /** Hide (or bring back) the game behind the results: the HUD, your gun, the horde, everyone, the finale's pieces. */
  private setGameHidden(s: Session, hidden: boolean) {
    const hud = document.getElementById('hud');
    if (hud) hud.style.visibility = hidden ? 'hidden' : '';
    this.viewmodel.setHidden(hidden);
    if (s.remotes) s.remotes.group.visible = !hidden;
    if (this.zombies) this.zombies.group.visible = !hidden;
  }

  /** Leave the session. `keepResults`: a map-vote move keeps the results tablet up while it reconnects. */
  async leave(keepResults = false) {
    const s = this.s;
    if (!s) return;
    this.s = null;
    this.netLost(null);
    this.cheat = noCheats();
    this.hud.setCheats([]);
    this.matchPhase = null;
    this.finale = null;
    this.timeScale = 1;
    this.killedBy.clear();
    this.killedWho.clear();
    this.playResultsMusic(null);
    this.bossFight(false);
    if (this.zResults) this.zombiesResultsOff(s);
    if (s.targets) this.scene.remove(s.targets.group);
    s.nades.clear();
    this.scene.remove(s.nades.group);
    this.hud.setCook(null);
    this.switchBackAt = 0;
    this.blind = 0;
    this.hud.setFlash(0);
    if (s.remotes) {
      s.remotes.clear();
      this.scene.remove(s.remotes.group);
    }
    this.zhud.dispose();
    if (this.zworld) {
      this.zworld.dispose();
      this.scene.remove(this.zworld.group);
      this.zworld = null;
      if (this.shellArcs) {
        this.shellArcs.clear();
        this.scene.remove(this.shellArcs.group);
        this.shellArcs = null;
      }
    }
    if (this.zFogBase) {
      const fog = this.scene.fog as THREE.Fog;
      fog.near = this.zFogBase.near;
      fog.far = this.zFogBase.far;
      this.zFogBase = null;
    }
    this.zDowned = false;
    this.zDownedIds = [];
    this.specOn = false;
    this.specId = 0;
    this.specSent = -1;
    this.specOwn = null;
    this.specFp = true; // every game starts watching in first person (owner)
    this.specMirror = null; // (bound to that session's physics)
    this.specAtt = null;
    this.specBuf.length = 0;
    this.hud.setSpectate(null);
    this.inMud = false;
    this.mudSink = 0;
    if (s.remotes) s.remotes.sinkAt = null;
    if (this.zombies) {
      this.zombies.clear();
      this.scene.remove(this.zombies.group);
      this.zombies = null;
    }
    this.beams.begin();
    this.beams.end();
    clearFlashlights();
    if (s.net) await s.net.leave();
    s.physics.dispose();
    // Tuning overrides belong to the session (server or practice): back to the shipped defaults.
    applyTuning({});
    this.onTuning({});
    this.hud.setMode('menu');
    // Leaving from anywhere (incl. the results tablet, where the game isn't paused): no gameplay HUD behind the menu,
    // and no leftover results tabs on the tablet.
    this.paused = true;
    this.hud.show(false);
    if (!keepResults) this.hud.hideResults();
    this.setMap(MENU_MAP); // back to the stormy Mudline backdrop
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.hud.show(!p && this.inMatch);
    if (!p) {
      this.sfx.unlock();
      this.lastTime = performance.now();
      if (this.s?.kind === 'practice') this.acc = 0;
    }
  }

  start() {
    const frame = (now: number) => {
      this.frame(now);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private onResize() {
    const aspect = window.innerWidth / window.innerHeight;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.viewmodel.resize(aspect);
  }

  // ---------------------------------------------------------------- frame

  private frame(now: number) {
    const frameDt = Math.max(0, Math.min((now - this.lastTime) / 1000, 0.25));
    this.lastTime = now;
    const gl = this.renderer.gl;
    gl.info.reset();
    const s = this.s;

    const [dx, dy] = this.input.consumeMouse();
    if (s && !this.paused) {
      const adsK = this.fovMul(s);
      // In the end-of-match slow motion, looking around is slowed too.
      const k = this.settings.sensitivity * MOUSE_RAD * adsK * this.timeScale;
      s.player.yaw -= dx * k;
      s.player.pitch = THREE.MathUtils.clamp(s.player.pitch - dy * k, -MAX_PITCH, MAX_PITCH);
      // On a machine gun (owner, 2026-12-16): you look round only as far as it turns.
      this.onMg = this.zworld && s.net && s.alive ? this.zworld.mgs.gunOf(s.net.myId) : -1;
      if (this.onMg >= 0) [s.player.yaw, s.player.pitch] = mgClampAim(this.onMg, s.player.yaw, s.player.pitch);
      if (this.input.consumePressed('F3')) {
        this.showStats = !this.showStats;
        this.settings.showStats = this.showStats;
        this.hud.showDebug(this.showStats);
      }
      const board = s.kind === 'online' && this.input.down('Tab');
      this.hud.showScoreboard(board);
      // Live while held, a few times a second (the key check skips the DOM when nothing changed).
      if (board && (this.boardT -= frameDt) <= 0) {
        this.boardT = 0.25;
        const d = this.scoreboard();
        if (d) this.hud.board.update(d);
      } else if (!board) this.boardT = 0;
      if (this.input.consumePressed('Slash')) this.openChat(s);
      // Spectating: left / right click watches the next / previous player. (Consumed always, so an old click never
      // switches later.)
      const next = this.input.consumePressed('Mouse0'), prev = this.input.consumePressed('Mouse2');
      if ((next || prev) && this.specOn) this.specCycle(s, next ? 1 : -1);
      if (this.specOn && this.input.consumePressed('Space')) this.specFp = !this.specFp; // first person / bodycam
      const wheel = this.input.consumeWheel();
      if (!this.frozen(s)) {
        // Loadout: 1 primary, 2 secondary, 3 melee, 4 / 5 grenades, Q = last weapon, wheel cycles (skips used grenades).
        let want = -1;
        if (this.input.consumePressed('Digit1')) want = SLOT.primary;
        if (this.input.consumePressed('Digit2')) want = SLOT.secondary;
        if (this.input.consumePressed('Digit3')) want = SLOT.melee;
        if (this.input.consumePressed('Digit4')) want = SLOT.grenadeA;
        if (this.input.consumePressed('Digit5')) want = SLOT.grenadeB;
        if (this.input.consumePressed('Digit6')) want = SLOT.grenadeC;
        if (this.input.consumePressed('KeyQ')) want = this.lastSlot;
        if (wheel !== 0) {
          want = this.wantSlot;
          for (let i = 0; i < SLOT_COUNT; i++) {
            want = (want + Math.sign(wheel) + SLOT_COUNT) % SLOT_COUNT;
            if (this.slotUsable(s, want)) break;
          }
        }
        if (want >= 0 && want !== this.wantSlot && this.slotUsable(s, want)) this.selectSlot(want);
      }
    }

    // Fixed-step simulation. Online matches keep ticking while the menu is open
    // (the world doesn't pause) — we just send neutral input.
    const simStart = performance.now();
    const simulate = s && (!this.paused || s.kind === 'online');
    if (s && simulate) {
      this.acc += frameDt;
      let steps = 0;
      while (this.acc >= TICK_DT && steps < 8) {
        this.tick(s, TICK_DT);
        this.acc -= TICK_DT;
        steps++;
      }
      if (steps === 8) this.acc = 0; // spiral-of-death guard
    }
    const simMs = performance.now() - simStart;
    const alpha = simulate ? this.acc / TICK_DT : 1;

    if (s) this.updateCamera(s, alpha, frameDt);
    else this.updateMenuCamera(frameDt);
    this.sky.position.copy(this.camera.position);
    this.storm?.update(frameDt, this.camera.position);
    // Rain and thunder only while playing: the menu (and the pause screen) are quiet
    const audible = !!this.storm && this.inMatch && !this.paused;
    if (audible !== this.stormAudible) {
      this.stormAudible = audible;
      this.sfx.rain(audible, this.rainExposure);
    }
    // Molotov fires light their surroundings (flickering); then the brightest point lights go to the shaders
    if (s) {
      const tt = now / 1000;
      for (const a of s.nades.areas) {
        if (a.kind !== 'fire' || a.out) continue;
        const fade = Math.min(1, (a.duration - a.age) / 0.6, a.age / 0.3);
        const flick = 0.82 + 0.1 * Math.sin(tt * 23 + a.id) + 0.08 * Math.sin(tt * 37.3 + a.id * 2.1);
        pointLights.steady(`fire${a.id}`, a.x, a.y + 0.7, a.z, FIRE_COLOR, 5 * flick * Math.max(0, fade), 10);
      }
    }
    if (this.zworld) void this.sfx.zombiesOn(); // loads the horde's voices once (Zombies games only)
    this.zombies?.update(frameDt, this.camera.position);
    if (this.zombies && this.zombies.quakeShake > 0) this.shake = Math.max(this.shake, this.zombies.quakeShake); // the Major's entrance
    this.shellArcs?.update(frameDt, this.zhud.inWave, this.mapMid);
    this.zworld?.updateDrops(frameDt, this.camera.position);
    // The generators hum while they run: the bunker's once it's started, the command dugout's from the telephone on.
    const genOn = [!!this.zworld?.powerOn, (this.zfinale?.stage ?? 0) >= FIN_PHONE && (this.zfinale?.stage ?? 0) < FIN_WON];
    genOn.forEach((on, k) => {
      if (on === !!this.genHums[k]) return;
      if (on) {
        const b = k === 0 ? GENERATOR.box : FINALE.gen.box;
        this.genHums[k] = this.sfx.generatorHum((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2);
      } else {
        this.genHums[k]!.stop();
        this.genHums[k] = null;
      }
    });
    if (this.zfinale) {
      this.zfinale.update(frameDt, this.camera.position);
      const at = this.zfinale.heliAt;
      if (at && this.heliSound) this.heliSound.move(at.x, at.y, at.z);
    }
    if (this.zworld && s) {
      this.zworld.mgs.update(frameDt, this.onMg, s.player.yaw, s.player.pitch);
      // First person on a gun (owner, 2026-12-17): your own arms out to its spade grips.
      if (this.onMg >= 0 && s.alive) {
        const look = this.armsLook();
        if (look) this.mgArms.setSkin(look.tex, look.slim);
        this.zworld.mgs.grips(this.onMg, this.mgGripL, this.mgGripR);
        this.mgArms.reachWorld(this.mgGripL, this.mgGripR);
      } else this.mgArms.mesh.visible = false;
      this.zhud.setMg(this.onMg >= 0 && s.alive ? this.zworld.mgs.localHeat : null);
    }
    if (this.zworld) this.zombieFog();
    if (this.zworld && this.s?.net && this.s.alive) {
      // The E prompt: what's in reach (a downed teammate, a gate, a wall-buy).
      const s = this.s;
      const net = s.net!;
      const me = net.roster.get(net.myId);
      const downed: { name: string; x: number; y: number; z: number }[] = [];
      for (const id of this.zDownedIds) {
        if (id === net.myId) continue;
        const pos = s.remotes?.positionOf(id);
        if (pos) downed.push({ name: net.roster.get(id)?.name ?? 'them', x: pos.x, y: pos.y, z: pos.z });
      }
      this.zworld.tickRepair(s.player.feet, !this.zDowned && this.input.down('KeyE'), frameDt);
      this.breachMarks();
      this.zworld.aimAt(this.camera);
      this.zworld.between = !this.zhud.inWave && (this.zfinale?.stage ?? 0) < FIN_QUIET; // (the finale: the way up is open)
      this.zworld.setBunkerCrate((this.zfinale?.stage ?? 0) >= FIN_QUIET); // (the bunker's crate: unchained by the telephone)
      // The Crossing: in the gas, the screen goes sick; south of the north door while it comes, the card says go.
      const zw = this.zworld;
      if (zw.fogState !== 0 && this.camera.position.z > zw.fogFront) this.zGas = Math.max(this.zGas, 1.5);
      this.zhud.setCrossing(zw.fogState === 1 && this.camera.position.z > -6.4);
      const pr = this.zworld.prompt(s.player.feet, me?.loadout ?? [], s.weapon.loadout[s.weapon.st.slot]?.id ?? null, this.zhud.pointsNow, downed);
      // Hold to buy (owner, 2026-12-15): the bar fills while E is held on the same thing; the server does the buying.
      // Can't pay for it: no E, no bar, just what it is and what it costs (owner, 2026-12-16).
      if (pr?.hold && !pr.ok) { pr.key = ''; pr.hold = false; }
      const holdKey = pr?.hold ? pr.text : '';
      const eDown = this.input.down('KeyE') && !this.zDowned;
      if (!eDown) this.zHoldLatch = false;
      if (this.zfinale) this.zfinale.cranking = holdKey === 'Crank the field telephone' && eDown && !this.zHoldLatch;
      if (holdKey && eDown && !this.zHoldLatch) {
        if (holdKey !== this.zHoldKey) { this.zHoldKey = holdKey; this.zHoldT = 0; }
        this.zHoldT += frameDt;
        const need = pr!.holdTime ?? BUY_HOLD;
        pr!.progress = Math.min(1, this.zHoldT / need);
        if (this.zHoldT >= need) this.zHoldLatch = true; // done: like the server, nothing more until E is let go
      } else {
        this.zHoldKey = '';
        this.zHoldT = 0;
      }
      this.zhud.setPrompt(pr, this.zDowned);
    } else {
      this.zhud.setPrompt(null);
      if (this.zworld) this.zhud.setBreachMarks(this.zMarks, 0);
    }
    pointLights.update(frameDt);
    this.followShadow();
    this.lightViewmodel();

    s?.targets?.render(alpha);
    // End-of-match finale: world effects and other players run slowed (the net sim keeps real time).
    this.updateFinale(frameDt);
    const worldDt = frameDt * this.timeScale;
    s?.remotes?.update(worldDt, this.camera, s ? this.losFor(s) : null);
    if (s) this.updateGrenades(s, frameDt);
    // Audio listener follows the camera (other players' shots are positional).
    this.camera.getWorldDirection(this.tmpFwd);
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const cp = this.camera.position;
    this.sfx.setListener(cp.x, cp.y, cp.z, this.tmpFwd.x, this.tmpFwd.y, this.tmpFwd.z, this.tmpUp.x, this.tmpUp.y, this.tmpUp.z);
    this.effects.update(worldDt);
    if (s) {
      const look = this.vmLook();
      if (look) this.viewmodel.setArmsSkin(look.tex, look.slim);
      // Watching in first person: their movement sways the gun (from their state), not yours.
      const sf = this.specOwn ? (this.specBuf[this.specBuf.length - 1]?.[12] ?? 0) : 0;
      const speed = this.specOwn ? (this.specBuf[this.specBuf.length - 1]?.[21] ?? 0) : s.player.horizontalSpeed;
      this.viewmodel.update(frameDt, {
        ads: s.weapon.ads,
        speed,
        grounded: this.specOwn ? (sf & SPEC_F.GROUNDED) !== 0 : s.player.move.grounded,
        mouseDX: this.specOwn ? 0 : dx / Math.max(frameDt * 60, 0.25),
        mouseDY: this.specOwn ? 0 : dy / Math.max(frameDt * 60, 0.25),
        reload: s.weapon.reloading > 0 && s.weapon.gun ? reloadPhase(s.weapon.gun, s.weapon.reloading) : 0,
        shellReload: s.weapon.st.shellReloading,
        sliding: this.specOwn ? (sf & SPEC_F.SLIDING) !== 0 : s.player.move.slideTime > 0,
        sprinting: this.specOwn ? (sf & SPEC_F.SPRINTING) !== 0 && speed > 6 : s.player.move.sprinting && s.player.horizontalSpeed > 6,
      });
    }

    if (s) this.updateRails(s);
    gl.clear();
    gl.render(this.scene, this.camera);
    // (Watching in first person: their gun on screen, but not while they're dead: it goes with their cube burst.)
    if (s && (s.alive || (this.specOwn && !s.remotes?.isGone(this.specId))) && this.onMg < 0) {
      gl.clearDepth();
      if (lensActive() && !this.scoped) {
        // Lens pipeline: world → optic housing → copy the frame → gun + lenses. Lenses sample the copy (zoomed for 2×),
        // so they show the world and the optic's own housing but never the tube interior (backfaces) or the iron sights.
        const cam = this.viewmodel.camera;
        cam.layers.set(OPTIC_BODY_LAYER);
        gl.render(this.viewmodel.scene, cam);
        captureScene(gl);
        cam.layers.set(0);
        gl.render(this.viewmodel.scene, cam);
      } else {
        this.viewmodel.camera.layers.enableAll();
        gl.render(this.viewmodel.scene, this.viewmodel.camera);
      }
    }

    if (s && !this.paused) {
      const p = s.player;
      this.updateWeaponHud(s);
      this.hud.tick(frameDt);
      if (s.death) {
        const left = (s.death.respawnAt - performance.now()) / 1000;
        this.hud.setDeathTimer(left, left / COMBAT.respawnTime);
      }
      if (s.net) this.updateTeamHeads(s);
      // Alive: no killcam card or killer highlight, whatever path got us here (spawn message, match restart, rejoin).
      if (s.alive) {
        this.hud.hideDeathCard();
        s.remotes?.setHighlight(0);
      }
      // Minimap: from the camera (follows the killcam too); teammates + enemies who just fired; smoke / fire.
      const cam = this.camera.position;
      const myTeam = this.viewTeam(s);
      if (s.remotes && s.net && s.remotes.myTeam !== myTeam) {
        // Spectating (owner, 2026-12-18): colours from the watched player's side (their mates off-white, their enemies red).
        s.remotes.myTeam = myTeam;
        s.remotes.onRoster(s.net.roster);
        this.teamHeadsKey = '';
      }
      this.hud.minimap?.update(cam.x, cam.z, this.camera.rotation.y, myTeam, s.remotes ? s.remotes.forEachMarker : null, s.nades.areas);
      this.hud.setSpread(
        s.weapon.currentSpread({ speed: p.horizontalSpeed, grounded: p.move.grounded, crouched: p.move.crouched }),
        this.camera.fov,
        s.weapon.ads > 0.6,
        this.viewmodel.hasOptic,
      );
      // 1× optics: crisp reticle at the aim point once fully aimed (magnified lenses draw their own).
      const optic = this.opticInSlot(this.wantSlot);
      const ov = optic ? ATT_VISUALS[optic] : null;
      this.hud.setReticle(optic && ov && this.viewmodel.hasOptic && s.weapon.ads > 0.85 && (ov.lensZoom ?? 1) <= 1 && ov.reticle !== 'none' ? this.reticleFor(optic) : null);
      if (s.net) {
        this.hud.setPing(s.net.pingMs, s.net.roster.size);
        const m = s.net.match;
        if (m) {
          const results = m.phase === 'results';
          this.hud.setMatch(m.scores, s.net.remaining, m.killLimit, myTeam, results);
          if (results) this.hud.setResultsTimer(s.net.remaining);
        }
      }
    }
    this.updateStats(frameDt, simMs);
    this.renderer.adapt(frameDt * 1000);
  }

  // ---------------------------------------------------------------- spectating (docs/design/SPECTATOR.md)

  /**
   * Watching someone instead of playing: a spectator, or in Zombies dead until the next wave (once the death card has
   * had its moment). TDM's dead keep the killcam: they're back in 3 s.
   */
  private watchingNow(s: Session): boolean {
    const net = s.net;
    if (!net || s.alive) return false;
    if (net.spectating) return true;
    return !!this.zworld && (!s.death || performance.now() - s.death.t > SPEC_CAM.afterDeath);
  }

  /** Can player `id` be watched: someone else, playing (not watching too), and alive. */
  private specValid(s: Session, id: number): boolean {
    const net = s.net!;
    const e = net.roster.get(id);
    return !!e && id !== net.myId && !e.spec && !!s.remotes?.positionOf(id) && !s.remotes.isDead(id);
  }

  /** Watch the player nearest the camera (the one we were watching is gone or dead). */
  private specPick(s: Session) {
    let best = 0, bestD = Infinity;
    for (const id of s.net!.roster.keys()) {
      if (!this.specValid(s, id)) continue;
      const d = s.remotes!.positionOf(id)!.distanceToSquared(this.camera.position);
      if (d < bestD) (bestD = d), (best = id);
    }
    this.specId = best;
  }

  /** Left / right click: the next / previous player, in the roster's order. */
  private specCycle(s: Session, dir: number) {
    const ids = this.specIds;
    ids.length = 0;
    for (const id of s.net!.roster.keys()) if (this.specValid(s, id)) ids.push(id);
    if (!ids.length) return;
    const i = ids.indexOf(this.specId);
    this.specId = ids[i < 0 ? 0 : (i + dir + ids.length) % ids.length]!;
    this.specSnap = true;
  }

  private specOff(s: Session) {
    this.specExitFp(s);
    if (!this.specOn) return;
    s.net?.sendWatch(0, false); // nothing more about them, please
    this.specSent = -1;
    this.specOn = false;
    this.specSnap = true;
    this.hud.setSpectate(null);
    if (s.remotes) s.remotes.hideTagOf = 0;
  }

  /** The bodycam: behind their right shoulder, looking where they look, pulled in where a wall is in the way. */
  private specCamera(s: Session, dt: number) {
    const net = s.net!, remotes = s.remotes!;
    if (!this.specOn) {
      this.specOn = true;
      this.specSnap = true;
      this.specRetry = 0;
      this.input.consumePressed('Space'); // (a Space from before, e.g. while down in Zombies, mustn't flip the view)
      this.hud.hideDeathCard();
      remotes.setHighlight(0);
      if (this.scoped) {
        this.scoped = false;
        this.hud.setScoped(false);
      }
    }
    // TDM (owner, 2026-12-17): when the one you watch dies, the camera stays where they fell and picks them up again
    // when they respawn. Zombies' dead are out until the next wave, so there it moves on to someone else.
    const e = this.specId ? net.roster.get(this.specId) : undefined;
    const holding = !this.zworld && !!e && !e.spec && !this.specValid(s, this.specId);
    if (!holding && !this.specValid(s, this.specId) && (this.specRetry -= dt) <= 0) {
      this.specRetry = 0.25;
      this.specPick(s);
      this.specSnap = true;
    }
    if (this.specId !== this.specSent || this.specFp !== this.specSentFp) {
      if (this.specId !== this.specSent) {
        this.specBuf.length = 0;
        this.specExitFp(s); // (someone else: their kit, from scratch)
      }
      this.specSent = this.specId;
      this.specSentFp = this.specFp;
      net.sendWatch(this.specId, this.specFp); // the zombies around them; in first person their state too
    }
    remotes.hideTagOf = this.specId;
    const name = this.specId ? (net.roster.get(this.specId)?.name ?? '') : '';
    const fp = this.specFp && !!this.specId && this.specFirstPerson(s, dt); // (while they're dead: the last view holds)
    this.hud.setSpectate(name, holding ? 'RESPAWNING' : net.spectating ? 'ESC TO JOIN THE GAME' : 'BACK IN THE NEXT WAVE', net.spectating, fp);
    if (fp) return;
    this.specExitFp(s);
    this.setFov(this.fovCurrent + (this.settings.fov - this.fovCurrent) * Math.min(1, dt * 3));
    const v = this.specPose;
    if (!this.specId || !remotes.viewOf(this.specId, v)) return; // nobody to watch: the camera stays where it is
    if (this.specSnap) {
      this.specSnap = false;
      this.specYaw = v.yaw;
      this.specPitch = v.pitch;
    } else {
      // A touch of smoothing: their aim arrives 30 times a second.
      const k = Math.min(1, dt * SPEC_CAM.follow);
      let dyaw = v.yaw - this.specYaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      this.specYaw += dyaw * k;
      this.specPitch += (v.pitch - this.specPitch) * k;
    }
    const yaw = this.specYaw, pitch = this.specPitch;
    const px = v.pos.x, py = v.pos.y + (v.crouched ? PLAYER.crouchEye : PLAYER.standEye) + SPEC_CAM.up, pz = v.pos.z;
    const cp = Math.cos(pitch);
    const fx = -Math.sin(yaw) * cp, fy = Math.sin(pitch), fz = -Math.cos(yaw) * cp;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let dx = -fx * SPEC_CAM.back + rx * SPEC_CAM.side, dy = -fy * SPEC_CAM.back, dz = -fz * SPEC_CAM.back + rz * SPEC_CAM.side;
    const len = Math.hypot(dx, dy, dz);
    dx /= len; dy /= len; dz /= len;
    // Pulled in where the map is in the way (walls, trench sides, a low roof), a little short of it.
    const r = this.specRay;
    r.origin.x = px; r.origin.y = py; r.origin.z = pz;
    r.dir.x = dx; r.dir.y = dy; r.dir.z = dz;
    const hit = s.physics.world.castRay(r, len + 0.25, true, undefined, NOT_WIRE, s.player.colliderHandle);
    const dist = hit ? Math.max(0.15, Math.min(len, hit.timeOfImpact - 0.25)) : len;
    this.camera.position.set(px + dx * dist, py + dy * dist, pz + dz * dist);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }

  /**
   * The side the screen is coloured from: yours, or while you watch someone, theirs (owner, 2026-12-18: their mates
   * off-white, their enemies red, the score from their side, as if you were them).
   */
  private viewTeam(s: Session): number {
    const net = s.net;
    if (!net) return 0;
    const watched = this.specOn && this.specId ? net.roster.get(this.specId) : undefined;
    return watched && !watched.spec ? watched.team : (net.roster.get(net.myId)?.team ?? 0);
  }

  /** The arms (and HUD head) on screen: yours, or the watched player's in first person. */
  private vmLook(): { tex: THREE.Texture; slim: boolean } | null {
    const s = this.s;
    if (this.specOwn && s?.net) return skinStore.look(this.specId, s.net.roster.get(this.specId)?.team ?? 0);
    return this.armsLook();
  }

  /**
   * The watched player at render tick `rt` from their 60 Hz states, into specView (position, aim, ADS, punch
   * interpolated); returns the state at or before `rt` for everything else. Null with nothing to show.
   */
  private specSampleAt(rt: number): SpecStateMsg | null {
    const b = this.specBuf;
    if (!b.length) return null;
    let a = b[0]!, c = b[b.length - 1]!;
    if (rt >= c[0]) a = c;
    else
      for (let i = 0; i < b.length - 1; i++) {
        if (b[i]![0] <= rt && b[i + 1]![0] >= rt) {
          a = b[i]!;
          c = b[i + 1]!;
          break;
        }
      }
    let t = c[0] === a[0] ? 0 : (rt - a[0]) / (c[0] - a[0]);
    t = Math.max(0, Math.min(1, t));
    if (Math.hypot(c[2] - a[2], c[4] - a[4]) > 5) t = 0; // a respawn / teleport: no slide across the map
    const v = this.specView;
    v.x = a[2] + (c[2] - a[2]) * t;
    v.y = a[3] + (c[3] - a[3]) * t;
    v.z = a[4] + (c[4] - a[4]) * t;
    const dyaw = Math.atan2(Math.sin(c[5] - a[5]), Math.cos(c[5] - a[5]));
    v.yaw = a[5] + dyaw * t;
    v.pitch = a[6] + (c[6] - a[6]) * t;
    v.ads = a[13] + (c[13] - a[13]) * t;
    v.punchPitch = a[14] + (c[14] - a[14]) * t;
    v.punchYaw = a[15] + (c[15] - a[15]) * t;
    return a;
  }

  /**
   * First person (docs/design/SPECTATOR.md): their eyes, their gun on screen, their ammo and health on the HUD. Their
   * weapon is mirrored into s.weapon (yours waits in specOwn), so the HUD and the viewmodel read it like your own.
   * False when there's nothing from the server yet (the bodycam shows meanwhile).
   */
  private specFirstPerson(s: Session, dt: number): boolean {
    const net = s.net!, remotes = s.remotes!;
    const rt = remotes.renderTick; // (the same clock everyone else is drawn on; 0 before the first snapshot)
    const a = rt === 0 ? null : this.specSampleAt(rt);
    const e = net.roster.get(this.specId);
    if (!a || !e) return false;
    if (!this.specOwn) {
      this.specOwn = { weapon: s.weapon, wantSlot: this.wantSlot, railOn: this.railOn };
      this.specMirror ??= new Weapon(s.physics);
      s.weapon = this.specMirror;
      this.specKitKey = '';
      this.specHp = -1;
      this.viewmodel.setHidden(false);
    }
    remotes.hideBodyOf = this.specId;
    const w = s.weapon, st = w.st, slot = a[8], flags = a[12];
    // Their kit (guns, attachments, grenades): from the roster, rebuilt when it changes.
    const key = `${e.loadout.join()}|${JSON.stringify(e.att)}|${e.nades.join()}`;
    let reselect = false;
    if (key !== this.specKitKey) {
      this.specKitKey = key;
      this.specAtt = e.att;
      w.setLoadout(e.loadout, modsFrom(e.att), e.nades);
      reselect = true;
    }
    st.mags[slot] = a[9];
    st.reserve[slot] = a[10];
    st.reloading = a[11];
    st.shellReloading = (flags & SPEC_F.SHELL) !== 0;
    st.cook = a[16];
    st.mags[3] = a[17];
    st.mags[4] = a[18];
    st.mags[5] = a[19];
    st.modes[slot] = FIRE_MODES[a[20]] ?? 'semi';
    const v = this.specView;
    st.ads = v.ads;
    st.punchPitch = v.punchPitch;
    st.punchYaw = v.punchYaw;
    st.slot = slot;
    if (slot !== this.specSlot || reselect) {
      this.specSlot = slot;
      this.selectSlot(slot, true); // their gun on screen (with its draw)
    }
    this.railOn = (flags & SPEC_F.RAIL_ON) !== 0;
    // Knife swings and grenades: the same animations as yours.
    const swing = (flags & SPEC_F.SWING) !== 0;
    if (swing && !this.specSwing) this.viewmodel.onSwing((flags & SPEC_F.STAB) !== 0);
    this.specSwing = swing;
    const cooking = a[16] >= 0;
    if (cooking && !this.specCook) this.viewmodel.onPinPull();
    else if (!cooking && this.specCook && w.def.kind === 'grenade') this.viewmodel.onThrow();
    this.specCook = cooking;
    if (a[7] !== this.specHp) {
      this.specHp = a[7];
      this.hud.setHealth(a[7], s.maxHp);
    }
    // The camera: their eyes (crouching eases down like yours), their aim plus the gun's kick.
    this.specCrouch += (((flags & SPEC_F.CROUCHED) !== 0 ? 1 : 0) - this.specCrouch) * Math.min(1, dt * 12);
    const eye = PLAYER.standEye + (PLAYER.crouchEye - PLAYER.standEye) * this.specCrouch - ((flags & SPEC_F.DOWNED) !== 0 ? 0.9 : 0);
    const kick = punchRad(st);
    this.camera.position.set(v.x, v.y + eye, v.z);
    this.camera.rotation.set(v.pitch + kick.pitch + this.punch, v.yaw + kick.yaw, 0, 'YXZ');
    this.punch = Math.max(0, this.punch - dt * 0.25);
    const sliding = (flags & SPEC_F.SLIDING) !== 0, sprinting = (flags & SPEC_F.SPRINTING) !== 0 && a[21] > 6;
    const scoped = !!this.weaponDef.scope && st.ads > 0.85 && !this.paused;
    if (scoped !== this.scoped) {
      this.scoped = scoped;
      this.viewmodel.setHidden(scoped);
      this.hud.setScoped(scoped);
    }
    const fovTarget = this.settings.fov * this.fovMul(s) * (scoped ? 1 : sliding ? 1.06 : sprinting ? 1.04 : 1);
    this.setFov(this.fovCurrent + (fovTarget - this.fovCurrent) * Math.min(1, dt * 16));
    return true;
  }

  /** Back from first person: your own weapon, slot and rail; their body and your health as they were. */
  private specExitFp(s: Session) {
    const own = this.specOwn;
    if (!own) return;
    this.specOwn = null;
    this.specAtt = null;
    this.specSlot = -1;
    s.weapon = own.weapon;
    this.railOn = own.railOn;
    this.selectSlot(own.wantSlot, true);
    if (s.remotes) s.remotes.hideBodyOf = 0;
    if (this.scoped) {
      this.scoped = false;
      this.hud.setScoped(false);
    }
    this.specSwing = this.specCook = false;
    this.hud.setHealth(s.hp, s.maxHp);
  }

  /** A shot by the player we watch in first person: from the gun on screen, with its sound up close. */
  private specShot(s: Session, m: ShotMsg) {
    const end = new THREE.Vector3(m[3], m[4], m[5]);
    const quiet = s.weapon.suppressed;
    const muzzle = this.muzzleWorld();
    this.effects.tracer(muzzle, end, quiet);
    s.nades.carve(muzzle, end);
    if (m[6] !== 0 || m[7] !== 0 || m[8] !== 0) this.effects.impact(end, new THREE.Vector3(m[6], m[7], m[8]));
    const now = performance.now();
    if (this.lastRemoteShot.get(this.specId) !== undefined && now - this.lastRemoteShot.get(this.specId)! < 30) return; // (pellets)
    this.lastRemoteShot.set(this.specId, now);
    this.viewmodel.onShot();
    this.punch = Math.min(0.02, this.punch + 0.006);
    pointLights.flash(muzzle.x, muzzle.y, muzzle.z, MUZZLE_COLOR, quiet ? 0.5 : 3.2, quiet ? 4 : 9, 0.07);
    this.sfx.shot(s.weapon.def.id, quiet);
  }

  private updateCamera(s: Session, alpha: number, frameDt: number) {
    const p = s.player;
    if (this.zResults) return this.updateMenuCamera(frameDt); // (Zombies' results: the menu's view of the map)
    if (this.zfinale?.cutCamera(this.camera, frameDt)) { this.fovCurrent = this.camera.fov; return; } // the extraction
    if (this.watchingNow(s)) return this.specCamera(s, frameDt);
    if (this.specOn) this.specOff(s);
    if (!s.alive && s.death) {
      // Killcam: from where you died, turn to look at your killer (live).
      const d = s.death;
      const eyeY = d.at.y + PLAYER.standEye + 0.3;
      this.camera.position.set(d.at.x, eyeY, d.at.z);
      const k = s.remotes?.positionOf(d.killer);
      if (k) {
        const dx = k.x - d.at.x, dz = k.z - d.at.z, dy = k.y + 1.2 - eyeY;
        const yaw = Math.atan2(-dx, -dz);
        const pitch = Math.atan2(dy, Math.hypot(dx, dz));
        let dyaw = yaw - this.killcamYaw;
        dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
        const t = Math.min(1, frameDt * 4);
        this.killcamYaw += dyaw * t;
        this.killcamPitch += (pitch - this.killcamPitch) * t;
      }
      this.camera.rotation.set(this.killcamPitch, this.killcamYaw, 0, 'YXZ');
      this.setFov(this.fovCurrent + (this.settings.fov * 0.8 - this.fovCurrent) * Math.min(1, frameDt * 3));
      if (this.scoped) {
        this.scoped = false;
        this.hud.setScoped(false);
      }
      return;
    }
    p.eyePosition(alpha, frameDt, this.tmpEye);
    this.landDip = Math.max(0, this.landDip - frameDt * 0.6);
    this.punch = Math.max(0, this.punch - frameDt * 0.25);
    this.camera.position.copy(this.tmpEye);
    this.camera.position.y -= Math.sin(Math.min(1, this.landDip * 6) * Math.PI) * this.landDip;
    this.mudSink += ((this.inMud ? DEEP_MUD.sink : 0) - this.mudSink) * Math.min(1, frameDt * 4);
    this.camera.position.y -= this.mudSink;
    const sliding = p.move.slideTime > 0;
    this.camRoll += ((sliding ? -0.05 : 0) - this.camRoll) * Math.min(1, frameDt * 10);
    // CS view punch (recoil kick) is part of the weapon state: the camera shows it, bullets follow it.
    const kick = punchRad(s.weapon.st);
    this.shake = Math.max(0, this.shake - frameDt * this.shake * 6 - frameDt * 0.01);
    const shX = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const shY = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    this.camera.rotation.set(p.pitch + kick.pitch + this.punch + shX, p.yaw + kick.yaw + shY, this.camRoll, 'YXZ');
    const sprinting = p.move.sprinting && p.horizontalSpeed > 6;
    // Scoped snipers: overlay + strong zoom once fully aimed; everything else: mild ADS zoom.
    // Sniper scopes: full-screen scope overlay + strong zoom once fully aimed.
    const scoped = !!this.weaponDef.scope && s.weapon.ads > 0.85 && !this.paused;

    if (scoped !== this.scoped) {
      this.scoped = scoped;
      this.viewmodel.setHidden(scoped);
      this.hud.setScoped(scoped);
    }
    const fovTarget = this.settings.fov * this.fovMul(s) * (scoped ? 1 : sliding ? 1.06 : sprinting ? 1.04 : 1);
    this.setFov(this.fovCurrent + (fovTarget - this.fovCurrent) * Math.min(1, frameDt * 16));
  }

  /** Slow orbit over the map behind the main menu. */
  private updateMenuCamera(frameDt: number) {
    this.menuOrbit += frameDt * 0.05;
    const r = 30;
    this.camera.position.set(Math.sin(this.menuOrbit) * r, 14, Math.cos(this.menuOrbit) * r);
    this.camera.lookAt(0, 1.5, 0);
    this.setFov(70);
  }

  private setFov(fov: number) {
    this.fovCurrent = fov;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Model/scope info of the weapon in hand. */
  get weaponDef(): WeaponVisual {
    const s = this.s;
    return visualFor(s ? s.weapon.loadout[this.wantSlot]!.id : 'kv47');
  }

  /** Field-of-view multiplier for the current aim state (also scales mouse sensitivity). */
  private fovMul(s: Session): number {
    const scope = this.weaponDef.scope;
    if (scope && this.scoped) return scope.zoom;
    // An optic sets the aim zoom (dots 1×, magnified 2×, scopes 4–6×); otherwise the gun's own.
    const optic = this.opticInSlot(this.wantSlot);
    const adsFov = optic ? (ATTACHMENTS[optic]?.adsFov ?? 1) : (s.weapon.gun?.adsFov ?? 1);
    return 1 - s.weapon.ads * (1 - adsFov);
  }

  /**
   * Zombies (owner, 2026-12-16): slot 1 is empty until you get a gun (the sim keeps a knife there as a placeholder): 1
   * does nothing, you start on the pistol (2), the knife is on 3.
   */
  private emptyPrimary(s: Session, slot: number): boolean {
    return slot === SLOT.primary && !!this.zworld && s.weapon.loadout[0]?.kind !== 'gun';
  }

  /** A slot you can switch to (grenade slots only while you still have that grenade). */
  private slotUsable(s: Session, slot: number): boolean {
    if (this.emptyPrimary(s, slot)) return false;
    const d = s.weapon.loadout[slot];
    return !!d && (d.kind !== 'grenade' || (s.weapon.st.mags[slot] ?? 0) > 0);
  }

  /** Switch to a loadout slot (0 primary, 1 secondary, 2 melee, 3 / 4 grenades): viewmodel + HUD; the sim switches via the input. */
  selectSlot(slot: number, silent = false) {
    if (this.s && this.emptyPrimary(this.s, slot)) slot = SLOT.secondary; // (nothing on 1: the pistol)
    if (slot !== this.wantSlot) this.lastSlot = this.wantSlot;
    this.wantSlot = slot;
    const s = this.s;
    const id = s ? s.weapon.loadout[slot]!.id : 'kv47';
    const optic = this.opticInSlot(slot);
    this.viewmodel.setReticle(optic ? this.reticleFor(optic) : null);
    this.vmReady = this.viewmodel.setWeapon(visualFor(id), !!s?.weapon.st.suppressed[slot], optic, s?.weapon.st.grip[slot] || null, s?.weapon.st.rail[slot] || null);
    if (s) this.hud.setLoadout(s.weapon.loadout, this.emptyPrimary(s, SLOT.primary));
    this.hud.setSlot(slot, !silent);
    if (!silent) this.sfx.dry();
  }

  /**
   * Heads beside the score (Valorant-style): your team on the left, enemies on the right; dead ones greyed, your
   * teammates with their respawn countdown. Rebuilt when the line-up or a skin changes, states updated each frame.
   */
  private updateTeamHeads(s: Session) {
    const net = s.net!;
    // Rebuild only when the roster changed (onRoster clears the key) or a skin finished loading.
    if (!this.teamHeadsKey || this.teamHeadsSkins !== skinStore.version) {
      const myTeam = this.viewTeam(s);
      const me = this.specOn && this.specId ? this.specId : net.myId;
      const key = `${me}|${myTeam}|${skinStore.version}|${[...net.roster.values()].map((r) => `${r.id}:${r.spec ? 's' : r.team}`).join(',')}`;
      this.teamHeadsKey = key;
      this.teamHeadsSkins = skinStore.version;
      const left: { id: number; url: string; me: boolean }[] = [], right: { id: number; url: string }[] = [];
      for (const r of net.roster.values()) {
        if (r.spec) continue; // spectators are on neither side
        const url = headUrl(skinStore.look(r.id, r.team).tex);
        if (r.team === myTeam) left.push({ id: r.id, url, me: r.id === me });
        else right.push({ id: r.id, url });
      }
      this.hud.setTeamHeads(key, left, right);
    }
    this.headPass.s = s;
    this.headPass.now = performance.now();
    net.roster.forEach(this.updateHead);
  }

  /** Begin the finale: queue the losing team's living players (nearest first), slow time. */
  private startFinale(s: Session, winner: number, data: ResultsData) {
    const net = s.net!;
    const loser = winner < 0 ? -1 : 1 - winner;
    const cam = this.camera.position;
    const queue: { id: number; d: number }[] = [];
    for (const r of net.roster.values()) {
      if (r.team !== loser) continue;
      if (r.id === net.myId) {
        if (s.alive) queue.push({ id: r.id, d: -1 }); // you go first if you lost (it's your screen)
        continue;
      }
      if (s.remotes?.isDead(r.id)) continue;
      const p = s.remotes?.positionOf(r.id);
      if (p) queue.push({ id: r.id, d: p.distanceTo(cam) });
    }
    queue.sort((a, b) => a.d - b.d);
    const t0 = performance.now(), first = 600, gap = 320;
    this.finale = {
      s,
      t: t0,
      queue: queue.map((q, i) => ({ id: q.id, at: t0 + first + i * gap })),
      show: t0 + first + Math.max(0, queue.length - 1) * gap + (queue.length ? 1400 : 900),
      data,
      me: false,
    };
  }

  /** Each frame: ease time down, blow up whoever is due, then bring up the results. */
  private updateFinale(frameDt: number) {
    const f = this.finale;
    if (!f) {
      if (this.timeScale < 1) this.timeScale = Math.min(1, this.timeScale + frameDt * 1.5);
      return;
    }
    const now = performance.now();
    this.timeScale += (FINALE_SLOWMO - this.timeScale) * Math.min(1, frameDt * 3);
    while (f.queue.length && f.queue[0]!.at <= now) this.blowUp(f, f.queue.shift()!.id);
    if (now >= f.show) {
      this.finale = null;
      this.hud.showResults(f.data);
      this.onResultsPhase(true);
    }
  }

  /** One player goes: their skin-coloured cubes, burst harder than a normal death; hidden until the next match. */
  private blowUp(f: NonNullable<typeof this.finale>, id: number) {
    const s = f.s;
    const net = s.net!;
    const team = net.roster.get(id)?.team ?? 0;
    const at = this.boomPos;
    if (id === net.myId) {
      const p = s.player.feet;
      at.set(p.x, p.y, p.z);
      this.viewmodel.setHidden(true);
      this.shake = Math.max(this.shake, 0.09);
      f.me = true;
    } else {
      const p = s.remotes?.positionOf(id);
      if (!p) return;
      at.copy(p);
      s.remotes!.blown.add(id);
    }
    // Their own death burst (skin-coloured cubes), just harder: more cubes, flung further (owner: no grenade blast).
    this.effects.cubeBurst(this.finaleAt.set(at.x, at.y + 0.2, at.z), skinStore.palette(id, team), FINALE_BURST);
    const d = this.camera.position.distanceTo(at);
    this.sfx.land(Math.max(3, 14 - d * 0.35)); // a heavy thud, quieter the further away
    if (d < 25) this.shake = Math.max(this.shake, 0.02 + 0.05 * (1 - d / 25));
  }

  /** Next match (or leaving): everyone visible again, normal time. */
  private endFinale(s: Session) {
    this.finale = null;
    s.remotes?.blown.clear();
    if (s.alive) this.viewmodel.setHidden(false);
  }

  /**
   * `/` → chat box; online it goes to everyone in the room, in practice it just shows. A line starting with "/" is a
   * command (shared/commands.ts): online the server runs it (games hosted with cheats on), in practice we do.
   */
  private openChat(s: Session) {
    this.announcer ??= new Announcer(this.hud, this.sfx);
    this.input.setTyping(true);
    // (Host-only cheats: only the host gets the command hints.)
    const m = s.net?.match;
    const cheats = !s.net || (!!m?.cheats && (!m.cheatsHost || s.net.isHost));
    this.hud.openChat(
      (text) => {
        if (text.startsWith('/')) {
          if (!s.net) return this.practiceCmd(s, text);
          if (/^\/give\b/i.test(text)) this.giveAt = performance.now();
          return s.net.sendCmd(text);
        }
        if (s.net) s.net.sendChat(text);
        else this.announcer.chat(0, text, new Map(), 0, this.hudHeadTex ? headUrl(this.hudHeadTex) : '');
      },
      () => this.input.setTyping(false),
      cheats ? { placeholder: 'Say something · start with / for commands', suggest: (v) => this.cmdSuggest(s, v) } : {},
    );
  }

  /** Chat-command cheats on you (the server's 'cheat' online; practice keeps its own). */
  private cheat: CheatFlags = noCheats();
  /** When you last sent /give (the gun it puts in your hands is taken out). */
  private giveAt = 0;

  /** Your cheats into the body (flight, speed) and the weapon (grenade counts), and the tags over your health. */
  private applyCheats(s: Session) {
    const c = this.cheat;
    s.player.body.canFly = c.fly;
    s.player.body.speedScale = c.speed;
    const w = s.weapon;
    if (c.nades) for (let k = 3; k < w.loadout.length; k++) if (w.loadout[k]?.kind === 'grenade' && (w.st.mags[k] ?? 0) <= 0) w.st.mags[k] = 1;
    const tags: string[] = [];
    if (c.god) tags.push('GOD');
    if (c.fly) tags.push('FLY');
    if (c.ammo) tags.push('AMMO');
    if (c.nades) tags.push('NADES');
    if (c.speed !== 1) tags.push(`${c.speed}x SPEED`);
    this.hud.setCheats(tags);
  }

  /** A line in the event log from the game (a command's answer). */
  private sysLine(ok: boolean, text: string) {
    this.hud.event(`<span class="ev-sys${ok ? '' : ' bad'}">${escHtml(text)}</span>`, ok ? 9000 : 6000);
    if (!ok) this.sfx.denied();
  }

  /** The list under the chat box: commands matching what's typed, then their argument (players, guns, bot skills). */
  private cmdSuggest(s: Session, value: string): ChatSuggest[] {
    const net = s.net;
    const where = net ? (net.lastZHud !== null ? 'zombies' : 'tdm') : 'practice';
    const isHost = !net || net.match?.hostId === net.myId;
    const list = commandsFor(where).filter((c) => c.scope === 'self' || isHost);
    const v = value.slice(1);
    const sp = v.indexOf(' ');
    const line = (c: (typeof list)[number]) =>
      `<b>/${c.name}</b>${c.usage ? ` <u>${escHtml(c.usage)}</u>` : ''}<small>${escHtml(c.desc)}</small>${c.scope === 'host' ? '<em>HOST</em>' : ''}`;
    if (sp < 0) {
      const k = v.toLowerCase();
      return list.filter((c) => c.name.startsWith(k)).slice(0, 9).map((c) => ({ html: line(c), insert: `/${c.name}${c.usage ? ' ' : ''}` }));
    }
    const c = list.find((x) => x.name === v.slice(0, sp).toLowerCase());
    if (!c?.arg) return [];
    const arg = v.slice(sp + 1).toLowerCase();
    let opts: { label: string; sub?: string }[];
    if (c.arg === 'gun') opts = [...(this.zworld ? [{ label: 'stim', sub: 'A stim (Zombies)' }] : []), ...CHEAT_GUNS.map((g) => ({ label: g.id, sub: g.name }))];
    else if (c.arg === 'bots') opts = BOT_WORDS.map((w) => ({ label: w }));
    else if (c.arg === 'player' && net) opts = [...net.roster.values()].filter((r) => c.name !== 'tp' || r.id !== net.myId).map((r) => ({ label: r.name, sub: r.bot ? 'bot' : undefined }));
    else return [{ html: line(c), insert: value }];
    return opts
      .filter((o) => o.label.toLowerCase().startsWith(arg) || !!o.sub?.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(arg.replace(/[^a-z0-9]/g, '')))
      .slice(0, 9)
      .map((o) => ({ html: `<b>${escHtml(o.label)}</b>${o.sub ? `<small>${escHtml(o.sub)}</small>` : ''}`, insert: `/${c.name} ${o.label}` }));
  }

  /** Practice: the commands that make sense offline, run right here. */
  private practiceCmd(s: Session, text: string) {
    const cmd = parseCommand(text);
    const def = cmd && findCommand(cmd.name);
    if (!cmd || !def?.practice) return this.sysLine(false, `There's no /${cmd?.name ?? ''} in practice. Try /help`);
    const c = this.cheat;
    const say = (t: string) => this.hud.event(`<span class="ev-cmd">${escHtml(t)}</span>`, 6000);
    switch (def.name) {
      case 'help':
        return this.sysLine(true, `Practice: ${commandsFor('practice').map((x) => `/${x.name}`).join('  ')}`);
      case 'fly':
      case 'ammo':
      case 'nades': {
        const k = def.name;
        c[k] = !c[k];
        this.applyCheats(s);
        return say(`/${k} ${c[k] ? 'on' : 'off'}`);
      }
      case 'creative': {
        // Practice has no damage, so fly, ammo and grenades (all on; if they already all are, all off).
        const on = !(c.fly && c.ammo && c.nades);
        c.fly = c.ammo = c.nades = on;
        this.applyCheats(s);
        return say(`/creative ${on ? 'on' : 'off'}`);
      }
      case 'speed': {
        const n = cmd.args[0] ? Number(cmd.args[0]) : 1;
        if (!Number.isFinite(n)) return this.sysLine(false, `Needs a number: /speed ${def.usage}`);
        c.speed = Math.round(Math.max(SPEED_RANGE[0], Math.min(SPEED_RANGE[1], n)) * 100) / 100;
        this.applyCheats(s);
        return say(c.speed === 1 ? '/speed back to normal' : `/speed ${c.speed}x`);
      }
      case 'give': {
        const gun = findGun(cmd.rest);
        if (!gun) return this.sysLine(false, cmd.rest ? `No gun called "${cmd.rest}"` : 'Which gun? /give <gun>');
        const slot = gun.class === 'pistol' ? 1 : 0;
        const ids: Ids = [s.weapon.loadoutIds[0]!, s.weapon.loadoutIds[1]!];
        ids[slot] = gun.id;
        s.weapon.setLoadout(ids);
        this.applyCheats(s);
        this.wantSlot = slot;
        this.selectSlot(slot, true);
        this.onLoadoutChanged();
        return say(`/give ${gun.name}`);
      }
      case 'kill': {
        const sp = this.map.spawns[0]!;
        s.player.spawn(...sp.p, THREE.MathUtils.degToRad(sp.yaw));
        return say('/kill');
      }
    }
  }

  /**
   * Bottom HUD each frame (docs/design/HUD.md → Health, Weapon HUD): your head, the slot list / grenade counts, the
   * weapon in hand with its attachments, ammo / reload. Hud only touches the DOM when something changed.
   */
  private updateWeaponHud(s: Session) {
    const w = s.weapon, st = w.st, slot = st.slot;
    const look = this.vmLook();
    if (look && look.tex !== this.hudHeadTex) {
      this.hudHeadTex = look.tex;
      this.hud.setHead(headUrl(look.tex));
    }
    this.hud.setLoadout(w.loadout, this.emptyPrimary(s, SLOT.primary)); // (Zombies: slot 1 empty until a gun)
    this.hud.hideNades(this.zworld ? ZOMBIES_NADES.hidden : NO_HIDDEN_NADES); // Zombies: frag + molotov only
    const practice = s.kind === 'practice';
    for (let i = 0; i < w.loadout.length; i++) {
      if (w.loadout[i]!.kind === 'grenade') this.hud.setNadeCount(i, practice ? -1 : (st.mags[i] ?? 0));
    }
    const def = w.loadout[slot];
    const gun = w.gun;
    if (gun) {
      const full = w.reloading > 0 && !st.shellReloading; // shell reloads count up round by round instead
      const spare = w.st.reserve[w.st.slot] ?? -1; // Zombies: spare rounds instead of the magazine size
      // The Twins (owner, 2026-12-16): each gun's rounds, left | right (they fire right, left, right...).
      const fired = gun.magSize - w.mag;
      const split: [number, number] | undefined = gun.dual ? [gun.magSize / 2 - Math.floor(fired / 2), gun.magSize / 2 - Math.ceil(fired / 2)] : undefined;
      this.hud.setAmmo(w.mag, spare >= 0 ? spare : this.zworld ? Infinity : gun.magSize, full ? Math.min(1, 1 - w.reloading / gun.reloadTime) : -1, gun.magSize, split);
      this.hud.setFireMode(w.mode);
    } else if (def?.kind === 'grenade') {
      this.hud.setAmmo(practice ? -1 : (st.mags[slot] ?? 0), -1);
      this.hud.setFireMode(def.cook ? 'cook' : 'throw');
    } else {
      this.hud.setAmmo(0, 0);
      this.hud.setFireMode('');
    }
    let mask = 0;
    if (slot < 2) {
      if (this.opticInSlot(slot)) mask |= ATT_BIT.optic;
      if (st.suppressed[slot]) mask |= ATT_BIT.suppressor;
      if (st.grip[slot]) mask |= ATT_BIT.grip;
      const rail = ATTACHMENTS[st.rail[slot] ?? '']?.kind;
      if (rail === 'laser') mask |= ATT_BIT.laser;
      else if (rail === 'light') mask |= ATT_BIT.light;
      if (this.railOn) mask |= ATT_BIT.railOn;
    }
    this.hud.setAttachments(mask);
  }

  /** Current loadout ids (settings) — what the loadout screen shows as selected. */
  get loadoutIds(): LoadoutIds {
    return this.settings.loadout;
  }

  /** Called by the loadout screen. Saves the choice; applies now if allowed, otherwise on respawn. */
  pickLoadout(ids: LoadoutIds) {
    this.settings.loadout = [ids[0], ids[1]];
    const s = this.s;
    if (!s) return;
    if (s.kind === 'practice') {
      s.weapon.setLoadout(ids, modsFrom(this.loadoutAtt()));
      this.selectSlot(this.wantSlot, true);
    } else {
      s.net?.sendLoadout(ids);
      s.net?.sendAttach(this.loadoutAtt()); // the new guns' saved attachments
    }
    this.onLoadoutChanged();
  }

  /** Current grenade picks (settings) — keys 4 / 5. */
  get nadeIds(): GrenadeIds {
    return this.settings.nades;
  }

  /** Called by the loadout screen: new grenade picks. Saves them; applies now if allowed, otherwise on respawn. */
  pickNades(ids: GrenadeIds) {
    this.settings.nades = copyNades(ids);
    const s = this.s;
    if (!s) return;
    if (s.kind === 'practice') {
      s.weapon.setLoadout(s.weapon.loadoutIds, s.weapon.mods, ids);
      this.selectSlot(this.slotUsable(s, this.wantSlot) ? this.wantSlot : SLOT.primary, true);
    } else s.net?.sendNades(ids);
    this.onLoadoutChanged();
  }

  /** Health per player here (room setting online, 100 in practice). */
  get roomMaxHp(): number {
    return this.s?.maxHp ?? COMBAT.maxHp;
  }

  /** Saved attachments for a gun (validated against its slots). */
  attachmentsFor(gunId: string): AttachmentSet {
    const d = WEAPONS[gunId];
    return d?.kind === 'gun' ? sanitizeAttachments(d.slots, this.settings.attachments[gunId]) : {};
  }

  /** Attachments for the saved loadout's [primary, secondary] (sent to the server). */
  loadoutAtt(): [AttachmentSet, AttachmentSet] {
    return [this.attachmentsFor(this.settings.loadout[0]), this.attachmentsFor(this.settings.loadout[1])];
  }

  /** Optic on the gun in a loadout slot of the weapons in hand. */
  private opticInSlot(slot: number): string | null {
    const s = this.s;
    if (!s || slot > 1) return null;
    if (this.specAtt) return this.specAtt[slot as 0 | 1]?.optic || null; // watching in first person: their sight
    // Zombies: the sight the game put on it (server mods), not your saved loadout's.
    if (this.zworld) return s.weapon.mods.optic[slot] || null;
    return this.attachmentsFor(s.weapon.loadout[slot]!.id).optic ?? null;
  }

  /** The reticle chosen for an optic (or its default: the optic's own style, red). Null for optics without one. */
  reticleFor(opticId: string): ReticleChoice | null {
    const v = ATT_VISUALS[opticId];
    if (!v || v.reticle === 'none') return null;
    return this.settings.reticles[opticId] ?? { shape: v.reticle, color: 'red' };
  }

  /** Tablet: change an optic's reticle shape and/or colour (cosmetic, applies at once). */
  pickReticle(opticId: string, r: Partial<ReticleChoice>) {
    const cur = this.reticleFor(opticId);
    if (!cur) return;
    this.settings.reticles = { ...this.settings.reticles, [opticId]: { ...cur, ...r } };
    if (this.opticInSlot(this.wantSlot) === opticId) this.viewmodel.setReticle(this.reticleFor(opticId));
    this.onLoadoutChanged();
  }

  /** Show the stat attachments of the gun in hand after a change (suppressor, foregrip); click + toast if they changed. */
  private applyMods(before: WeaponMods) {
    const s = this.s;
    if (!s) return;
    const slot = s.weapon.st.slot;
    void this.viewmodel.setSuppressed(s.weapon.suppressed);
    void this.viewmodel.setGrip(s.weapon.grip || null);
    void this.viewmodel.setRail(s.weapon.rail || null);
    if (this.zworld) void this.viewmodel.setOptic(this.opticInSlot(this.wantSlot)); // a bought gun comes with its sight
    const supChanged = s.weapon.suppressed !== !!before.suppressed[slot];
    const gripChanged = s.weapon.grip !== (before.grip[slot] ?? '');
    const railChanged = s.weapon.rail !== (before.rail[slot] ?? '');
    if (supChanged || gripChanged || railChanged) this.sfx.attach();
    if (supChanged) this.hud.flashToast(s.weapon.suppressed ? 'SUPPRESSOR ON' : 'SUPPRESSOR OFF');
    else if (gripChanged) this.hud.flashToast(s.weapon.grip ? `${ATTACHMENTS[s.weapon.grip]?.name ?? 'GRIP'} ON`.toUpperCase() : 'GRIP OFF');
    else if (railChanged) this.hud.flashToast(s.weapon.rail ? `${ATTACHMENTS[s.weapon.rail]?.name ?? 'RAIL'} ON`.toUpperCase() : 'RAIL OFF');
  }

  /**
   * Tablet customization: set (or clear) a gun's attachment. Optics apply at once (cosmetic + your zoom). Barrel
   * (suppressor) and underbarrel (foregrip) change stats, so online they follow the loadout rule (server: now or respawn).
   */
  pickAttachment(gunId: string, slot: AttSlot, attId: string | null) {
    const cur = { ...(this.settings.attachments[gunId] ?? {}) };
    if (attId) cur[slot] = attId;
    else delete cur[slot];
    this.settings.attachments = { ...this.settings.attachments, [gunId]: cur };
    const s = this.s;
    if (s) {
      if (s.weapon.loadout[this.wantSlot]?.id === gunId) {
        const optic = this.opticInSlot(this.wantSlot);
        this.viewmodel.setReticle(optic ? this.reticleFor(optic) : null);
        void this.viewmodel.setOptic(optic);
      }
      const att: [AttachmentSet, AttachmentSet] = [this.attachmentsFor(s.weapon.loadoutIds[0]), this.attachmentsFor(s.weapon.loadoutIds[1])];
      if (slot === 'optic') s.weapon.st.optic = modsFor(s.weapon.loadout, modsFrom(att)).optic; // handling applies at once
      else if (s.kind === 'practice') {
        const before = s.weapon.mods;
        s.weapon.setMods(modsFrom(att));
        this.applyMods(before);
      }
      s.net?.sendAttach(att);
    }
    this.onLoadoutChanged();
  }

  /** Loadout screen chip: in hand, waiting for the server, or on next respawn. */
  loadoutState(): 'ready' | 'pending' | 'equipping' {
    const s = this.s;
    if (!s || s.kind === 'practice') return 'ready';
    const same = s.weapon.loadoutIds[0] === this.settings.loadout[0] && s.weapon.loadoutIds[1] === this.settings.loadout[1];
    const modsSame = same && sameMods(modsFor(s.weapon.loadout, modsFrom(this.loadoutAtt())), s.weapon.mods);
    if (same && modsSame) return 'ready';
    const canNow = s.alive && !s.firedSinceSpawn && performance.now() - s.spawnedAt < LOADOUT_GRACE_MS;
    return canNow ? 'equipping' : 'pending';
  }

  /** Hook for main.ts (persist settings, refresh the loadout screen). */
  onLoadoutChanged: () => void = () => {};

  // ---------------------------------------------------------------- tick

  private tick(s: Session, dt: number) {
    const inp = this.input;
    const p = s.player;
    const active = !this.paused;
    const live = active && s.alive && !this.frozen(s);
    const holdingGun = s.weapon.loadout[this.wantSlot]?.kind === 'gun';
    if (inp.consumePressed('KeyZ') && live && holdingGun) {
      this.aimToggle = !this.aimToggle;
      this.aimToggleSlot = this.wantSlot;
    }
    if (!live || !holdingGun || this.wantSlot !== this.aimToggleSlot) this.aimToggle = false;
    const aim = inp.ads || this.aimToggle;
    // Zombies: G throws your main gun where you're looking (a teammate it reaches catches it).
    if (inp.consumePressed('KeyG') && s.net && this.zworld && live && !this.zDowned && s.weapon.loadout[0]?.kind === 'gun') s.net.sendZThrow();
    if (inp.consumePressed('KeyF') && s.net && this.zhud.active && live) { // (the dead can't vote: owner, 2026-12-19)
      s.net.sendZReady(); // Zombies: ready during the break
      this.zhud.toggledReady();
    }
    if (inp.consumePressed('KeyT') && live && s.weapon.rail) {
      this.railOn = !this.railOn;
      this.sfx.dry(); // click
    }
    const wInput: WeaponInput = {
      railOn: this.railOn,
      fire: live && inp.fire,
      alt: live && aim,
      reload: live && inp.consumePressed('KeyR'),
      toggleMode: live && inp.consumePressed('KeyV'),
      slot: this.specOwn ? this.specOwn.wantSlot : this.wantSlot, // (watching in first person: wantSlot is theirs)
    };
    const move: MoveInput = live
      ? {
          forward: (inp.down('KeyW') ? 1 : 0) - (inp.down('KeyS') ? 1 : 0),
          right: (inp.down('KeyD') ? 1 : 0) - (inp.down('KeyA') ? 1 : 0),
          jump: inp.down('Space'),
          crouch: inp.down('KeyC') || inp.down('ControlLeft'),
          // Firing or reloading cancels sprint.
          sprint: (inp.down('ShiftLeft') || inp.down('ShiftRight')) && !inp.fire && s.weapon.reloading <= 0,
          ads: aim && holdingGun,
          yaw: p.yaw,
          speedMul: speedMulOf(s.weapon.def, s.weapon.ads),
        }
      : { ...NEUTRAL, yaw: p.yaw, speedMul: speedMulOf(s.weapon.def, s.weapon.ads) };
    if (this.zDowned && live) applyDowned(move, wInput); // crawling, pistol only (the server does the same)
    // On a machine gun: stood still, your own gun quiet; the trigger works the machine gun (the server does the same).
    const mg = live && this.zworld && s.net ? this.zworld.mgs.gunOf(s.net.myId) : -1;
    const mgTrigger = mg >= 0 && wInput.fire;
    if (mg >= 0) applyMounted(move, wInput);
    const mud = !!this.zworld && inDeepMud(p.feet.x, p.feet.y);
    if (mud) applyMud(move); // slow going, no sprint (the server does the same)
    if (mud !== this.inMud) {
      this.inMud = mud;
      this.zhud.setMud(mud);
    }
    const jumpPressed = live && !this.zDowned && inp.consumePressed('Space') && mg < 0;
    p.tick(move, jumpPressed, dt);

    const seq = ++s.seq;
    if (s.net) {
      if (s.pending.length < MAX_PENDING) s.pending.push({ seq, move: { ...move }, jumpPressed });
      s.net.sendInput(
        encodeInput(seq, move, jumpPressed, p.pitch, {
          fire: wInput.fire || mgTrigger,
          alt: wInput.alt,
          reload: wInput.reload,
          toggleMode: wInput.toggleMode,
          light: this.railOn,
          slot: wInput.slot,
          renderTick: s.remotes?.renderTick ?? 0,
          use: live && inp.down('KeyE'),
        }),
      );
    }

    if (p.move.jumped) this.sfx.jump();
    if (p.move.slid) this.sfx.slide();
    if (p.landed > 0) {
      this.sfx.land(p.landed, stepKindOf(s.physics.surfaceBelow(p.feet.x, p.feet.y, p.feet.z, s.player.colliderHandle)));
      this.landDip = Math.min(0.12, p.landed * 0.008);
      this.viewmodel.onLand(p.landed);
    }
    if (p.move.grounded && !p.move.crouched && p.horizontalSpeed > 3) {
      this.stepDist += p.horizontalSpeed * dt;
      if (this.stepDist > 2.3) {
        this.stepDist = 0;
        this.sfx.step(stepKindOf(s.physics.surfaceBelow(p.feet.x, p.feet.y, p.feet.z, s.player.colliderHandle)), p.horizontalSpeed > 5.5);
      }
    }
    // Practice: respawn locally if we fall out. Online: the server does it.
    if (s.kind === 'practice' && p.feet.y < -25) {
      const sp = this.map.spawns[0]!;
      p.spawn(...sp.p, THREE.MathUtils.degToRad(sp.yaw));
    }

    // Weapon: shared deterministic sim (same seed as the server) + local feedback.
    const w = this.specOwn?.weapon ?? s.weapon; // (watching in first person: s.weapon is theirs, mirrored)
    const lastMag = w.mag;
    const res = w.tick(
      dt,
      wInput,
      {
        eye: p.eyeNow(this.tmpEye),
        yaw: p.yaw,
        pitch: p.pitch,
        speed: p.horizontalSpeed,
        grounded: p.move.grounded || p.move.flying, // flying counts as standing (the server does the same)
        crouched: p.move.crouched,
        sprinting: p.move.sprinting,
        exclude: p.colliderHandle,
        playerId: s.net?.myId ?? 1,
        seq,
        infAmmo: this.cheat.ammo,
        infNades: this.cheat.nades,
      },
      (id, _head, dmg) => s.targets?.damage(id, dmg) ?? false,
      s.remotes ? (o, d, maxT, pad) => s.remotes!.hitTest(o, d, maxT, pad) : null,
    );
    if (res.dry) this.sfx.dry();
    if (res.reloadStarted) this.sfx.reload();
    if (res.modeChanged) this.hud.flashToast(s.weapon.mode.toUpperCase());
    if (res.results.length) s.firedSinceSpawn = true;
    if (res.reloaded || (w.st.shellReloading && w.mag !== lastMag)) this.sfx.shell();
    let shotSoundDone = false;
    const twins = !!s.weapon.gun?.dual; // (each round: its own gun's flash, kick and bang)
    if (res.swing) this.viewmodel.onSwing(res.swing === 'stab');
    if (res.pinPulled) {
      this.viewmodel.onPinPull();
      this.sfx.pin();
    }
    if (res.thrown) this.onThrown(s, res.thrown.def, res.thrown.cooked, res.thrown.inHand);
    s.nades.step(
      dt,
      (g) => this.boomLocal(s, GRENADES[g.typeIdx]!, this.boomPos.set(g.x, g.y, g.z)),
      (a, dmg) => this.burnLocal(s, a, dmg),
    );
    for (const shot of res.results) {
      if ((!shotSoundDone || twins) && !shot.melee) this.viewmodel.onShot();
      if (shot.melee) {
        this.sfx.slide();
      } else {
        if (!shotSoundDone || twins) this.sfx.shot(s.weapon.def.id, s.weapon.suppressed); // one sound per trigger pull (pellets!)
        shotSoundDone = true;
        this.punch = Math.min(0.02, this.punch + 0.006);
        const muzzle = this.muzzleWorld();
        // Muzzle flash lights up the surroundings for a moment (suppressed: barely)
        if (!shot.melee && (twins || res.results.indexOf(shot) === 0))
          pointLights.flash(muzzle.x, muzzle.y, muzzle.z, MUZZLE_COLOR, s.weapon.suppressed ? 0.5 : 3.2, s.weapon.suppressed ? 4 : 9, 0.07);
        this.effects.tracer(muzzle, shot.end, s.weapon.suppressed); // suppressed: slightly fainter (owner)
        s.nades.carve(muzzle, shot.end); // bullets carve the smoke (visual only)
      }
      if (s.kind === 'practice' && !shot.melee) {
        this.prac.shots++;
        if (shot.targetId !== null) {
          this.prac.hits++;
          if (shot.head) this.prac.heads++;
        }
      }
      // Dummies move and fall over: a hit puff, but no bullet hole stuck in the air.
      if (shot.normal) this.effects.impact(shot.end, shot.normal, shot.targetId !== null ? 0xe8553e : 0xd8d2c4, shot.targetId === null);
      if (shot.playerId !== null) {
        // Predicted hit on another player: instant feedback, the server confirms damage.
        this.lastPredictedHit = performance.now();
        this.hud.hit(shot.head);
        this.sfx.hit(shot.head);
        this.effects.impact(shot.end, shot.dir.clone().negate(), 0xe8553e, false); // no hole on a moving player
      }
      if (shot.targetId !== null) {
        this.hud.hit(shot.head);
        this.sfx.hit(shot.head);
        if (shot.killed) {
          this.score++;
          this.hud.setScore(this.score);
          this.sfx.kill();
          this.hud.flashToast(shot.head ? 'HEADSHOT' : shot.melee ? 'KNIFED' : 'ELIMINATED', shot.head);
        }
      }
    }

    if (mg >= 0) this.mgFireLocal(s, mg, mgTrigger, dt);
    s.targets?.tick(dt);
    s.physics.step();
  }

  /**
   * Your machine gun, one tick (owner, 2026-12-16): the same heat model as the server's (shared mgStep), so the rounds
   * go off at once here: the sound, the flash, a tracer from its muzzle to where you aim, a kick to your view. The
   * server does the hitting (hit markers come back as for any gun).
   */
  private mgFireLocal(s: Session, gun: number, trigger: boolean, dt: number) {
    const w = this.zworld!;
    const n = w.mgs.fireLocal(trigger, dt);
    for (let k = 0; k < n; k++) {
      const cam = this.camera.position;
      this.camera.getWorldDirection(this.mgDir);
      this.mgDir.x += (Math.random() * 2 - 1) * MG.spread;
      this.mgDir.y += (Math.random() * 2 - 1) * MG.spread;
      this.mgDir.normalize();
      const hitT = this.railCast(s, cam, this.mgDir, this.mgEnd, this.mgNormal);
      w.mgs.muzzle(gun, this.mgMuzzle);
      this.effects.tracer(this.mgMuzzle, this.mgEnd, false);
      if (hitT >= 0) this.effects.impact(this.mgEnd, this.mgNormal);
      w.mgs.kick(gun);
      pointLights.flash(this.mgMuzzle.x, this.mgMuzzle.y, this.mgMuzzle.z, MUZZLE_COLOR, 3.6, 10, 0.06);
      this.sfx.shot('kv47');
      this.punch = Math.min(0.016, this.punch + 0.004);
      s.player.pitch += 0.0025;
      s.player.yaw += (Math.random() - 0.5) * 0.004;
    }
  }

  /** Someone else's machine-gun round ('zmgs' [gun, end x, y, z, normal x, y, z]): from that gun's muzzle. */
  private remoteMgShot(m: number[]) {
    const w = this.zworld;
    if (!w) return;
    const [gun = 0, ex = 0, ey = 0, ez = 0, nx = 0, ny = 0, nz = 0] = m;
    const from = w.mgs.muzzle(gun, this.mgMuzzle);
    this.mgEnd.set(ex, ey, ez);
    this.effects.tracer(from, this.mgEnd, false);
    if (nx || ny || nz) this.effects.impact(this.mgEnd, this.mgNormal.set(nx, ny, nz));
    w.mgs.kick(gun);
    pointLights.flash(from.x, from.y, from.z, MUZZLE_COLOR, 3.6, 10, 0.06);
    this.sfx.shotAt(from.x, from.y, from.z, this.camera.position.distanceTo(from), 'kv47');
  }

  /** Kill feed, cube burst, my death (killcam + card) or my kill (skill pop-ups). */
  private onDeath(s: Session, m: DeathMsg) {
    const net = s.net!;
    const me = net.myId;
    const victimTeam = net.roster.get(m.victim)?.team ?? 0;
    // Zombies (bled out): back at the next wave, not on a timer, so no countdown.
    const respawnAt = m.weapon === 'zombie' ? 0 : performance.now() + COMBAT.respawnTime * 1000;
    this.respawnAt.set(m.victim, respawnAt);
    if (m.killer && m.killer !== m.victim) {
      if (m.victim === me) this.killedBy.set(m.killer, (this.killedBy.get(m.killer) ?? 0) + 1);
      else if (m.killer === me) this.killedWho.set(m.victim, (this.killedWho.get(m.victim) ?? 0) + 1);
    }
    this.announcer.onDeath(m, net.roster, me);
    this.effects.cubeBurst(new THREE.Vector3(m.x, m.y, m.z), skinStore.palette(m.victim, victimTeam));
    if (m.victim !== me) s.remotes?.markDead(m.victim); // gone with the burst, not 100 ms later when the snapshots get there

    if (m.victim === me) {
      s.alive = false;
      s.hp = 0;
      s.lastKiller = m.killer;
      s.death = { killer: m.killer, at: new THREE.Vector3(m.x, m.y, m.z), respawnAt, t: performance.now() };
      this.killcamYaw = s.player.yaw;
      this.killcamPitch = 0;
      this.hud.setHealth(0, s.maxHp);
      this.announcer.deathCard(m, net.roster, me);
      if (this.killcamNums && this.killcamNums[0] === m.killer) this.announcer.killcamStats(this.killcamNums, s.maxHp);
      this.killcamNums = null;
      s.remotes?.setHighlight(m.killer !== me ? m.killer : 0);
      this.sfx.land(12);
      return;
    }
    if (m.killer === me) {
      const now = performance.now();
      s.kills = s.kills.filter((k) => now - k.t < 4000);
      s.kills.push({ t: now });
      const tags: string[] = [];
      if (m.weapon === 'karambit') tags.push('KNIFED');
      else if (m.head) tags.push('HEADSHOT');
      if (s.lastKiller === m.victim) {
        tags.push('REVENGE');
        s.lastKiller = 0;
      }
      const f = s.player.feet;
      if (Math.hypot(m.x - f.x, m.z - f.z) > 35) tags.push('LONGSHOT');
      this.hud.flashToast(tags.length ? tags.join(' · ') : 'ELIMINATED', m.head);
      this.sfx.kill();
    } else if (m.assist === me) {
      this.hud.flashToast('ASSIST');
    }
  }

  /** Another player's shot: tracer from their gun, impact, distance-attenuated sound. */
  private remoteShot(shooterId: number, m: ShotMsg) {
    const s = this.s;
    if (!s?.remotes) return;
    if (this.specOwn && shooterId === this.specId) return this.specShot(s, m);
    const start = new THREE.Vector3(m[0], m[1], m[2]);
    const end = new THREE.Vector3(m[3], m[4], m[5]);
    const from = s.remotes.positionOf(shooterId);
    if (from) start.set(from.x, from.y + 1.35, from.z).lerp(start, 0.25); // start near their avatar's gun
    s.remotes.onShot(shooterId);
    const quiet = s.remotes.suppressedOf(shooterId);
    // Minimap: an enemy firing an unsuppressed gun shows up for a moment (owner).
    if (!quiet && s.net && s.net.roster.get(shooterId)?.team !== s.net.roster.get(s.net.myId)?.team) this.hud.minimap?.ping(shooterId);
    this.effects.tracer(start, end, quiet); // suppressed shots: slightly fainter tracer (owner)
    s.nades.carve(start, end); // bullets carve the smoke (visual only)
    if (m[6] !== 0 || m[7] !== 0 || m[8] !== 0) this.effects.impact(end, new THREE.Vector3(m[6], m[7], m[8]));
    // Positional: panned toward the shooter, quieter and duller with distance.
    const at = from ?? start;
    // Shotguns send one 'shot' per pellet: only play the sound once per blast.
    const now = performance.now();
    if (this.lastRemoteShot.get(shooterId) !== undefined && now - this.lastRemoteShot.get(shooterId)! < 30) return;
    this.lastRemoteShot.set(shooterId, now);
    pointLights.flash(start.x, start.y, start.z, MUZZLE_COLOR, quiet ? 0.5 : 3.2, quiet ? 4 : 9, 0.07);
    this.sfx.shotAt(at.x, at.y + 1.4, at.z, this.camera.position.distanceTo(at), s.remotes.weaponOf(shooterId), quiet);
  }

  /**
   * World-space tracer origin that lines up with the viewmodel's barrel tip ON SCREEN.
   * The viewmodel uses its own camera/FOV, so we project its muzzle to NDC and cast that
   * screen point into the world camera, 1.2 m out — bullets visibly leave the barrel.
   */
  /** First hit along a ray against the map (and practice targets); `out` = hit point or the far end; distance or -1. */
  private railCast(s: Session, from: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3, normal?: THREE.Vector3): number {
    const r = this.railRay;
    r.origin.x = from.x; r.origin.y = from.y; r.origin.z = from.z;
    r.dir.x = dir.x; r.dir.y = dir.y; r.dir.z = dir.z;
    const hit = s.physics.world.castRayAndGetNormal(r, 120, true, undefined, NOT_WIRE, s.player.colliderHandle, undefined, s.physics.shotPass);
    out.copy(from).addScaledVector(dir, hit ? hit.timeOfImpact : 120);
    if (hit && normal) normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
    return hit ? hit.timeOfImpact : -1;
  }

  /** Lasers (everyone's) and flashlights: yours is a real light; others' are cones (see Beams). */
  private updateRails(s: Session) {
    const b = this.beams;
    b.begin();
    const def = ATTACHMENTS[s.weapon.rail];
    let lights = 0;
    const pair = RAIL_PAIRS[s.weapon.rail];
    // Yours, or (watching in first person) theirs: their body is hidden then, so its torch / laser comes from here.
    const own = s.alive || (!!this.specOwn && !s.remotes?.isGone(this.specId));
    if (s.alive && this.onMg >= 0 && this.railOn) {
      // On a machine gun (owner, 2026-12-17): your torch shines from the middle, just over your eyes, straight out along
      // the gun: it lights the gun and the ground ahead (from the hidden rifle's rail it came in from the side).
      if (def?.kind === 'light' || (pair && [pair.left, pair.right].some((id) => ATTACHMENTS[id ?? '']?.kind === 'light'))) {
        const fwd = this.camera.getWorldDirection(this.railFwd);
        this.railFrom.copy(this.camera.position).addScaledVector(fwd, 0.12);
        this.railFrom.y += 0.12;
        setFlashlight(lights++, this.railFrom, fwd);
      }
    } else if (own && pair && this.railOn && !this.scoped) {
      // The Twins (owner, 2026-12-16): each pistol's own part, from its own emitter along its own barrel; one T for both.
      const cam = this.camera.position;
      for (const left of [false, true]) {
        const part = ATTACHMENTS[(left ? pair.left : pair.right) ?? ''];
        const ndc = part ? this.viewmodel.railNDC(this.railNdc, left) : null;
        if (!part || !ndc) continue;
        this.railFrom.set(ndc.x, ndc.y, 0.5).unproject(this.camera).sub(cam).normalize().multiplyScalar(0.9).add(cam);
        const van = this.viewmodel.barrelVanishNDC(this.railNdc, left);
        const dir = van ? this.railDir.set(van.x, van.y, 0.5).unproject(this.camera).sub(cam).normalize() : this.camera.getWorldDirection(this.railDir);
        const dist = this.railCast(s, this.railFrom, dir, this.railTo, this.railNormal);
        if (part.kind === 'laser') b.laser(this.railFrom, this.railTo, part.beam ?? 0xff3b2f, dist >= 0);
        else if (lights < MAX_LIGHTS) setFlashlight(lights++, this.railFrom, dir);
      }
    } else if (own && def && this.railOn && (def.kind === 'laser' || def.kind === 'light')) {
      const cam = this.camera.position;
      const fwd = this.camera.getWorldDirection(this.railFwd);
      // Origin: the rail's emitter on the viewmodel, carried into the world along its screen ray (like tracers).
      const ndc = this.scoped ? null : this.viewmodel.railNDC(this.railNdc);
      if (ndc) this.railFrom.set(ndc.x, ndc.y, 0.5).unproject(this.camera).sub(cam).normalize().multiplyScalar(0.9).add(cam);
      else this.railFrom.copy(cam).addScaledVector(fwd, 0.6).y -= 0.08;
      // Along the barrel: aim at the barrel's vanishing point on screen, so the beam stays glued to the gun while
      // running / reloading / jumping (the viewmodel has its own camera + FOV). Scoped / odd poses: straight ahead.
      const van = this.scoped ? null : this.viewmodel.barrelVanishNDC(this.railNdc);
      const dir = van ? this.railDir.set(van.x, van.y, 0.5).unproject(this.camera).sub(cam).normalize() : this.railDir.copy(fwd);
      const dist = this.railCast(s, this.railFrom, dir, this.railTo, this.railNormal);
      if (def.kind === 'laser') b.laser(this.railFrom, this.railTo, def.beam ?? 0xff3b2f, dist >= 0);
      else setFlashlight(lights++, this.railFrom, dir);
    }
    // The helicopter's searchlight on the Major (the finale): before the others' torches.
    if (this.zfinale && lights < MAX_LIGHTS && this.zfinale.spot(this.spotFrom, this.spotDir)) setFlashlight(lights++, this.spotFrom, this.spotDir, 3.2);
    s.remotes?.forEachRail((from, dir, railId, laser, light) => {
      const d = ATTACHMENTS[railId];
      if (laser && d?.kind === 'laser') {
        const dist = this.railCast(s, from, dir, this.railTo);
        b.laser(from, this.railTo, d.beam ?? 0xff3b2f, dist >= 0, 1.5);
      }
      if (light && d?.kind === 'light') {
        const dist = this.railCast(s, from, dir, this.railTo);
        b.cone(from, dir, dist >= 0 ? dist : Infinity);
        if (lights < MAX_LIGHTS) setFlashlight(lights++, from, dir, 0.85);
      }
    });
    clearFlashlights(lights);
    b.end();
  }

  private muzzleWorld(): THREE.Vector3 {
    // Scoped: the viewmodel is hidden — bullets leave from just under the scope's centre.
    if (this.scoped) return new THREE.Vector3(0, -0.06, -1.2).applyQuaternion(this.camera.quaternion).add(this.camera.position);
    const ndc = this.viewmodel.muzzleNDC(new THREE.Vector3());
    const p = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(this.camera);
    const dir = p.sub(this.camera.position).normalize();
    return this.camera.position.clone().addScaledVector(dir, 1.2);
  }

  /** A grenade left your hand: fly your copy right away (practice: the real one); overcooked = it goes off here. */
  private onThrown(s: Session, def: GrenadeDef, cooked: number, inHand: boolean) {
    this.viewmodel.onThrow();
    this.sfx.throwNade();
    s.firedSinceSpawn = true;
    // Practice: unlimited grenades (owner) — the slot refills and a fresh one comes up after the throw.
    if (s.kind === 'practice') s.weapon.st.mags[s.weapon.st.slot] = def.carry;
    const p = s.player;
    const f = p.feet;
    // Same start as the server: eye after this tick's movement, view angles, part of the velocity.
    throwStart(def, eyeOf(f.x, f.y, f.z, p.move.crouched), p.yaw, p.pitch, p.move.vel, this.nadeStart);
    if (inHand) {
      // Online the server's 'boom' (and damage) arrives by itself.
      if (s.kind === 'practice') this.boomLocal(s, def, this.boomPos.set(this.nadeStart.x, this.nadeStart.y, this.nadeStart.z));
    } else {
      const me = s.net?.myId ?? 1;
      s.nades.throwLocal(def, me, s.net?.roster.get(me)?.team ?? 0, this.nadeStart, cooked);
    }
    this.switchBackAt = performance.now() + 420;
  }

  /** You were flashed for `secs` (white-out holds, then fades; ears ring). */
  private flashed(secs: number) {
    this.blind = Math.max(this.blind, secs);
    this.sfx.flashRing(secs);
  }

  /** Practice: a grenade went off (local authority): effects, then frag damage to the dummies / a smoke or fire. */
  private boomLocal(s: Session, def: GrenadeDef, at: THREE.Vector3) {
    this.boomFx(def, at);
    if (def.id === 'flash') {
      // Practice: it can blind you (same rule as the server).
      const c = this.camera.position;
      const secs = flashBlind(s.physics.world, s.nades.areas, at.x, at.y + 0.1, at.z, c.x, c.y, c.z, s.player.yaw, s.player.pitch);
      if (secs > 0) this.flashed(secs);
      return;
    }
    if (def.area) {
      s.nades.addArea(def, 1, 0, at.x, at.y, at.z);
      return;
    }
    if (def.id !== 'frag' || !s.targets) return;
    const targets = s.targets;
    targets.forEachAlive((id, pos) => {
      const dmg = blastShare(s.physics.world, def, at.x, at.y, at.z, pos.x, pos.y, pos.z, false) * 100; // dummies have 100
      if (dmg <= 0) return;
      this.hud.hit(false);
      if (targets.damage(id, dmg)) {
        this.score++;
        this.hud.setScore(this.score);
        this.sfx.kill();
        this.hud.flashToast('FRAGGED');
      }
    });
  }

  /** Practice: a fire's damage tick on the dummies standing in it. */
  private burnLocal(s: Session, a: GrenadeArea, dmg: number) {
    const targets = s.targets;
    if (!targets) return;
    targets.forEachAlive((id, pos) => {
      if (!s.nades.burns(a, pos.x, pos.y, pos.z)) return;
      this.hud.hit(false);
      if (targets.damage(id, dmg)) {
        this.score++;
        this.hud.setScore(this.score);
        this.sfx.kill();
        this.hud.flashToast('BURNED');
      }
    });
  }

  /** A fire was put out by smoke. */
  private steam(x: number, y: number, z: number) {
    this.effects.burst(this.boomPos.set(x, y, z), 'steam');
    this.sfx.smokePop(x, y, z, this.camera.position.distanceTo(this.boomPos));
  }

  /** Explosion visuals + sound + screen shake (online: from the server's 'boom'). */
  private boomFx(def: GrenadeDef | undefined, at: THREE.Vector3) {
    if (!def) return;
    const d = this.camera.position.distanceTo(at);
    if (def.id === 'smoke') {
      this.effects.burst(at, 'smoke');
      this.sfx.smokePop(at.x, at.y, at.z, d);
      return;
    }
    if (def.id === 'molotov') {
      this.effects.burst(at, 'molotov');
      this.sfx.molotov(at.x, at.y, at.z, d);
      return;
    }
    if (def.id === 'flash') {
      this.effects.burst(at, 'flash');
      this.sfx.flashBang(at.x, at.y, at.z, d);
      // A near-white pop, brighter than a frag but over faster
      pointLights.flash(at.x, at.y + 0.5, at.z, 0xf4f6ff, 14, 18, 0.18);
      return;
    }
    if (def.id !== 'frag') return;
    this.effects.explosion(at);
    // Explosions light far more than a gunshot (owner): ~3× brighter, nearly twice the reach, a slower fade
    pointLights.flash(at.x, at.y + 0.6, at.z, 0xffb45a, 10, 16, 0.35);
    this.s?.nades.blastSmoke(at); // blows nearby smoke away for a moment (visual only)
    this.sfx.explosion(at.x, at.y, at.z, d);
    if (d < 20) this.shake = Math.max(this.shake, 0.012 + 0.05 * (1 - d / 20));
  }

  /** Per frame: draw grenades, the aim arc + fuse ring while cooking, and switch back after a throw. */
  private updateGrenades(s: Session, frameDt: number) {
    // Smoke clears around you on your own screen only (owner: a client-side view aid when you walk into smoke;
    // everyone else still sees the full cloud, other players and dummies don't clear it).
    this.bodyN = 0;
    if (s.alive) this.pushBody(this.camera.position.x, this.camera.position.y - 1.6, this.camera.position.z);
    s.nades.render(frameDt, s.remotes?.renderTick ?? 0, s.net?.myId ?? 1, this.bodyBuf, this.bodyN);
    // Flashbang white-out: fully white, then fading over its last FLASH_BLIND.fade s. Dying clears it.
    if (!s.alive) this.blind = 0;
    if (this.blind > 0) this.blind = Math.max(0, this.blind - frameDt);
    if (this.zGas > 0 || this.zhud.active) {
      this.zGas = s.alive ? Math.max(0, this.zGas - frameDt) : 0;
      this.zhud.setGas(Math.min(1, this.zGas / 1.5));
    }
    this.hud.setFlash(Math.min(1, this.blind / FLASH_BLIND.fade));
    // Fires crackle now and then (positional).
    for (const a of s.nades.areas) {
      if (a.kind === 'fire' && Math.random() < frameDt * 7) this.sfx.crackle(a.x, a.y, a.z, this.camera.position.distanceTo(this.boomPos.set(a.x, a.y, a.z)));
    }
    const g = s.weapon.grenade;
    const st = s.weapon.st;
    const cooking = !!g && st.cook >= 0 && s.alive && !this.paused;
    if (cooking) {
      // From the smoothed (render-interpolated) eye, not the 60 Hz sim position: the arc moves with the view instead
      // of stepping behind it while strafing / sprinting (owner). The real throw uses the sim eye (a few mm away).
      const p = s.player;
      throwStart(g, this.camera.position, p.yaw, p.pitch, p.move.vel, this.nadeStart);
      s.nades.showArc(s.physics.world, this.nadeStart, this.camera.position, frameDt, g.killRadius ?? g.area?.radius ?? 1.5);
    } else s.nades.showArc(s.physics.world, null);
    this.hud.setCook(cooking && g.cook ? Math.max(0, 1 - st.cook / g.fuse) : null);
    if (this.switchBackAt && performance.now() >= this.switchBackAt) {
      this.switchBackAt = 0;
      if (!this.slotUsable(s, this.wantSlot)) {
        const back = this.slotUsable(s, this.lastSlot) && this.lastSlot !== this.wantSlot ? this.lastSlot : SLOT.primary;
        this.selectSlot(back, true);
      } else if (s.weapon.grenade) this.selectSlot(this.wantSlot, true); // practice refill: draw the next grenade
    }
  }

  private updateStats(frameDt: number, simMs: number) {
    const st = this.stats;
    st.frames++;
    st.accTime += frameDt;
    st.simMs = Math.max(st.simMs * 0.95, simMs);
    st.worst = Math.max(st.worst, frameDt * 1000);
    if (st.accTime >= 0.5) {
      st.fps = st.frames / st.accTime;
      st.frameMs = (st.accTime / st.frames) * 1000;
      st.worstShown = st.worst;
      st.frames = 0;
      st.accTime = 0;
      st.worst = 0;
      if (this.showStats) {
        const gl = this.renderer.gl;
        const i = gl.info;
        const size = gl.getDrawingBufferSize(new THREE.Vector2());
        const s = this.s;
        const lines = [
          `FPS ${st.fps.toFixed(0)}  frame ${st.frameMs.toFixed(2)} ms  worst ${st.worstShown.toFixed(1)} ms`,
          `sim ${st.simMs.toFixed(2)} ms`,
          `draws ${i.render.calls}  tris ${(i.render.triangles / 1000).toFixed(1)}k`,
          `geo ${i.memory.geometries}  tex ${i.memory.textures}  prog ${i.programs?.length ?? 0}`,
          `res ${size.x}×${size.y} @ ${this.renderer.pixelRatio.toFixed(2)}x  (${this.settings.quality})`,
        ];
        if (s) {
          const f = s.player.feet;
          lines.push(`pos ${f.x.toFixed(1)} ${f.y.toFixed(1)} ${f.z.toFixed(1)}  ${s.player.move.grounded ? 'ground' : 'air'}${s.player.move.crouched ? ' crouch' : ''}`);
        }
        if (s?.net) {
          lines.push(`net ping ${s.net.pingMs.toFixed(0)} ms  unacked ${s.pending.length}  last correction ${(st.lastErr * 100).toFixed(1)} cm`);
        }
        this.hud.setDebug(lines.join('\n'));
      }
    }
  }
}

/** 0→1 progress of the reload animation (per round for shell reloads). */
function reloadPhase(g: { reloadTime: number; shellReload?: { perShell: number } }, left: number): number {
  if (g.shellReload) return 1 - Math.min(1, left / g.shellReload.perShell);
  return 1 - left / g.reloadTime;
}
