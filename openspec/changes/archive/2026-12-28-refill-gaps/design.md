# Design

## Decisions

- **A gap is what the stored data section shows**: missing days, days with a daily yield only and days with an interruption of at least two hours. The refill uses the same calculation, so the button and the list never disagree. Today is left to the regular import, and so are days before the first stored one.
- **Every database is judged by itself**, because one that was unreachable for a while has other gaps. The files are read once for all of them, and each gets only the points of its own days.
- **The gaps are queried when the refill starts**, not sent by the browser, so an outdated page does no harm.
- **It runs in the scheduler as a job of the installation.** It never overlaps with an import of the same installation, and it takes one of the 3 connections per FTP server like an import does.
- **Its result is separate from the one of the last import.** A failed refill must neither look like a failed import nor hide one. The next import keeps its time, or starts right after a refill that took longer.
- **A day counts as filled when something new was stored**: a minute record in an hour that had none, or a daily yield on a day that had none. Reading a day again whose file holds nothing new does not count, so the result does not promise too much.
- **No retry for an unreachable database**, unlike the import: the user is waiting and can press the button again.
- **HTTP sources are asked per gap.** They have no directory listing, so every day is one request. Looking stops after 31 days without a file in each gap, as in an import.

## Risks

- A day on which the Solar-Log was off has no records in its file. It stays a gap and is read again each time the button is pressed.
