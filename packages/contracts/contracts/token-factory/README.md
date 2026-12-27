# Creator token deployment inputs

Use the factory contract address for deployment. Save the returned child contract
address for balance queries and the SDK’s `setProfile` call.

## Configure the factory once

1. Upload compatible token WASM on the target network. Keep its nonzero
   `BytesN<32>` code hash. The child must accept an empty constructor and
   expose `initialize(admin, decimal, name, symbol)` and `mint(to, amount)`.
2. Deploy the factory and set the SDK’s `tokenFactoryId` to its contract address.
3. Call `initialize(admin: Address, token_wasm_hash: BytesN<32>)` with the
   factory admin’s authorization. A second initialization fails.
4. Compare `get_token_wasm_hash()` with the uploaded hash. Only the admin can
   call `update_token_wasm(new_wasm_hash)`. This affects future deployments.

## Deploy one token

Pass these arguments to `deploy_creator_token` in order.

| Input | Soroban type | Meaning |
| --- | --- | --- |
| `deployer` | `Address` | Authorizes deployment, administers the child and receives the initial mint. |
| `name` | `String` | Display name, 1–64 bytes in UTF-8. |
| `symbol` | `String` | Ticker, 1–16 bytes in UTF-8. Reusing the same deployer and symbol targets the same address. |
| `decimals` | `u32` | Display precision. One whole token equals 10 raised to this power in base units. |
| `initial_supply` | `i128` | Base units. Positive amounts trigger minting. Zero and negative amounts skip it. The factory does not enforce its declared supply cap. |

**Build caveat** — [The factory source](src/lib.rs) defines `MAX_DECIMALS`
twice (38 and 18). This prevents compilation as written. The validation message
mentions 38, but the upper bound needs resolution. Seven fits both definitions.

The factory hashes the deployer’s XDR followed by the symbol bytes with SHA-256
to derive a 32-byte salt. It deploys the child, initializes it with the deployer
as admin, optionally mints, emits `CreatorTokenDeployedEvent` with both
addresses and the name and symbol, then returns the child `Address`.

## Local deployment trace

This source walkthrough uses synthetic address aliases `G_ADMIN`, `G_CREATOR`,
`C_FACTORY` and `C_CHILD`. Substitute local account and contract addresses.
Let `H` be the uploaded child code hash. The placeholder hash in
[the initialization tests](src/test.rs) cannot supply executable code.

```text
G_ADMIN authorizes C_FACTORY.initialize(G_ADMIN, H)
C_FACTORY.get_token_wasm_hash()                                      → H
G_CREATOR authorizes the deployment and its nested calls
C_FACTORY.deploy_creator_token(G_CREATOR, "Orbit", "ORB", 7, 25000000) → C_CHILD
C_CHILD.symbol()                                                     → "ORB"
C_CHILD.decimals()                                                   → 7
C_CHILD.balance(G_CREATOR)                                           → 25000000
```

The SEP-41 balance displays as 2.5 ORB. In the [TypeScript client](../../../sdk/src/client.ts),
pass `initialSupply: 25000000n`. The `deployCreatorToken` builder returns XDR.
Simulation via `simulateDeployCreatorToken` predicts an address or returns
`null`. Read the committed address from the successful invocation result.

With the same authorization, calling
`C_FACTORY.deploy_creator_token(G_CREATOR, "Orbit", "", 7, 25000000)`
fails with `symbol must be 1-16 characters` before child deployment.
