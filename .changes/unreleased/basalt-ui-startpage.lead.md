# The start page as a package

The start page installs from npm (`bunx basalt-ui-startpage`) and runs as a Docker image from ghcr.io. One YAML file
describes the page; a server collects the sources and paints the last page at once, and the command line lets an agent
change the page and take the change back.
