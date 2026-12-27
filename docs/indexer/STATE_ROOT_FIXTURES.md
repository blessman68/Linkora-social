# Reproduce a state root from fixtures

Choose the calculation used by the value you are auditing. The
[verification CLI](../../services/indexer/src/cli/verify-state.ts) calls
`computeStateRoot` on **current** tables. Its ledger argument does not rewind
the database. Use a snapshot at the target ledger. The
[commit handler](../../services/indexer/src/index.ts) calls
`applyStateRootDelta` and stores an accumulator-based root for gossip.
These can differ even on identical rows.

## Encode the rows

Use the following column order from [stateRoot.ts](../../services/indexer/src/stateRoot.ts).
The scan reads by the keys shown, then sorts the resulting hashes separately.

| Table | SQL order | Fields concatenated left to right |
| --- | --- | --- |
| posts | id | id, author, content, tip_total, like_count, deleted_at |
| follows | follower, followee | follower, followee, created_at |
| profiles | address | address, username, creator_token, updated_ledger |
| pools | pool_id | pool_id, token, balance, admins, threshold, created_ledger, updated_ledger |

Use PostgreSQL text casts verbatim, including numeric scale, timestamp zone
and formatting, and the exact `admins::text` representation. Null post content
and deletion time become empty strings. Concatenate without delimiters,
quotes or trailing newline. On a UTF-8 database, hash the UTF-8 bytes with
SHA-256 and emit 64 lowercase hex digits.

- **Full scan** sorts each table's leaf hex strings lexicographically once.
  Hash adjacent pairs as concatenated hex **text**, duplicating an odd last
  leaf. Repeat in layer order until one hash remains. A single leaf stands alone.
- **Live accumulator** starts at zero and XORs the 256-bit leaf values per table.
  For an edit, XOR out the previous hash and XOR in its replacement.
  Restore leading zeros to 64 digits.
- Both use 64 zero digits for an empty table. Hash the 256 characters of
  posts + follows + profiles + pools in that order. No ledger number enters the digest.

## Change one like

Start with two posts in the column order above, `(1,A,hi,0,0,NULL)` and
`(2,B,yo,0,0,NULL)`. Leave all other tables empty. Changing only post 1's
like count from 0 to 1 changes its input from `1Ahi00` to `1Ahi01`.

Run with Node.js. The two leaves need just one Merkle pairing.

```sh
node <<'JS'
const hash = s => require('node:crypto').createHash('sha256').update(s).digest('hex')
for (const likes of ['0','1']) {
  const leaves = [hash('1Ahi0'+likes),hash('2Byo00')].sort()
  const merkle = hash(leaves.join(''))
  const xor = leaves.reduce((a,h)=>a ^ BigInt('0x'+h),0n).toString(16).padStart(64,'0')
  for(const posts of [merkle,xor]) console.log(likes,hash(posts+'0'.repeat(192)))
}
JS
```

Expected output, full scan followed by live accumulator for each count

```text
0 a40918ebee6fb5d370412a37f3a4eb02cbdd2111c3184a1066df1a3d4c895678
0 fa22802d9f04e96d28476a32528bba59ec0bee128403c6a41a7621bf77dfcd50
1 5bc97cf2efb454f358fdfb6b6265a1d2754bb856a0474d8fc74fdf0d5846f1ce
1 e6464a81c9772311359ed0bc1a7a93a0c66768ba62991153186a398a266a8d20
```
