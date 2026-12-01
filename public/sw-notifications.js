/* SITEBU Service Worker Local Notification Handler (> 36 Jam) */
(function () {
  var DB_NAME = 'sitebu-sw-db';
  var DB_VERSION = 1;
  var STORE_STATE = 'state';
  var STORE_NOTIFIED = 'notified';
  var THRESHOLD_36H_MS = 36 * 60 * 60 * 1000;
  var RENOTIFY_COOLDOWN_MS = 12 * 60 * 60 * 1000;

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE_STATE)) {
          db.createObjectStore(STORE_STATE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_NOTIFIED)) {
          db.createObjectStore(STORE_NOTIFIED, { keyPath: 'nomorPetak' });
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error);
      };
    });
  }

  function idbGet(storeName, key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readonly');
        var store = tx.objectStore(storeName);
        var req = store.get(key);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbPut(storeName, value) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readwrite');
        var store = tx.objectStore(storeName);
        var req = store.put(value);
        req.onsuccess = function () {
          resolve();
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbGetAll(storeName) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readonly');
        var store = tx.objectStore(storeName);
        var req = store.getAll();
        req.onsuccess = function () {
          resolve(req.result || []);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbDelete(storeName, key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readwrite');
        var store = tx.objectStore(storeName);
        var req = store.delete(key);
        req.onsuccess = function () {
          resolve();
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function groupProgramsByPetak(programs, nowMs) {
    var map = new Map();
    for (var i = 0; i < programs.length; i++) {
      var p = programs[i];
      if (!p || !p.nomorPetak) continue;
      var petakKey = String(p.nomorPetak).trim().toUpperCase();
      if (!petakKey) continue;
      if (!map.has(petakKey)) {
        map.set(petakKey, []);
      }
      map.get(petakKey).push(p);
    }

    var activePetaks = [];
    map.forEach(function (list, nomorPetak) {
      var hasActive = false;
      var earliestMs = Infinity;
      var earliestIso = '';
      var rombonganSet = new Set();
      var vendorSet = new Set();

      for (var j = 0; j < list.length; j++) {
        var item = list[j];
        if (item.status === 'berjalan') hasActive = true;
        var startMs = new Date(item.tanggalMulai).getTime();
        if (!Number.isNaN(startMs) && startMs < earliestMs) {
          earliestMs = startMs;
          earliestIso = item.tanggalMulai;
        }
        if (item.namaRombongan) rombonganSet.add(String(item.namaRombongan).trim());
        if (item.vendor) vendorSet.add(String(item.vendor).trim());
      }

      if (!hasActive || !Number.isFinite(earliestMs)) return;

      var elapsedMs = Math.max(0, nowMs - earliestMs);
      var elapsedHours = Math.floor(elapsedMs / (60 * 60 * 1000));
      activePetaks.push({
        nomorPetak: nomorPetak,
        earliestStartMs: earliestMs,
        earliestStartIso: earliestIso,
        elapsedMs: elapsedMs,
        elapsedHours: elapsedHours,
        triggerAtMs: earliestMs + THRESHOLD_36H_MS,
        rombonganList: Array.from(rombonganSet),
        vendorList: Array.from(vendorSet),
      });
    });

    return activePetaks;
  }

  function buildNotificationPayload(petak) {
    var rombonganPreview = petak.rombonganList.slice(0, 2).join(', ');
    var extraRombongan =
      petak.rombonganList.length > 2 ? ' +' + (petak.rombonganList.length - 2) + ' lainnya' : '';
    var vendorPreview = petak.vendorList.slice(0, 2).join(', ');

    var title = 'Peringatan > 36 Jam · Petak ' + petak.nomorPetak;
    var bodyParts = [
      'Petak ' + petak.nomorPetak + ' sudah berjalan ' + petak.elapsedHours + ' jam (melebihi 36 jam).',
    ];
    if (rombonganPreview) {
      bodyParts.push('Rombongan: ' + rombonganPreview + extraRombongan + '.');
    }
    if (vendorPreview) {
      bodyParts.push('Vendor: ' + vendorPreview + '.');
    }
    bodyParts.push('Ketuk untuk membuka detail petak.');

    return {
      title: title,
      options: {
        body: bodyParts.join(' '),
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: 'sitebu-petak-36h-' + petak.nomorPetak,
        renotify: true,
        requireInteraction: true,
        vibrate: [200, 100, 200],
        data: {
          nomorPetak: petak.nomorPetak,
          url: '/?petak=' + encodeURIComponent(petak.nomorPetak),
        },
      },
    };
  }

  function canShowNotification() {
    return (
      typeof self !== 'undefined' &&
      self.registration &&
      typeof self.registration.showNotification === 'function' &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    );
  }

  function scheduleFutureTriggersIfSupported(activePetaks, nowMs) {
    if (
      !canShowNotification() ||
      typeof Notification === 'undefined' ||
      !('showTrigger' in Notification.prototype) ||
      typeof self.TimestampTrigger !== 'function'
    ) {
      return Promise.resolve();
    }

    var activeTags = new Set();
    var ops = [];

    for (var i = 0; i < activePetaks.length; i++) {
      var petak = activePetaks[i];
      var tag = 'sitebu-petak-36h-' + petak.nomorPetak;
      activeTags.add(tag);

      if (petak.triggerAtMs > nowMs) {
        var futurePetak = {
          nomorPetak: petak.nomorPetak,
          elapsedHours: 36,
          rombonganList: petak.rombonganList,
          vendorList: petak.vendorList,
        };
        var payload = buildNotificationPayload(futurePetak);
        payload.options.showTrigger = new self.TimestampTrigger(petak.triggerAtMs);
        ops.push(self.registration.showNotification(payload.title, payload.options));
      }
    }

    return self.registration
      .getNotifications({ includeTriggered: true })
      .then(function (existing) {
        for (var k = 0; k < existing.length; k++) {
          var notif = existing[k];
          if (
            notif.tag &&
            notif.tag.indexOf('sitebu-petak-36h-') === 0 &&
            !activeTags.has(notif.tag)
          ) {
            notif.close();
          }
        }
        return Promise.all(ops);
      })
      .catch(function () {
        return Promise.resolve();
      });
  }

  function runOverdue36hCheck(forceCheck) {
    if (!canShowNotification()) {
      return Promise.resolve();
    }

    var nowMs = Date.now();
    return Promise.all([idbGet(STORE_STATE, 'active_programs'), idbGetAll(STORE_NOTIFIED)])
      .then(function (results) {
        var stateRecord = results[0];
        var notifiedList = results[1] || [];
        var programs = (stateRecord && stateRecord.programs) || [];
        var activePetaks = groupProgramsByPetak(programs, nowMs);

        var activeMap = new Map();
        for (var i = 0; i < activePetaks.length; i++) {
          activeMap.set(activePetaks[i].nomorPetak, activePetaks[i]);
        }

        // Bersihkan catatan notifikasi untuk petak yang sudah selesai
        var cleanupPromises = [];
        var notifiedMap = new Map();
        for (var j = 0; j < notifiedList.length; j++) {
          var rec = notifiedList[j];
          if (!activeMap.has(rec.nomorPetak)) {
            cleanupPromises.push(idbDelete(STORE_NOTIFIED, rec.nomorPetak));
          } else {
            notifiedMap.set(rec.nomorPetak, rec);
          }
        }

        var notifyPromises = [];
        for (var k = 0; k < activePetaks.length; k++) {
          var petak = activePetaks[k];
          if (petak.elapsedMs < THRESHOLD_36H_MS) continue;

          var prev = notifiedMap.get(petak.nomorPetak);
          var alreadyNotifiedSameCycle =
            prev &&
            prev.earliestStartIso === petak.earliestStartIso &&
            nowMs - (prev.notifiedAt || 0) < RENOTIFY_COOLDOWN_MS;

          if (!alreadyNotifiedSameCycle || forceCheck) {
            // Hindari spam saat forceCheck jika baru saja dikirim < 2 menit
            if (prev && nowMs - (prev.notifiedAt || 0) < 2 * 60 * 1000) {
              continue;
            }
            var payload = buildNotificationPayload(petak);
            notifyPromises.push(
              self.registration
                .showNotification(payload.title, payload.options)
                .then(
                  (function (p) {
                    return function () {
                      return idbPut(STORE_NOTIFIED, {
                        nomorPetak: p.nomorPetak,
                        earliestStartIso: p.earliestStartIso,
                        notifiedAt: nowMs,
                      });
                    };
                  })(petak)
                )
            );
          }
        }

        return Promise.all(cleanupPromises)
          .then(function () {
            return Promise.all(notifyPromises);
          })
          .then(function () {
            return scheduleFutureTriggersIfSupported(activePetaks, nowMs);
          });
      })
      .catch(function () {
        return Promise.resolve();
      });
  }

  self.addEventListener('activate', function (event) {
    event.waitUntil(runOverdue36hCheck(false));
  });

  self.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'SYNC_ACTIVE_PROGRAMS') {
      var programs = Array.isArray(data.programs) ? data.programs : [];
      event.waitUntil(
        idbPut(STORE_STATE, {
          key: 'active_programs',
          programs: programs,
          updatedAt: Date.now(),
        }).then(function () {
          return runOverdue36hCheck(Boolean(data.forceCheck));
        })
      );
    } else if (data.type === 'CHECK_OVERDUE_36H') {
      event.waitUntil(runOverdue36hCheck(Boolean(data.forceCheck)));
    }
  });

  self.addEventListener('periodicsync', function (event) {
    if (event.tag === 'sitebu-check-36h') {
      event.waitUntil(runOverdue36hCheck(false));
    }
  });

  self.addEventListener('sync', function (event) {
    if (event.tag === 'sitebu-check-36h') {
      event.waitUntil(runOverdue36hCheck(false));
    }
  });

  self.addEventListener('notificationclick', function (event) {
    event.notification.close();
    var data = (event.notification && event.notification.data) || {};
    var nomorPetak = data.nomorPetak ? String(data.nomorPetak).trim().toUpperCase() : '';
    var targetUrl = data.url || (nomorPetak ? '/?petak=' + encodeURIComponent(nomorPetak) : '/');

    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(function (clientList) {
          for (var i = 0; i < clientList.length; i++) {
            var client = clientList[i];
            if ('focus' in client) {
              return client.focus().then(function (focusedClient) {
                if (focusedClient && typeof focusedClient.postMessage === 'function') {
                  focusedClient.postMessage({
                    type: 'OPEN_PETAK',
                    nomorPetak: nomorPetak,
                  });
                }
                return focusedClient;
              });
            }
          }
          if (self.clients.openWindow) {
            return self.clients.openWindow(targetUrl);
          }
          return null;
        })
    );
  });
})();
