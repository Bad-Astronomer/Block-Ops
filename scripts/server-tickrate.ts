/**
 * Server tick rate check: joins a TDM room and counts snapshot ticks per real second (should be 60; Windows timer
 * granularity once held it at ~38-41 Hz, see MatchRoom fixed-step loop).
 *   npx tsx scripts/server-tickrate.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
const room = await new Client(`http://localhost:${process.argv[2] ?? '2568'}`).create('match', { roomName: 'tick check', maxPlayers: 4, map: 'mudline', playerName: 'Tick', timeLimit: 15, killLimit: 75, maxHp: 100 });
room.onMessage('*', () => {});
let first: [number, number] | null = null, last: [number, number] = [0, 0];
room.onMessage('snap', (m: any) => { const t = Array.isArray(m) ? m[0] : m?.tick ?? m?.t; if (typeof t !== 'number') return; const now = Date.now(); if (!first) first = [t, now]; last = [t, now]; });
await new Promise((r) => setTimeout(r, 8000));
if (first) console.log(`server ticks per real second: ${((last[0] - first[0]) / ((last[1] - first[1]) / 1000)).toFixed(1)}`);
else console.log('no tick numbers seen in snap');
await room.leave(); process.exit(0);
