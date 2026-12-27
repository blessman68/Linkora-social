# Managing pool approvals

Read `get_pool(pool_id)` before collecting signatures. Its `threshold` is the
minimum number of administrators who must approve a withdrawal or a change
to membership or threshold. `get_pool_admins(pool_id)` returns just the roster.

A caller with the contract's Admin role authorizes
`create_pool(admin, pool_id, token, initial_admins, threshold)`. The threshold
must be positive and at most the initial list length. Supply distinct, nonzero
addresses. Creation checks for zero addresses but does not deduplicate the
list, so duplicates can make the required number of signatures impossible.
The creator only gets a pool vote if listed.

## Changing an existing pool

Collect at least the **current** threshold of distinct, nonzero administrator
addresses. Every supplied signer must belong to the current roster and
authorize the call, even if enough other signers have approved.

| Call | Effect and constraints |
| --- | --- |
| `add_pool_admin(signers, pool_id, new_admin)` | Adds a nonzero address outside the roster. The new member can sign subsequent calls. The threshold stays fixed. |
| `remove_pool_admin(signers, pool_id, admin)` | Removes an existing nonzero member, who may sign this call. The remaining count must still meet the unchanged threshold. |
| `update_pool_threshold(signers, pool_id, threshold)` | Keeps the roster and sets the minimum to an integer from 1 through 100, bounded by the roster size. |

## Example with three administrators

Start with Alice and Bo at 2 of 2. Both authorize adding Chen, giving
2 of 3. Alice and Chen can now authorize an increase to 3 of 3.

If all three propose 4, the call fails with `threshold cannot exceed admin count`.
Reading the pool again still shows 3 of 3. Removing Chen now would fail with
`threshold unreachable after removal`. First have **all three** authorize
lowering the threshold to 2. Alice and Bo can then remove Chen, leaving 2 of 2.

See the [pool entry points](../packages/contracts/contracts/linkora-contracts/src/lib.rs)
and [signer validation](../packages/contracts/contracts/linkora-contracts/src/validation.rs).
