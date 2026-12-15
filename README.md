# OrbitEscrow — milestone escrow on Stellar

**What it does.** A payer locks XLM for a contractor in a Stellar
claimable balance. The recipient can claim it at/after the release
time; the payer can reclaim it at/after a later deadline if the work
never lands. Both rights are time predicates enforced by the Stellar
protocol itself (`NOT(beforeAbsoluteTime(t))`) — there is no custodian,
no custom contract to audit, and this server cannot move the funds
after creation.

**Who it is for.** Freelancers and the AI agents increasingly hiring
them. An agent can create an escrow with one JSON POST; the human
claims with their own key when the milestone time arrives. No
chargebacks, no platform holding the money, ~5-second settlement.

Built for **Stellar Hacks: Full Orbit** (open theme). It connects two
2026 tracks: agent payments and Stellar's native claimable-balance
primitives.

## How to run

Requires Node.js 18+. No secrets or env vars needed for the demo.

```bash
npm install
npm run demo     # end-to-end on testnet, Friendbot-funded, ~1-2 min
npm test         # 7 unit tests
npm start        # web UI + JSON API at http://localhost:8787
```

`npm run demo` generates a payer and recipient in memory (keys are
never written to disk), funds both from Friendbot, locks 10 testnet
XLM with a 15-second release, waits, and claims it — printing every
transaction hash.

## Verified on Stellar testnet

- Create escrow (10 XLM, time-gated claimants):
  `ba136a0738490b7749915c9614276049a56c5c60f42f03c90b7c668df601a03a`
  https://stellar.expert/explorer/testnet/tx/ba136a0738490b7749915c9614276049a56c5c60f42f03c90b7c668df601a03a
- Recipient claim after release:
  `fe624c5f32cf5a891b3187c8f0c485fea23980e4aba5785938229f724d27a348`
  https://stellar.expert/explorer/testnet/tx/fe624c5f32cf5a891b3187c8f0c485fea23980e4aba5785938229f724d27a348
- Balance ID: `00000000fa8f082dea3684b09435d586e25c51c529e050add57042732a96f581c1592146`

## API (testnet)

```bash
# create — releaseInSec / reclaimInSec are seconds from now
curl -X POST localhost:8787/api/escrow -H 'content-type: application/json' -d '{
  "payerSecret": "S...", "recipient": "G...", "amountXlm": "10",
  "releaseInSec": 3600, "reclaimInSec": 604800, "memo": "logo milestone 1"}'

curl -X POST localhost:8787/api/claim -H 'content-type: application/json' \
  -d '{"claimerSecret": "S...", "balanceId": "<72 hex>"}'

curl localhost:8787/api/status/<balanceId>
```

## Honest status / limitations

- **Testnet only.** Mainnet use must replace secret-key submission
  with wallet signing (Freighter/Varial) — never paste a mainnet
  secret into a web form, including this one.
- Native XLM only; USDC/stablecoin escrow needs trustline handling.
- Release is time-based, not proof-of-work-based. A milestone oracle
  (e.g. "claim unlocks when a GitHub PR merges") is the natural next
  step, likely as a Soroban contract.
- Secrets are used in memory to sign and are never stored or logged.

## Layout

- `src/escrow.js` — core: validation, predicates, create/claim/status
- `src/demo.js` — one-command end-to-end testnet demo
- `src/server.js` + `public/index.html` — JSON API and web UI
- `test/escrow.test.js` — unit tests

MIT licensed.
