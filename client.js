function service(file) {
  let worker,
    serial = 0;
  const queue = new Map();
  return (op, ...args) =>
    new Promise((resolve, reject) => {
      if (!worker) {
        worker = new Worker(file);
        worker.onmessage = ({ data: { id, value, error } }) => {
          const task = queue.get(id);
          queue.delete(id);
          if (error) task.reject(Error(error));
          else task.resolve(value);
        };
        worker.onerror = () => {
          for (const task of queue.values()) task.reject(Error("worker"));
          queue.clear();
          worker.terminate();
          worker = null;
        };
      }
      queue.set(++serial, { resolve, reject });
      worker.postMessage({ id: serial, op, args });
    });
}
const python = service("python-worker.js"),
  pgService = service("storage.js");
let owner;
function store(op, ...args) {
  if (!navigator.locks) return Promise.reject(Error("context"));
  if (!owner)
    owner = new Promise((yes, no) => {
      navigator.locks
        .request("batmon-sessions-v1", { ifAvailable: true }, (lock) => {
          if (!lock) {
            owner = null;
            no(Error("locked"));
            return;
          }
          yes();
          return new Promise(() => {});
        })
        .catch(no);
    });
  return owner.then(() => pgService(op, ...args));
}

// Only the desktop launcher serves this endpoint. No polling on Pages.
if (location.origin === "http://127.0.0.1:8752") {
  const banner = document.getElementById("localWarning");
  let down = false, inFlight = false;
  async function checkServer() {
    if (inFlight || document.hidden) return;
    inFlight = true;
    try {
      const r = await fetch("index.html", {method:"HEAD", cache:"no-store", signal:AbortSignal.timeout(4500)});
      if (!r.ok) throw Error("offline");
      if (down) {
        banner.textContent = "Сервер снова работает. Если раздел не загрузился, сохраните нужные данные и обновите страницу. Временная запись калькулятора при обновлении исчезнет.";
        banner.hidden = false;
        down = false;
      }
    } catch {
      down = true;
      banner.hidden = false;
      banner.textContent = "Локальный сервер недоступен. Запустите Start.cmd из папки BatMon и оставьте окно открытым. До запуска не обновляйте страницу.";
    } finally { inFlight = false; }
  }
  setInterval(checkServer, 6000);
  document.addEventListener("visibilitychange",checkServer);
  window.addEventListener("hashchange",checkServer);
  window.addEventListener("error", e => { if (e.target instanceof HTMLImageElement) checkServer(); },true);
}
