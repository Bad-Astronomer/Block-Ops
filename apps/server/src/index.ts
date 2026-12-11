// BlockOps game server — Colyseus lobby + authoritative match rooms.
// See docs/ARCHITECTURE.md and docs/trd/TRD-002-multiplayer-rooms.md.
import { defineRoom, defineServer, LobbyRoom, WebSocketTransport } from 'colyseus';
import { DEFAULT_PORT, ROOM_LOBBY, ROOM_MATCH } from '@blockops/shared';
import { MatchRoom } from './rooms/MatchRoom.ts';

const PORT = Number(process.env.PORT ?? DEFAULT_PORT);

const server = defineServer({
  greet: false,
  transport: new WebSocketTransport(),
  rooms: {
    [ROOM_LOBBY]: defineRoom(LobbyRoom),
    [ROOM_MATCH]: defineRoom(MatchRoom).enableRealtimeListing(),
  },
});

await server.listen(PORT);
console.log(`[blockops] game server listening on :${PORT}`);
