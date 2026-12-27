#!/usr/bin/env python3
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SERVICES = (ROOT / "services" / "indexer" / "migrations", ROOT / "services" / "dm-relay" / "migrations")


def main() -> int:
    failed = False
    for service_dir in SERVICES:
        if not service_dir.is_dir():
            continue
        identities = {}
        for migration in sorted(service_dir.glob("*.sql")):
            identities.setdefault(migration.stem, []).append(migration.name)
        duplicates = {identity: names for identity, names in identities.items() if len(names) > 1}
        if duplicates:
            failed = True
            print(f"Duplicate migration identifiers in {service_dir.relative_to(ROOT)}:")
            for identity, names in duplicates.items():
                print(f"  {identity}: {', '.join(names)}")
    if failed:
        return 1
    print("Migration identifiers are unique within each service.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
