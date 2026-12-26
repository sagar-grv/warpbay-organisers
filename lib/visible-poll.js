// A visible task can opt into another poll. Completed/empty pages stay idle
// until an explicit refresh, or a return after the normal refresh interval.
export function watchVisiblePage({read, apply, fail, interval, debounce = 0},
  {doc = document, now = Date.now, schedule = setTimeout, cancel = clearTimeout} = {}) {
  const controller = new AbortController();
  let timer, running = false, stopped = false, blocked = false, last = -Infinity;
  const arm = ms => { cancel(timer); timer = schedule(load, ms); };
  async function load() {
    if (stopped || blocked || running || doc.hidden) return;
    running = true; last = now();
    let repeat = false;
    try {
      const data = await read(controller.signal);
      if (!stopped) repeat = apply(data);
    } catch (error) {
      if (!stopped && error.name !== "AbortError") {
        blocked = [401,403,429,503].includes(error.status);
        fail(error);
        // Errors have a manual retry affordance: avoid polling outages.
      }
    } finally {
      running = false;
      if (repeat && !stopped && !doc.hidden) arm(interval);
    }
  }
  function visibility() {
    if (doc.hidden) { cancel(timer); return; }
    if (!stopped && !blocked && !running) arm(Math.max(0, interval - (now() - last)));
  }
  doc.addEventListener("visibilitychange", visibility);
  arm(debounce);
  return () => { stopped = true; cancel(timer); controller.abort(); doc.removeEventListener("visibilitychange", visibility); };
}
export const queueIsActive = data => data.resource?.canScan !== false &&
  (data.jobs || []).some(j => j.state === "queued" || j.state === "running");
export const jobIsActive = data => Boolean(data.counts?.waiting) && data.state !== "paused" &&
  data.state !== "cancelled" && data.resource?.canScan !== false;
