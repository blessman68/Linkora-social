# Recovering from contract errors

Decode a numeric failure only after identifying the originating contract and
error type. The [Rust enums](../packages/contracts/contracts/linkora-contracts/src/errors.rs)
define the codes below. In [lib.rs](../packages/contracts/contracts/linkora-contracts/src/lib.rs),
`panic_with_error` emits typed errors, while many guards use
[`require_with_error!`](../packages/contracts/contracts/linkora-contracts/src/validation.rs)
and panic with text. Host authorization failures can also arrive separately.
Preserve unknown diagnostics instead of guessing a code from a message.

Before resubmitting a write with uncertain status, check the transaction hash
and current state. After correcting the cause, simulate a fresh invocation
and obtain authorization again. Never automatically replay a transfer.


## Initialization and availability

| Code and variant | Client action |
| --- | --- |
| 100 `AlreadyInitialized` | Confirm the existing configuration and skip initialization. |
| 101 `NotInitialized` | Wait for the operator to initialize the intended deployment. |
| 119 `AlreadyPaused`, 120 `NotPaused` | Read the pause flag. Stop if it already matches the request. |
| 121 `ContractPaused` | Wait for an authorized resume and refresh state. |

## Profiles and posts

| Code and variant | Client action |
| --- | --- |
| 1 `Expired` | RentError from get_profile. Request storage recovery and re-read before offering registration. |
| 102 `UsernameTaken` | Offer another available username. |
| 103 `UsernameTooShort`, 104 `UsernameTooLong` | Use 3–32 ASCII letters, digits or underscores. Start with a letter and avoid reserved names. |
| 111 `ProfileNotFound` | Check the account and network. Register only if the profile is genuinely absent. |
| 105 `ContentTooLong`, 106 `ContentEmpty` | Supply nonempty content within get_max_post_content_len in UTF-8 bytes. |
| 139 `InvalidPostId` | Correct the post identifier before lookup. |
| 110 `PostNotFound` | Refresh the feed and stop if the post is gone. |
| 140 `ZeroAddress` | Replace the zero account or contract placeholder with the intended address. |

## Social graph

| Code and variant | Client action |
| --- | --- |
| 107 `Blocked` | Respect the block and stop the interaction. |
| 108 `NotBlocked` | Refresh the block list. Skip an already completed unblock. |
| 122 `AlreadyFollowing`, 123 `NotFollowing` | Read the relationship. Skip redundant follow or unfollow requests. |
| 124 `SelfInteractionNotAllowed` | Select a different counterparty. |
| 128 `GraphEntryExpired` | Refresh or restore the expired relationship before relying on it. |

## Pools, balances and tips

| Code and variant | Client action |
| --- | --- |
| 112 `PoolNotFound`, 113 `PoolExists` | Refresh the pool ID. Select an existing pool for access or an unused ID for creation. |
| 114 `InvalidThreshold` | Choose a positive threshold no greater than the eligible admin count. |
| 115 `InsufficientSigners` | Collect enough distinct eligible approvals. |
| 116 `UnauthorizedSigner` | Replace an ineligible signer with a current authorized signer. |
| 117 `LowBalance` | Check the available balance and reduce the amount or wait for funding. |
| 118 `WrongToken` | Confirm the expected token contract before asking for a new signature. |
| 125 `InvalidAmount` | Supply a positive amount within protocol bounds in token base units. |
| 126 `TipCooldownNotExpired` | Wait for the tipper and post cooldown to elapse in ledgers. |
| 127 `InvalidCooldown` | For set_tip_cooldown_window use at least one ledger within u32 range. |
| 130 `PoolAdminNotFound`, 131 `PoolAdminExists` | Refresh membership before removing or adding a pool admin. |

## Authorization and role changes

| Code and variant | Client action |
| --- | --- |
| 109 `Unauthorized` | Check the connected account and requested operation. Ask the authorized owner to sign. |
| 129 `RoleRequired` | Require the appropriate role before retrying. Re-signing alone cannot grant it. |
| 141 `CannotRemoveLastAdmin`, 142 `CannotRemoveLastUpgrader` | Grant and verify a replacement Admin or Upgrader respectively before revoking the current holder. |

## Governance and moderation

| Code and variant | Client action |
| --- | --- |
| 132 `ProposalNotFound` | Refresh proposals and verify the ID on this deployment. |
| 133 `ProposalNotPassed` | Check the outcome. Wait if voting is open, otherwise stop on rejection. |
| 134 `TimeLockNotExpired` | Read the execution boundary and wait until the lock expires. |
| 135 `QuorumNotMet` | Check participation and voting deadline. Do not execute without quorum. |
| 136 `AlreadyVoted` | Show the recorded vote and disable repeat submission. |
| 137 `ReportNotFound` | Reload reports and select an existing report. |
| 138 `InvalidVerdict` | Offer only supported verdicts for the current report state. |

## Examples

- **Validation (103)**. Replace `ab` with an available name such as `ab_7`.
  The username guard can return a text panic for the short input.
- **Authorization (141)**. Even an authenticated Admin calling `revoke_role`
  cannot remove the sole Admin. The last-holder guard emits this typed code.
- **Timing (126)**. If the last tip was at ledger 500 and
  `get_tip_cooldown_window` returns 20, the same tipper and post pass the
  cooldown check at 520. Recheck the window before submitting. The current
  `tip` guard uses a text panic when the elapsed count is too small.
