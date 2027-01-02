# Docker installation

The start page runs from the published image on any server with Docker, or from a clone with Compose.

## From the image

Every release is on ghcr.io as `ghcr.io/jkrumm/basalt-ui-startpage:<version>`, and `latest` is the newest. It needs no clone:

```sh
docker run -d -p 7750:7750 -e STARTPAGE_TOKEN=<your-token> \
  -v <your-config-folder>:/config:ro -v startpage-state:/state \
  ghcr.io/jkrumm/basalt-ui-startpage:latest
```

The token has at least 32 characters (`openssl rand -hex 32`). The settings below are for a clone; with `docker run`, pass each as `-e NAME=value` or with `-p`.

## From a clone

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

## Update

With the image, `docker pull ghcr.io/jkrumm/basalt-ui-startpage` and start the container again. With a clone:

```sh
git pull
docker compose up -d --build
```
