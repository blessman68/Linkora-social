"""Check provisioned Grafana identifiers without contacting a Grafana server."""

import json
import sys
from pathlib import Path


def record(seen, kind, value, location):
    if value is None or value == "":
        return False
    first = seen.setdefault(str(value), location)
    if first != location:
        print(f"Duplicate {kind} {value!r} at {first} and {location}", file=sys.stderr)
        return True
    return False


def check_panels(container, path, seen):
    failed = False
    for field in ("panels", "rows"):
        for index, panel in enumerate(container.get(field) or []):
            location = f"{path}.{field}[{index}]"
            failed |= record(seen, "panel ID", panel.get("id"), location + ".id")
            failed |= check_panels(panel, location, seen)
    return failed


def main(directory):
    dashboards = {}
    failed = False
    for file in sorted(directory.rglob("*.json")):
        dashboard = json.loads(file.read_text(encoding="utf-8"))
        failed |= record(dashboards, "dashboard UID", dashboard.get("uid"), f"{file}.uid")
        failed |= check_panels(dashboard, str(file), {})
    return int(failed)


if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("dashboards")
    sys.exit(main(root))
