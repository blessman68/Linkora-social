# From a local HTTP request to a Grafana measurement

The [monitoring override](../docker-compose.monitoring.yml) adds Loki, Promtail
and Grafana to the [base stack](../docker-compose.yml). Its dashboard counts
log lines with LogQL. There is no Prometheus server in this pair of files.
Use a disposable HTTP service with the same Docker labels as the application
services to get a predictable access line without setting up Stellar or a database.

## Start the collectors

Use a trusted local Docker Engine with Compose v2, curl and a POSIX shell.
Promtail needs access to the Docker socket at `/var/run/docker.sock` and
mounts `/var/lib/docker/containers`. Run from the repository root in one shell.
Use a fresh Compose project so cleanup only affects this walkthrough.

```sh
monitor() {
  docker compose -p linkora-walkthrough -f docker-compose.yml \
    -f docker-compose.monitoring.yml --profile monitoring "$@"
}
monitor config --services
monitor up -d loki promtail grafana
monitor ps
curl -fsS http://127.0.0.1:3100/ready
curl -fsS http://127.0.0.1:3200/api/health
```

Wait for Loki to report `ready` and Grafana to report database health `ok`.
If startup stalls, inspect `monitor logs --tail=40 loki promtail grafana`.
The full stack command is `monitor up -d`. It also starts application workers
and databases. The override labels indexer, dm-relay and analytics-oracle
for collection. A running base service without `logging=loki` is excluded.

## Produce one identifiable line

```sh
docker run -d --rm --name linkora-demo --log-driver json-file \
  --label logging=loki --label service=demo \
  -p 127.0.0.1:8088:80 nginx:alpine
sleep 12
curl -fsS -o /dev/null 'http://127.0.0.1:8088/?trace=first-metric'
docker logs linkora-demo 2>&1 | grep first-metric
```

The access line should contain `GET /?trace=first-metric` and status 200.
[Promtail](../monitoring/promtail/promtail.yaml) refreshes Docker discovery
every ten seconds. It assigns `job=linkora`, copies the service label and
pushes to `http://loki:3100/loki/api/v1/push` inside Compose.
Allow a few seconds for delivery, then ask Loki for the last five minutes.

```sh
curl -fsSG http://127.0.0.1:3100/loki/api/v1/query \
  --data-urlencode 'query=sum(count_over_time({job="linkora",service="demo"} |= "first-metric" [5m]))'
```

Look for a result value of `"1"` after one matching request. Repeating the
request adds another line while both are inside the window.

## See the measurement

Open [Grafana](http://127.0.0.1:3200) with `admin` / `linkora` unless
`GRAFANA_ADMIN_USER` or `GRAFANA_ADMIN_PASSWORD` overrides the initial login.
In Explore select **Loki** and paste the query inside the shell quotes,
omitting `query=`. Use an instant query for the same count.

Open **Dashboards → Linkora Services → Log rate by service**. Select the
last five minutes and refresh. The [panel](../monitoring/grafana/provisioning/dashboards/linkora-services.json)
uses `sum by (service) (count_over_time({job="linkora"}[$__interval]))`.
The demo series includes startup lines too. Each point counts lines in its
interval, so use the filtered query above to isolate the request.

If Grafana reports an unknown data source, the panel references UID `loki`
while [provisioning](../monitoring/grafana/provisioning/datasources/loki.yaml)
sets only the name. Create a dashboard with a Time series panel, explicitly
select **Loki**, paste the filtered expression and run it as a range query.

## Absent target or idle service?

- **Absent**. Run `docker ps --filter label=logging=loki`. If the service
  is missing, check whether it stopped or lacks the discovery label. Inspect
  Promtail's internal targets page with
  `docker run --rm --network "container:$(monitor ps -q promtail)" curlimages/curl http://127.0.0.1:9080/targets`.
  Port 9080 is internal. If a labeled container stays absent after a refresh,
  inspect `monitor logs promtail` for socket or Docker API errors.
- **Idle**. A discovered target with older lines in Explore under
  `{job="linkora",service="demo"}` can have an empty five-minute result.
  Send the request again. A new matching line confirms delivery.
- **Delivery failure**. If the line appears in Docker logs alone, inspect
  `monitor logs promtail loki` for push errors and search by
  `{job="linkora",container="linkora-demo"}` to catch service label changes.

Remove the disposable server and stop the project. Named volumes persist.

```sh
docker stop linkora-demo
monitor down
```
