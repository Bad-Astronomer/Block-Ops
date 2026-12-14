import { NAV_DROP, NAV_JUMP, type NavGrid } from './NavGrid.ts';

/**
 * A flow field over the nav grid (ADR-0009): for every node, the walking cost to the nearest goal (the players). One
 * field serves the whole horde, however big — each zombie just steps to its cheapest neighbour.
 *
 * Built by a multi-source Dijkstra run **backwards** over the edges (edge a→b is walked from b to a), so one-way drops
 * are handled right: a zombie in a trench below you is led to the stairs, never told to "drop" upwards.
 *
 * **Incremental and double-buffered:** `begin()` starts a new build, `step(budget)` expands at most `budget` nodes, and
 * when the build finishes it becomes the live field. Zombies always read a complete field (≤ a few ticks old), and no
 * tick ever pays for a whole build. Typed arrays only; no allocation after construction.
 */
export class FlowField {
  /** Live field: cost to the nearest goal (Infinity = can't get there). */
  dist: Float32Array;
  /** Bumped each time a new field goes live. */
  version = 0;
  private work: Float32Array;
  private done: Uint8Array;
  private heap: Int32Array;
  private heapF: Float32Array;
  private size = 0;
  private building = false;
  private rev: { start: Int32Array; from: Int32Array; cost: Float32Array };
  /** Extra cost per node, 0 = none. Closed gates use Infinity. */
  readonly penalty: Float32Array;
  /** Per edge (forward index): 1 = closed (never walked or routed over). See setEdge. */
  readonly edgeOff: Uint8Array;
  private baseCost: Float32Array;
  private revOf: Int32Array;

  constructor(readonly nav: NavGrid) {
    const n = nav.count;
    this.dist = new Float32Array(n).fill(Infinity);
    this.work = new Float32Array(n);
    this.done = new Uint8Array(n);
    // Own copy of the edge costs: setEdge changes them, and the nav grid (and its reverse) is shared between rooms.
    const shared = nav.reverse();
    this.rev = { start: shared.start, from: shared.from, cost: Float32Array.from(shared.cost) };
    this.baseCost = Float32Array.from(shared.cost);
    this.edgeOff = new Uint8Array(nav.edgeTo.length);
    // Forward edge → its slot in the reverse lists.
    this.revOf = new Int32Array(nav.edgeTo.length).fill(-1);
    const taken = new Uint8Array(shared.from.length);
    for (let a = 0; a < n; a++) {
      for (let e = nav.edgeStart[a]!; e < nav.edgeStart[a + 1]!; e++) {
        const b = nav.edgeTo[e]!;
        for (let k = shared.start[b]!; k < shared.start[b + 1]!; k++) {
          if (shared.from[k] === a && !taken[k]) { taken[k] = 1; this.revOf[e] = k; break; }
        }
      }
    }
    this.heap = new Int32Array(this.rev.from.length + n + 8);
    this.heapF = new Float32Array(this.heap.length);
    this.penalty = new Float32Array(n);
  }

  get busy() {
    return this.building;
  }

  /**
   * Start a fresh build toward these goal nodes (−1s are ignored), each starting at its cost (default 0): seeding
   * several nodes round a player with their distance means a player somewhere unwalkable still has a field.
   */
  begin(goals: ArrayLike<number>, costs?: ArrayLike<number>, count = goals.length) {
    this.work.fill(Infinity);
    this.done.fill(0);
    this.size = 0;
    for (let i = 0; i < count; i++) {
      const g = goals[i]!;
      const c = costs ? costs[i]! : 0;
      if (g < 0 || this.work[g]! <= c) continue;
      this.work[g] = c;
      this.push(g, c);
    }
    this.building = true;
  }

  /** Expand up to `budget` nodes. Returns true on the call that finishes (the new field is live). */
  step(budget: number): boolean {
    if (!this.building) return false;
    const { work, done, rev, penalty } = this;
    while (budget-- > 0 && this.size > 0) {
      const u = this.pop();
      if (done[u]) continue;
      done[u] = 1;
      const du = work[u]!;
      for (let k = rev.start[u]!; k < rev.start[u + 1]!; k++) {
        const v = rev.from[k]!;
        if (done[v]) continue;
        const nd = du + rev.cost[k]! + penalty[v]!;
        if (nd < work[v]!) {
          work[v] = nd;
          this.push(v, nd);
        }
      }
    }
    if (this.size > 0) return false;
    // Swap: the finished build goes live.
    const live = this.dist;
    this.dist = work;
    this.work = live;
    this.building = false;
    this.version++;
    return true;
  }

  /**
   * Close an edge (forward index), or open it with an extra cost on top of its own (a boarded breach costs more than
   * an open one, so the horde spreads to whichever is open). Takes effect from the next build.
   */
  setEdge(e: number, closed: boolean, extra = 0) {
    const k = this.revOf[e]!;
    if (k < 0) return;
    this.rev.cost[k] = closed ? Infinity : this.baseCost[k]! + extra;
    this.edgeOff[e] = closed ? 1 : 0;
  }

  /** The forward index of the edge a → b (−1 if none). */
  edgeIndex(a: number, b: number): number {
    const nav = this.nav;
    for (let e = nav.edgeStart[a]!; e < nav.edgeStart[a + 1]!; e++) if (nav.edgeTo[e] === b) return e;
    return -1;
  }

  /** The cheapest neighbour to walk to from node `n` (−1 at a goal or when nothing is reachable). */
  next(n: number): number {
    const { nav, dist } = this;
    const here = dist[n]!;
    let best = -1, bestD = Infinity;
    for (let e = nav.edgeStart[n]!; e < nav.edgeStart[n + 1]!; e++) {
      const m = nav.edgeTo[e]!;
      if (this.edgeOff[e] || !(dist[m]! < here)) continue; // only ever downhill, never over a closed edge
      const d = dist[m]! + nav.edgeCost[e]!;
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  /** How the edge from `a` to its neighbour `b` is travelled (NAV_WALK / JUMP / DROP). */
  how(a: number, b: number): number {
    const nav = this.nav;
    for (let e = nav.edgeStart[a]!; e < nav.edgeStart[a + 1]!; e++) if (nav.edgeTo[e] === b) return nav.edgeHow[e]!;
    return 0;
  }

  static readonly JUMP = NAV_JUMP;
  static readonly DROP = NAV_DROP;

  private push(i: number, f: number) {
    const { heap, heapF } = this;
    let k = this.size++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p]! <= f) break;
      heap[k] = heap[p]!; heapF[k] = heapF[p]!;
      k = p;
    }
    heap[k] = i; heapF[k] = f;
  }

  private pop(): number {
    const { heap, heapF } = this;
    const top = heap[0]!;
    const li = heap[--this.size]!, lf = heapF[this.size]!;
    let k = 0;
    for (;;) {
      let c = k * 2 + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && heapF[c + 1]! < heapF[c]!) c++;
      if (heapF[c]! >= lf) break;
      heap[k] = heap[c]!; heapF[k] = heapF[c]!;
      k = c;
    }
    heap[k] = li; heapF[k] = lf;
    return top;
  }
}
