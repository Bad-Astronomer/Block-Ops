import { ONE_HIT_KILL, PRIMARIES, SECONDARIES, bulletDamage, type GunDef, type LoadoutIds } from '@blockops/shared';
import { weaponIcon } from './WeaponIcons.ts';

/**
 * Loadout picker (B, or from the death screen): one primary + one secondary; the Karambit is always
 * slot 3. Picking calls `onPick` right away (the game decides whether it applies now or on respawn).
 */
export interface LoadoutHost {
  current(): LoadoutIds;
  onPick(ids: LoadoutIds): void;
  /** Short line under the grid: "Applied" / "Applies when you respawn". */
  status(): string;
  unlock(): void;
  relock(): void;
  /** Only while a match/practice is running. */
  enabled(): boolean;
}

const CLASS_LABEL: Record<string, string> = { rifle: 'RIFLES', sniper: 'SNIPERS', shotgun: 'SHOTGUNS', smg: 'SMGS', pistol: 'PISTOLS' };

/** Hits to kill a 100 HP player at 10 m (with kevlar + helmet), for the card's quick stats. */
function hitsToKill(g: GunDef, zone: 'head' | 'chest'): string {
  const d = bulletDamage(g, 10, zone);
  if (d >= ONE_HIT_KILL) return '1';
  if (g.pellets) return String(Math.ceil(100 / (d * g.pellets)));
  return String(Math.ceil(100 / d));
}

export class LoadoutPanel {
  private root = document.getElementById('loadout')!;
  private statusEl!: HTMLElement;
  private cards = new Map<string, HTMLElement>();
  open = false;

  constructor(private host: LoadoutHost) {
    this.build();
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'KeyB' && (this.open || this.host.enabled())) {
          e.preventDefault();
          this.toggle();
        } else if (e.code === 'Escape' && this.open) {
          this.toggle();
        }
      },
      true,
    );
  }

  toggle() {
    this.setOpen(!this.open);
    if (this.open) this.host.unlock();
    else this.host.relock();
  }

  setOpen(v: boolean) {
    this.open = v;
    this.root.hidden = !v;
    if (v) this.refresh();
  }

  refresh() {
    const [p, s] = this.host.current();
    for (const [id, el] of this.cards) el.classList.toggle('selected', id === p || id === s);
    this.statusEl.textContent = this.host.status();
  }

  private build() {
    const panel = document.createElement('div');
    panel.className = 'lo-panel';
    const head = document.createElement('div');
    head.className = 'lo-head';
    head.innerHTML = '<b>LOADOUT</b><span>Pick a primary and a secondary · knife is always <kbd>3</kbd></span><span class="lo-x" title="Close (B)">✕</span>';
    head.querySelector('.lo-x')!.addEventListener('click', () => this.toggle());
    panel.append(head);

    const section = (title: string, guns: GunDef[], slot: 0 | 1) => {
      const h = document.createElement('div');
      h.className = 'lo-sec';
      h.innerHTML = `<b>${title}</b><kbd>${slot + 1}</kbd>`;
      panel.append(h);
      const grid = document.createElement('div');
      grid.className = 'lo-grid';
      let lastClass = '';
      for (const g of guns) {
        if (slot === 0 && g.class !== lastClass) {
          lastClass = g.class;
          const lab = document.createElement('div');
          lab.className = 'lo-class';
          lab.textContent = CLASS_LABEL[g.class] ?? g.class.toUpperCase();
          grid.append(lab);
        }
        grid.append(this.card(g, slot));
      }
      panel.append(grid);
    };
    section('PRIMARY', PRIMARIES, 0);
    section('SECONDARY', SECONDARIES, 1);

    const foot = document.createElement('div');
    foot.className = 'lo-foot';
    this.statusEl = document.createElement('span');
    const done = document.createElement('button');
    done.className = 'btn';
    done.textContent = 'DONE';
    done.addEventListener('click', () => this.toggle());
    foot.append(this.statusEl, done);
    panel.append(foot);
    this.root.append(panel);
  }

  private card(g: GunDef, slot: 0 | 1): HTMLElement {
    const el = document.createElement('button');
    el.className = 'lo-card';
    el.type = 'button';
    const img = document.createElement('img');
    img.alt = '';
    void weaponIcon(g.id).then((url) => (img.src = url));
    const name = document.createElement('b');
    name.textContent = g.name;
    const cs = document.createElement('small');
    cs.textContent = g.cs;
    const stats = document.createElement('span');
    stats.className = 'lo-stats';
    const rule = g.oneHit === 'any' ? '1-hit kill' : g.oneHit === 'head' ? '1-hit headshot' : '';
    stats.textContent = `${hitsToKill(g, 'head')} head · ${hitsToKill(g, 'chest')} body · ${Math.round(g.rpm)} rpm · ${g.magSize}`;
    el.append(img, name, cs, stats);
    if (rule) {
      const r = document.createElement('em');
      r.textContent = rule;
      el.append(r);
    }
    el.addEventListener('click', () => {
      const ids = this.host.current();
      const next: LoadoutIds = slot === 0 ? [g.id, ids[1]] : [ids[0], g.id];
      this.host.onPick(next);
      this.refresh();
    });
    this.cards.set(g.id, el);
    return el;
  }
}
