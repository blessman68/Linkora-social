# Reading mini-app manifest errors

These complete `linkora-manifest.json` examples use the checked-in
[Draft 7 schema](manifest.schema.json). Paths below are JSON Pointers.
Array indices start at zero.

## Minimal valid manifest

```json
{
  "name": "Notes",
  "version": "1.0.0",
  "entryPoint": "./index.html",
  "permissions": []
}
```

All four required keys are present. The name fits the 1–50 character range,
the version has three numeric components, and the entry point is a string.
An empty permissions list requests no scopes and satisfies `uniqueItems`.
Only `description` and `icon` may be added.

## Missing required fields

```json
{
  "name": "Notes",
  "version": "1.0.0"
}
```

Both failures point to `#/required`. Ajv reports the containing object
(`instancePath` is the empty string at the root). Append
`params.missingProperty` to identify each missing field, `/entryPoint` and
`/permissions`. Restore both values from the valid example.

## Unsupported version and permission

```json
{
  "name": "Notes",
  "version": "1.0",
  "entryPoint": "./index.html",
  "permissions": ["wallet.read", "wallet.write"]
}
```

| Field | Schema rule | Fix |
| --- | --- | --- |
| `/version` | `#/properties/version/pattern` | Use `1.0.0`. |
| `/permissions/1` | `#/properties/permissions/items/enum` | Remove `wallet.write`. The first item is valid. |

Allowed scopes are `wallet.read`, `wallet.sign`, `profile.read` and
`post.create`. Each may appear once.

## Reproduce the diagnostics

From the repository root with SDK dependencies installed, run this command
to validate the fenced JSON above in order. Expect one success followed by
two errors for each invalid example.

```sh
cd packages/sdk && node --input-type=module <<'JS'
import Ajv from "ajv";
import { readFileSync } from "node:fs";
const read = file => readFileSync("../../docs/mini-apps/" + file, "utf8");
const validate = new Ajv({ allErrors: true }).compile(JSON.parse(read("manifest.schema.json")));
for (const [, json] of read("MANIFEST_EXAMPLES.md").matchAll(/\x60{3}json\n([\s\S]*?)\x60{3}/g)) {
  console.log(validate(JSON.parse(json)) ? "valid" : validate.errors);
}
JS
```

The [SDK validator](../../packages/sdk/src/mini-apps/validateManifest.ts)
uses a separate schema with length limits for `entryPoint` (2,048) and
`icon` (100,000). It uses Ajv's default settings and may stop at the first
failure. Fix that field and validate again.
