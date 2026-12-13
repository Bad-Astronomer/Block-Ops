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
  /** Extra cost per node (e.g. a boarded-up breach), 0 = none. Closed gates use Infinity. */
  readonly penalty: Float32Array;

  constructor(readonly nav: NavGrid) {
    const n = nav.count;
    this.dist = new Float32Array(n).fill(Infinity);
    this.work = new Float32Array(n);
    this.done = new Uint8Array(n);
    this.rev = nav.reverse();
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

  /** The cheapest neighbour to walk to from node `n` (−1 at a goal or when nothing is reachable). */
  next(n: number): number {
    const { nav, dist } = this;
    const here = dist[n]!;
    let best = -1, bestD = Infinity;
    for (let e = nav.edgeStart[n]!; e < nav.edgeStart[n + 1]!; e++) {
      const m = nav.edgeTo[e]!;
      if (!(dist[m]! < here)) continue; // only ever downhill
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
