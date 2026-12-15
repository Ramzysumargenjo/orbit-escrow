'use strict';
/**
 * OrbitEscrow HTTP API + static UI. TESTNET ONLY.
 * Agent-friendly JSON endpoints (an AI agent can create an escrow for a
 * human contractor with one POST; the human claims with their own key):
 *   POST /api/escrow  {payerSecret, recipient, amountXlm, releaseInSec, reclaimInSec, memo}
 *   POST /api/claim   {claimerSecret, balanceId}
 *   GET  /api/status/:balanceId
 * Secrets are used in-memory to sign and are never stored or logged.
 * Do NOT expose this server publicly with real keys — mainnet use needs
 * wallet signing (e.g. Freighter/Varial) instead of secret submission.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createEscrow, claimEscrow, escrowStatus } = require('./escrow');

const PORT = process.env.PORT || 8787;
const json = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
};
const body = (req) => new Promise((resolve, reject) => {
  let d = ''; req.on('data', (c) => { d += c; if (d.length > 1e5) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch (e) { reject(e); } });
});

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html')));
    }
    if (req.method === 'POST' && req.url === '/api/escrow') {
      const b = await body(req);
      const now = Math.floor(Date.now() / 1000);
      const out = await createEscrow({
        payerSecret: b.payerSecret, recipient: b.recipient,
        amountXlm: String(b.amountXlm),
        releaseAt: now + Number(b.releaseInSec || 0),
        reclaimAt: now + Number(b.reclaimInSec || 7 * 24 * 3600),
        memo: b.memo,
      });
      return json(res, 200, { ok: true, network: 'testnet', ...out });
    }
    if (req.method === 'POST' && req.url === '/api/claim') {
      const b = await body(req);
      const out = await claimEscrow({ claimerSecret: b.claimerSecret, balanceId: b.balanceId });
      return json(res, 200, { ok: true, network: 'testnet', ...out });
    }
    const m = req.url.match(/^\/api\/status\/([0-9a-f]{72})$/i);
    if (req.method === 'GET' && m) return json(res, 200, await escrowStatus(m[1]));
    return json(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    const codes = e.response?.data?.extras?.result_codes;
    return json(res, 400, { ok: false, error: codes || e.message });
  }
});
server.listen(PORT, () => console.log(`OrbitEscrow (testnet) http://localhost:${PORT}`));
