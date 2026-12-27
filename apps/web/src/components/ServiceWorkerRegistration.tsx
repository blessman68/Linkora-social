"use client";

import { useEffect, useState } from "react";

export function watchUpdates(
  workers: ServiceWorkerContainer,
  registration: ServiceWorkerRegistration,
  offer: (update: { activate: () => void } | null) => void,
  reload: () => void
) {
  let installing: ServiceWorker | null = null;
  let accepted: ServiceWorker | null = null;

  function checkWaiting() {
    const worker = registration.waiting;
    if (!workers.controller || !worker || accepted) return;
    offer({
      activate() {
        if (accepted || registration.waiting !== worker) return;
        accepted = worker;
        offer(null);
        worker.postMessage({ type: "SKIP_WAITING" });
      },
    });
  }

  function trackInstallation() {
    installing?.removeEventListener("statechange", checkWaiting);
    installing = registration.installing;
    installing?.addEventListener("statechange", checkWaiting);
    checkWaiting();
  }

  function controllerChanged() {
    offer(null);
    if (accepted && workers.controller === accepted) {
      accepted = null;
      reload();
    }
  }

  workers.addEventListener("controllerchange", controllerChanged);
  registration.addEventListener("updatefound", trackInstallation);
  trackInstallation();
  return () => {
    installing?.removeEventListener("statechange", checkWaiting);
    registration.removeEventListener("updatefound", trackInstallation);
    workers.removeEventListener("controllerchange", controllerChanged);
  };
}

export function ServiceWorkerRegistration() {
  const [update, setUpdate] = useState<{ activate: () => void } | null>(null);

  useEffect(() => {
    if (
      !("serviceWorker" in navigator) ||
      navigator.webdriver ||
      navigator.userAgent.includes("Playwright") ||
      process.env.NODE_ENV === "test"
    )
      return;

    const workers = navigator.serviceWorker;
    let disposed = false;
    let stop: (() => void) | undefined;
    workers
      .register("/sw.js")
      .then((registration) => {
        if (!disposed) {
          stop = watchUpdates(workers, registration, setUpdate, () => window.location.reload());
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  return update ? (
    <div className="fixed bottom-20 right-4 z-50 rounded-xl bg-slate-900 p-4 text-white shadow-lg">
      <span role="status">An update is available. </span>
      <button type="button" className="underline" onClick={update.activate}>
        Update and reload
      </button>
    </div>
  ) : null;
}
