# Refresh taps always answer; stuck refresh cannot block forever; crashes are shown (20261220a)
- Symptom: tapping refresh (Home or Settings) did nothing and showed nothing, and Updated stayed a day old.
- Likely cause: an earlier refresh (often the quiet one that starts when the app opens) never finished, for example the phone slept mid-call, and the "already running" guard silently ignored every tap after it.
- Now: a tap while one runs shows "Already refreshing, one moment..."; a refresh stuck longer than the give-up time plus 15 seconds is abandoned so the next tap starts fresh (wall clock, not timers); any script crash shows "Something broke: ..." on screen (code names only, no data).
- Checked in headless Chrome with a relay that never answers. Version tag 20261220a. Tests not run (not on disk).
- Waiting: if taps still do nothing after this update, the on-screen "Something broke" message will name the script and line.
