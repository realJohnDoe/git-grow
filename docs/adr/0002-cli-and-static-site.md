# A local CLI and a static site, no server

As in structra, a CLI run on a local clone writes a History File, and the app is a static site on GitHub Pages that ships History Files for the Example Repos and opens any other History File the user drops on it, without uploading it anywhere. We chose this over a hosted service that clones repositories on request, because that would bring servers, cloning cost, abuse handling and private-repo access with it, none of which a visualization needs.

## Consequences

Every History File the app shows is downloaded whole by the browser, so its size on a phone is a real constraint (see the compact-format issue). A History File is valid only with the app and CLI of the same git-grow commit.
