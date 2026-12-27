import { watchUpdates } from "../ServiceWorkerRegistration";

it.each([false, true])(
  "only reloads for the accepted controller (already waiting: %s)",
  (waiting) => {
    const first = Object.assign(new EventTarget(), { postMessage: jest.fn() });
    const next = Object.assign(new EventTarget(), { postMessage: jest.fn() });
    const workers = Object.assign(new EventTarget(), { controller: null as EventTarget | null });
    const registration = Object.assign(new EventTarget(), {
      installing: first,
      waiting: null as EventTarget | null,
    });
    const offer = jest.fn();
    const reload = jest.fn();
    const observe = () =>
      watchUpdates(
        workers as unknown as ServiceWorkerContainer,
        registration as unknown as ServiceWorkerRegistration,
        offer,
        reload
      );
    const stop = observe();
    registration.waiting = first;
    first.dispatchEvent(new Event("statechange"));
    expect(offer).not.toHaveBeenCalled();
    workers.controller = first;
    registration.waiting = null;
    workers.dispatchEvent(new Event("controllerchange"));
    expect(reload).not.toHaveBeenCalled();
    offer.mockClear();

    registration.installing = next;
    if (waiting) {
      stop();
      registration.waiting = next;
      observe();
    } else {
      registration.dispatchEvent(new Event("updatefound"));
      registration.waiting = next;
      next.dispatchEvent(new Event("statechange"));
    }
    expect(next.postMessage).not.toHaveBeenCalled();
    const update = offer.mock.calls[0][0];
    update.activate();
    update.activate();
    expect(next.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(next.postMessage).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    workers.controller = next;
    workers.dispatchEvent(new Event("controllerchange"));
    workers.dispatchEvent(new Event("controllerchange"));
    expect(reload).toHaveBeenCalledTimes(1);
  }
);
