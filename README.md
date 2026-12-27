# Linkora

[![CI](https://github.com/ijayabby/Linkora-social/actions/workflows/ci.yml/badge.svg)](https://github.com/ijayabby/Linkora-social/actions/workflows/ci.yml)
[![Notification Service CI](https://github.com/ijayabby/Linkora-social/actions/workflows/notification-ci.yml/badge.svg)](https://github.com/ijayabby/Linkora-social/actions/workflows/notification-ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Telegram](https://img.shields.io/badge/Telegram-Join-blue?logo=telegram)](https://t.me/+13csp8G4ccRhY2Zk)

---

## What is Linkora?

Linkora is an open-source SocialFi platform built on Stellar and Soroban. It combines social networking with on-chain financial primitives — creator profiles, follow graphs, posts, token tipping, community pools, and a mini app ecosystem — for creators, communities, and investors. The protocol is governed on-chain and designed to give creators direct ownership of their audience and revenue.

---

## Status

| Package                     | State                                           |
| --------------------------- | ----------------------------------------------- |
| `packages/contracts`        | ✅ Core social + DeFi primitives, unit tested   |
| `packages/sdk`              | 🔧 In progress — typed contract client          |
| `apps/web`                  | 🔧 In progress — Next.js web frontend           |
| `apps/mobile`               | 🔧 In progress — Expo / React Native mobile app |
| `services/indexer`          | 🔧 In progress — off-chain event indexer        |
| `services/notification`     | 🔧 In progress — multi-channel notification svc |
| `services/dm-relay`         | 🔧 In progress — E2EE direct-message relay      |
| `services/analytics-oracle` | 🔧 In progress — on-chain analytics oracle      |
| `examples/mini-apps`        | ✅ Example mini apps available                  |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  Soroban Smart Contract  (packages/contracts)                   │
│  Profiles · Posts · Tips · Pools · Governance · Moderation      │
└───────────┬────────────────────────┬────────────────────────────┘
            │ contract calls (XDR)   │ events (Stellar RPC)
            ▼                        ▼
┌──────────────────────┐   ┌─────────────────────────────────────┐
│  SDK (packages/sdk)  │   │  Indexer (services/indexer)         │
│  LinkoraClient       │   │  PostgreSQL · full-text search API  │
│  TransactionQueue    │   └─────────────────────────────────────┘
└──────────┬───────────┘                   │  REST / WebSocket
           │                               ▼
           │              ┌────────────────────────────────────┐
           └─────────────►│  Web (apps/web) · Mobile (apps/mobile) │
                          │  Next.js 15 · Expo / React Native  │
                          └────────────────────────────────────┘
```

---

## Quick Start

```bash
# 1. Clone and run the setup script (checks prerequisites, installs deps, builds contracts)
./scripts/setup.sh

# 2. Web frontend
cd apps/web && pnpm dev           # http://localhost:3000

# 3. Mobile app
cd apps/mobile && pnpm start      # press 'a' (Android) or 'i' (iOS)

# 4. Indexer
cd services/indexer
cp .env.example .env              # fill in DATABASE_URL and SOROBAN_RPC_URL
pnpm dev

# 5. Contract tests
pnpm --filter contracts test      # or: cd packages/contracts && cargo test
```

---

## Wallet support by client and network

“Implemented” identifies a code path contributors can exercise. “Unverified”
marks combinations that need a check with a real wallet, build, or deployment.

| Client and wallet | Connection | Transaction signing | Deep links | Configured networks |
| --- | --- | --- | --- | --- |
| Web browser with Freighter | Implemented through the [wallet provider](apps/web/src/components/WalletProvider.tsx). | Implemented through the [Freighter transaction helper](apps/web/src/lib/tx.ts). | [Browser post routes](apps/web/src/app/posts) use web URLs. WalletConnect handoff and custom wallet callbacks are unsupported by the [web provider](apps/web/src/components/WalletProvider.tsx). | [Post composition](apps/web/src/components/PostComposeModal.tsx) defaults to Testnet and reads `NEXT_PUBLIC_SOROBAN_RPC_URL`, `NEXT_PUBLIC_NETWORK_PASSPHRASE`, and `NEXT_PUBLIC_CONTRACT_ID`. The [Horizon map](apps/web/src/config/networks.ts) also includes Mainnet (`PUBLIC`/`MAINNET`) and Futurenet for balance reads. End-to-end signing on those networks is unverified. |
| Native iOS and Android with WalletConnect | Implemented on the [Connect Wallet screen](apps/mobile/app/connect.tsx) with a project ID and a compatible installed wallet. Real-device pairing is unverified. | The [native adapter](apps/mobile/context/WalletContext.tsx) implements `stellar_signXDR`. End-to-end signing and submission through the [transaction hook](apps/mobile/hooks/useSubmitTx.ts) are unverified. | The [adapter](apps/mobile/context/WalletContext.tsx) opens the wallet pairing URI. Automatic return is unverified. The [app config](apps/mobile/app.json) registers `linkora://` for content, with [post, profile, pool, and DM routes](apps/mobile/utils/deepLinks.ts). iOS HTTPS association is unverified and Android HTTPS app links are unconfigured. | [Mobile presets](apps/mobile/context/NetworkContext.tsx) configure Testnet (default) and Mainnet. Both have placeholder contract IDs and end-to-end contract calls are unverified. Futurenet is unsupported. |
| Expo app in a browser with Freighter | The [Connect Wallet route](apps/mobile/app/connect.tsx) and [Freighter address adapter](apps/mobile/context/WalletContext.tsx) provide a browser connection path. It is unverified end to end. Native Freighter extension connection is unsupported. | Freighter signing is unsupported by the [Expo transaction hook](apps/mobile/hooks/useSubmitTx.ts), which expects the wallet kit. | Native scheme registration lives in the [Expo app config](apps/mobile/app.json). Browser wallet handoff is unsupported on the [Freighter connection path](apps/mobile/context/WalletContext.tsx). | The [mobile presets](apps/mobile/context/NetworkContext.tsx) supply Testnet and Mainnet labels. The [Freighter adapter](apps/mobile/context/WalletContext.tsx) requests the address. Agreement between the wallet network and the app selection is unverified. |

## Testing

```bash
# Contract unit tests
pnpm --filter contracts test

# Indexer database migrations (requires Docker + Compose v2)
# Spins up a throwaway PostgreSQL, applies all migrations forward, checks the
# schema against the committed snapshot, verifies idempotency on re-apply, and
# tears the database down. Runs in well under a minute.
bash tests/migrations/test-migrations.sh
```

See [`services/indexer/migrations/README.md`](./services/indexer/migrations/README.md)
for the migration authoring rules, reversibility policy, and how to refresh the
schema snapshot after an intentional change.

---

## Documentation

| Document                                                         | Description                                               |
| ---------------------------------------------------------------- | --------------------------------------------------------- |
| [Contract API Reference](./docs/CONTRACT_API.md)                 | Full function reference, storage layout, and event schema |
| [System Architecture](./docs/ARCHITECTURE.md)                    | Component overview and data flows                         |
| [Composer drafts](./docs/COMPOSER_DRAFTS.md)                     | Saving, restoring and clearing unfinished web posts       |
| [Design System](./docs/design/README.md)                         | UI/UX specifications and brand identity                   |
| [Mobile UI Spec](./docs/design/MOBILE_SPEC.md)                   | Screen inventory, components, tokens, accessibility       |
| [Mobile Developer Guide](./docs/mobile/DEVELOPER_GUIDE.md)       | Expo setup, simulators, EAS builds                        |
| [Web keyboard navigation](./docs/KEYBOARD_NAVIGATION.md)         | Shortcuts by route and keyboard-only help                 |
| [Indexer Design](./docs/indexer/INDEXER_DESIGN.md)               | Event indexing strategy and search API                    |
| [Indexer Migrations](./services/indexer/migrations/README.md)    | Migration rules, reversibility policy, and testing        |
| [Mini Apps Developer Guide](./docs/mini-apps/DEVELOPER_GUIDE.md) | Build and submit a Linkora mini app                       |
| [Mini Apps Bridge API](./docs/mini-apps/BRIDGE_API.md)           | Bridge method reference                                   |
| [Security Policy](./SECURITY.md)                                 | Vulnerability disclosure guidance                         |

---

## Docker Resource Limits

Each service in `docker-compose.yml` has explicit memory limits via
`deploy.resources.limits` to prevent OOM issues during local development:

| Service            | Memory limit | Rationale                                    |
| ------------------ | ------------ | -------------------------------------------- |
| `postgres`         | 512 MB       | Shared DB; sufficient for a dev dataset      |
| `redis`            | 64 MB        | Rate-limit counters only                     |
| `indexer`          | 512 MB       | Full-text search + event replay              |
| `dm-relay`         | 256 MB       | WebSocket connections + E2EE message routing |
| `analytics-oracle` | 512 MB       | On-chain metric aggregation                  |

> **Note**: `deploy.resources` is honoured by Docker Compose v2 with the
> default `local` driver. If you use an older Compose file or a Swarm/ECS
> deploy target, the limits are still respected — they map to container-level
> `--memory` flags.

---

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for how to set up your environment, branch conventions, and the PR process.

---

## License

[MIT](./LICENSE)
