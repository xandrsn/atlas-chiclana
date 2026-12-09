// Multiplayer room (copy of the generator's server/lobby.mjs) as a Vercel WebSocket function: /api/ws
import http from 'node:http';
import { attachLobby } from './_lobby.mjs';
const server = http.createServer((req, res) => { res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('WebSocket only'); });
attachLobby(server);
export default server;
