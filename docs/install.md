# Docker installation

From a clone of this repository, two commands start the start page on any server with Docker and Compose.

## Start

```sh
echo "STARTPAGE_TOKEN=$(openssl rand -hex 32)" > .env
docker compose up -d
```

The first start builds the image. Then open `http://localhost:7750/?token=<the token in .env>` once; the browser keeps a cookie. You see an invented sample page until the `config` folder holds yours.

## Under another name

The server answers only to `localhost` until you list other names in `.env`:

```sh
STARTPAGE_ALLOWED_HOSTS=<your-domain>,<private-host>
```

Port 7750 is open on every host address and speaks plain HTTP, so put a TLS proxy or VPN in front for access beyond your network. `STARTPAGE_PORT` publishes another port.

## Your page

Put `dashboard.yaml` and `connections.yaml` ([the two files](concept.md#two-files)) into `config`, or name another folder with `STARTPAGE_CONFIG`. Changes apply within a second.

The folder is mounted read-only, and the container's user (uid 1000) must be able to read the files. Each `${env:NAME}` secret in `connections.yaml` needs its line in `.env`.

## What it keeps

The `state` volume holds every source's last answer, thirty days of history and earlier versions of your page. `docker compose down` keeps it; `docker compose down --volumes` deletes it.

## From the image

Every release is on ghcr.io as `ghcr.io/jkrumm/basalt-ui-startpage:<version>`, and `latest` is the newest. It needs no clone:

```sh
docker run -d -p 7750:7750 -e STARTPAGE_TOKEN=<your-token> \
  -v <your-config-folder>:/config:ro -v startpage-state:/state \
  ghcr.io/jkrumm/basalt-ui-startpage:latest
```

## Update

```sh
git pull
docker compose up -d --build
```
