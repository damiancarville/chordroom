(() => {
  "use strict";

  const status = document.getElementById("offline-status");
  if (location.protocol === "file:") {
    status.textContent = "Local file mode. Use the published HTTPS site for Home Screen installation and offline updates.";
    return;
  }
  if (!globalThis.isSecureContext || !("serviceWorker" in navigator)) {
    status.textContent = "Offline installation is unavailable in this browser or preview. Use the HTTPS site in Safari on your iPhone.";
    return;
  }

  let registration;
  let failure = "";
  function renderStatus() {
    const ready = registration?.active?.state === "activated";
    if (failure) {
      status.textContent = `${failure} ${ready ? "The previously downloaded version remains available offline." : "Offline use is not ready."}`;
    } else if (registration?.waiting) {
      status.textContent = "Update downloaded. Save your work, then close all Chordroom tabs and the Home Screen app. Reopen to use the update.";
    } else if (ready) {
      status.textContent = navigator.onLine
        ? "Ready for offline use. Songs save on this device; Save file keeps a backup."
        : "Offline - using the downloaded app. Songs still save on this device.";
    } else {
      status.textContent = "Downloading the app for offline use. Keep this page open.";
    }
  }

  function watchWorker(worker) {
    if (!worker) return;
    worker.addEventListener("statechange", () => {
      if (worker.state === "redundant") {
        failure = "The offline download did not finish. Check your connection and reopen the app to retry.";
        console.error("Chordroom: offline worker installation failed.");
      }
      renderStatus();
    });
  }

  navigator.serviceWorker.addEventListener("controllerchange", renderStatus);
  window.addEventListener("online", renderStatus);
  window.addEventListener("offline", renderStatus);
  renderStatus();
  navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" }).then((result) => {
    registration = result;
    watchWorker(result.installing);
    result.addEventListener("updatefound", () => {
      failure = "";
      watchWorker(result.installing);
      renderStatus();
    });
    renderStatus();
  }).catch((error) => {
    console.error("Chordroom: could not enable offline use:", error);
    failure = "Offline setup failed. Check your connection and browser permissions, then reopen the app.";
    renderStatus();
  });
})();
