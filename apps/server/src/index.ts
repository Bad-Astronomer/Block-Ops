// BlockOps game server — placeholder until Milestone 2 (Colyseus lobby + rooms).
// See docs/ROADMAP.md and docs/ARCHITECTURE.md.
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 2567);

createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ name: 'blockops-server', status: 'stub', milestone: 1 }));
}).listen(PORT, () => {
  console.log(`[blockops] stub server on http://localhost:${PORT}`);
});
