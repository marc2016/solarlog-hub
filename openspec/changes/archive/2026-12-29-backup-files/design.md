# Design

## Decisions

- **Files are recognised by name**: `.dat` with `backup` or `config` in the name. A real directory holds `backup_data_13.01.19.dat` and `config_<id>.dat`; the manual names `solarlog_backup_YYMMDD.dat` and `solarlog_config.dat`. Unfinished uploads (`.part`) are left out.
- **The same rule guards the download**, together with a ban on path separators and control characters, so no other file and no FTP command gets through.
- **Only `write`**: the configuration of a Solar-Log may contain passwords, and the hub shows its own secrets to nobody.
- **The date in the name wins over the file time**, which is lost when files are copied to another server.
- **Loaded once per visit, not polled and not stored.** Each request takes one of the 3 connections per FTP server. It waits at most 30 s for one and never retries, because a user is waiting.
- **Only the directory of the installation is searched**, the same one the import reads.

## Risks

- A Solar-Log can save its backups to another directory or server than its data. These are not found.
- A file is held in memory during the download.
