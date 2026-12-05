export function pollWhileVisible(refresh: (signal: AbortSignal) => Promise<void>, interval: number) {
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    clearTimeout(timer);
    request?.abort();
    request = undefined;
  }

  async function run() {
    if (document.visibilityState !== 'visible' || request) return;
    const controller = new AbortController();
    request = controller;
    try {
      await refresh(controller.signal);
    } finally {
      if (request === controller) {
        request = undefined;
        timer = setTimeout(() => void run(), interval);
      }
    }
  }

  function visibilityChanged() {
    if (document.visibilityState === 'visible') void run();
    else stop();
  }

  document.addEventListener('visibilitychange', visibilityChanged);
  void run();
  return () => {
    document.removeEventListener('visibilitychange', visibilityChanged);
    stop();
  };
}
