// A deploy removes the files of the previous build. When a page from that build asks
// for one of them, load the page again to get the current build.
(() => {
  const key = "almanak-reloads";
  let waiting = false;
  const recover = () => {
    if (waiting || !navigator.onLine) {
      return;
    }
    const now = Date.now();
    try {
      let parsed = [];
      try {
        parsed = JSON.parse(sessionStorage.getItem(key) ?? "[]");
      } catch {
        parsed = [];
      }
      const recent = Array.isArray(parsed)
        ? parsed.filter(
            (time) => typeof time === "number" && now - time < 60_000
          )
        : [];
      // Stop after three tries, so that a real fault cannot reload the page forever.
      if (recent.length >= 3) {
        return;
      }
      sessionStorage.setItem(key, JSON.stringify([...recent, now]));
      waiting = true;
      // The new files can take a few seconds to reach every server.
      setTimeout(() => location.reload(), recent.length * 2000);
    } catch {
      // Blocked storage: fail closed so we cannot reload in a loop.
    }
  };
  addEventListener(
    "error",
    ({ target }) => {
      const file = target?.src ?? target?.href;
      if (typeof file === "string" && file.includes("/assets/")) {
        recover();
      }
    },
    true
  );
  addEventListener("vite:preloadError", recover);
})();
