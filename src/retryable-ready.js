// Share an in-flight initialization and cache success. A failure is never
// cached: the next explicit call/refresh can recover without reloading.
export function retryableReady(initialize) {
  let pending;
  const run = () => {
    if (!pending) {
      const attempt = Promise.resolve().then(initialize);
      pending = attempt;
      attempt.catch(() => { if (pending === attempt) pending = undefined; });
    }
    return pending;
  };
  return {
    then: (resolve, reject) => run().then(resolve, reject),
    catch: reject => run().catch(reject),
    finally: done => run().finally(done)
  };
}
