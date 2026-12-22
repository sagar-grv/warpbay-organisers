export function workerIdleExpired(idleSince, now, idleExitSeconds) {
  const seconds = Number(idleExitSeconds);
  return Number.isFinite(seconds) && seconds > 0 && now - idleSince >= seconds * 1000;
}

