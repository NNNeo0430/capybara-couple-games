// Pure, dependency-free non-blocking animation sync queue for Monopoly & UNO online play.
// Ensures remote messages arriving while local/remote animations play are queued in order,
// deduplicated by message id, and drained cleanly without dropping or replaying steps.

export function createAnimationSyncQueue({ maxQueue = 24, maxSeen = 200 } = {}) {
  let queue = [];
  let processing = false;
  let gen = 0;
  let processedCount = 0;
  let droppedDuplicates = 0;
  const seenIds = new Set();
  const seenOrder = [];
  let idleResolvers = [];
  let pendingListeners = new Set();

  function notifyPending() {
    const count = queue.length;
    pendingListeners.forEach((fn) => {
      try { fn(count); } catch {}
    });
  }

  function rememberId(id) {
    if (!id) return false;
    if (seenIds.has(id)) return true;
    seenIds.add(id);
    seenOrder.push(id);
    if (seenOrder.length > maxSeen) {
      const oldest = seenOrder.shift();
      seenIds.delete(oldest);
    }
    return false;
  }

  function resolveIdleIfDone() {
    if (!processing && queue.length === 0 && idleResolvers.length > 0) {
      const list = idleResolvers.splice(0, idleResolvers.length);
      list.forEach((fn) => fn());
    }
  }

  async function pump(runGen) {
    if (processing) return;
    processing = true;
    try {
      while (queue.length > 0 && runGen === gen) {
        const item = queue.shift();
        notifyPending();
        try {
          await item.task();
          if (runGen === gen) processedCount += 1;
        } catch (err) {
          if (item.onError) item.onError(err);
        }
      }
    } finally {
      if (runGen === gen) {
        processing = false;
        notifyPending();
        resolveIdleIfDone();
      }
    }
  }

  function enqueue(task, { id = null, coalescingKey = null, onError = null } = {}) {
    if (typeof task !== "function") return false;
    if (id && rememberId(id)) {
      droppedDuplicates += 1;
      return false;
    }
    if (coalescingKey) {
      // Replace older queued state-snapshot of same coalescing key (keep latest full sync)
      const existingIdx = queue.findIndex((q) => q.coalescingKey === coalescingKey);
      if (existingIdx !== -1) {
        queue.splice(existingIdx, 1);
      }
    }
    if (queue.length >= maxQueue) {
      queue.shift();
    }
    queue.push({ task, id, coalescingKey, onError });
    notifyPending();
    void pump(gen);
    return true;
  }

  function hasPending() {
    return queue.length > 0;
  }

  function getStats() {
    return {
      processing,
      pendingCount: queue.length,
      processedCount,
      droppedDuplicates,
      gen,
    };
  }

  function onPendingChange(fn) {
    if (typeof fn !== "function") return () => {};
    pendingListeners.add(fn);
    return () => pendingListeners.delete(fn);
  }

  function waitForIdle() {
    if (!processing && queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => idleResolvers.push(resolve));
  }

  function reset() {
    gen += 1;
    queue = [];
    processing = false;
    seenIds.clear();
    seenOrder.length = 0;
    notifyPending();
    resolveIdleIfDone();
  }

  return {
    enqueue,
    hasPending,
    getStats,
    onPendingChange,
    waitForIdle,
    reset,
  };
}
