# Proposal

## Why

Issue #22. After start-up the hub imports all installations at once, each over its own FTP connection. With more installations on one FTP server than it allows per host (seen: 10), the server answers "530 Sorry, the maximum number of connections (10) for your host are already connected." and those imports fail, again and again, since all share the same rhythm.

## What Changes

- At most 3 imports are connected to the same FTP server at a time; the others wait for their turn. The server is recognised by its address, whatever user or host name an installation uses
- When a server refuses a connection because too many are open, the import tries again up to 4 times, 60 s apart
- The hub logs out (`QUIT`) before it disconnects

## Capabilities

### Modified Capabilities

- `solarlog-data-source`: connection limit per FTP server, retry, log-out

## Impact

`src/source/ftp.ts`, `src/import/importSource.ts`, `src/import/runImport.ts`. No change to the configuration or to stored data.
