(function (global) {
  'use strict';

  const DB_NAME = 'BalanceTheGymDB';
  const DB_VERSION = 1;
  const STORE_CLIENTS = 'clients';
  const STORE_APPOINTMENTS = 'appointments';

  let dbPromise = null;

  function generateId(prefix) {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return `${prefix}_${global.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function roundHours(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 100) / 100;
  }

  function normalizeLanguage(lang) {
    if (!lang) return 'pt';
    const key = String(lang).trim().toLowerCase();
    if (key === 'de' || key.startsWith('alem')) return 'de';
    if (key === 'en' || key.startsWith('ingl') || key.startsWith('engl')) return 'en';
    if (key === 'es' || key.startsWith('esp') || key.startsWith('cast')) return 'es';
    if (key === 'pt' || key.startsWith('port')) return 'pt';
    return 'pt';
  }

  function openDB() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains(STORE_CLIENTS)) {
          const clientStore = db.createObjectStore(STORE_CLIENTS, { keyPath: 'id' });
          clientStore.createIndex('by_name', 'name', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_APPOINTMENTS)) {
          const apptStore = db.createObjectStore(STORE_APPOINTMENTS, { keyPath: 'id' });
          apptStore.createIndex('by_date', 'date', { unique: false });
          apptStore.createIndex('by_clientId', 'clientId', { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error || new Error('Erro ao abrir o banco de dados local.'));
      };
    });

    return dbPromise;
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Erro na transação do IndexedDB.'));
      tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
    });
  }

  async function getAllClients() {
    const db = await openDB();
    const tx = db.transaction(STORE_CLIENTS, 'readonly');
    const store = tx.objectStore(STORE_CLIENTS);
    const list = await reqToPromise(store.getAll());
    return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
  }

  async function getClient(id) {
    const db = await openDB();
    const tx = db.transaction(STORE_CLIENTS, 'readonly');
    return reqToPromise(tx.objectStore(STORE_CLIENTS).get(id));
  }

  function getSharedPartner(clients, client) {
    if (!client || !client.sharedPackId || !Array.isArray(clients)) return null;
    return clients.find((c) => c.id !== client.id && c.sharedPackId === client.sharedPackId) || null;
  }

  async function saveClient(data) {
    const db = await openDB();
    const tx = db.transaction(STORE_CLIENTS, 'readwrite');
    const store = tx.objectStore(STORE_CLIENTS);

    const now = new Date().toISOString();
    const allClients = await reqToPromise(store.getAll());
    const existing = data.id ? (allClients.find((c) => c.id === data.id) || null) : null;
    const recordId = existing ? existing.id : generateId('cli');
    const hoursValue = roundHours(data.hours);
    const requestedPartnerId = data.sharedWithClientId ? String(data.sharedWithClientId).trim() : '';

    const oldPackId = existing ? (existing.sharedPackId || null) : null;
    const targetPartner = requestedPartnerId && requestedPartnerId !== recordId
      ? (allClients.find((c) => c.id === requestedPartnerId) || null)
      : null;

    // 1. If client previously belonged to a shared pack and is unlinking or switching partners,
    //    cleanly detach former partner(s) so they keep their balance as an individual pack.
    if (oldPackId && (!targetPartner || targetPartner.sharedPackId !== oldPackId)) {
      const formerPartners = allClients.filter((c) => c.id !== recordId && c.sharedPackId === oldPackId);
      if (formerPartners.length === 1) {
        formerPartners[0].sharedPackId = null;
        formerPartners[0].updatedAt = now;
        store.put(formerPartners[0]);
      }
    }

    let finalPackId = null;
    if (targetPartner) {
      // If targetPartner was previously linked to a different 3rd client, detach that 3rd client cleanly
      if (targetPartner.sharedPackId && targetPartner.sharedPackId !== oldPackId) {
        const thirdClients = allClients.filter(
          (c) => c.id !== targetPartner.id && c.id !== recordId && c.sharedPackId === targetPartner.sharedPackId
        );
        if (thirdClients.length === 1) {
          thirdClients[0].sharedPackId = null;
          thirdClients[0].updatedAt = now;
          store.put(thirdClients[0]);
        }
      }

      finalPackId = (oldPackId && targetPartner.sharedPackId === oldPackId)
        ? oldPackId
        : generateId('pack');

      targetPartner.sharedPackId = finalPackId;
      targetPartner.hours = hoursValue;
      targetPartner.updatedAt = now;
      store.put(targetPartner);
    }

    const record = {
      id: recordId,
      name: String(data.name || '').trim(),
      phone: String(data.phone || '').trim(),
      hours: hoursValue,
      language: normalizeLanguage(data.language),
      sharedPackId: finalPackId,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now
    };

    store.put(record);
    await txDone(tx);
    return record;
  }

  async function adjustClientHours(clientId, delta) {
    const db = await openDB();
    const tx = db.transaction(STORE_CLIENTS, 'readwrite');
    const store = tx.objectStore(STORE_CLIENTS);

    const allClients = await reqToPromise(store.getAll());
    const client = allClients.find((c) => c.id === clientId);
    if (!client) {
      throw new Error('Cliente não encontrado.');
    }

    const now = new Date().toISOString();
    const updatedHours = roundHours(Number(client.hours || 0) + Number(delta || 0));
    client.hours = updatedHours;
    client.updatedAt = now;
    store.put(client);

    if (client.sharedPackId) {
      for (const other of allClients) {
        if (other.id !== client.id && other.sharedPackId === client.sharedPackId) {
          other.hours = updatedHours;
          other.updatedAt = now;
          store.put(other);
        }
      }
    }

    await txDone(tx);
    return client;
  }

  async function setClientHours(clientId, newHours) {
    const db = await openDB();
    const tx = db.transaction(STORE_CLIENTS, 'readwrite');
    const store = tx.objectStore(STORE_CLIENTS);

    const allClients = await reqToPromise(store.getAll());
    const client = allClients.find((c) => c.id === clientId);
    if (!client) {
      throw new Error('Cliente não encontrado.');
    }

    const now = new Date().toISOString();
    const updatedHours = roundHours(newHours);
    client.hours = updatedHours;
    client.updatedAt = now;
    store.put(client);

    if (client.sharedPackId) {
      for (const other of allClients) {
        if (other.id !== client.id && other.sharedPackId === client.sharedPackId) {
          other.hours = updatedHours;
          other.updatedAt = now;
          store.put(other);
        }
      }
    }

    await txDone(tx);
    return client;
  }

  async function deleteClient(clientId) {
    const db = await openDB();
    const tx = db.transaction(STORE_CLIENTS, 'readwrite');
    const store = tx.objectStore(STORE_CLIENTS);

    const allClients = await reqToPromise(store.getAll());
    const target = allClients.find((c) => c.id === clientId);

    if (target && target.sharedPackId) {
      const remainingPartners = allClients.filter(
        (c) => c.id !== clientId && c.sharedPackId === target.sharedPackId
      );
      if (remainingPartners.length === 1) {
        remainingPartners[0].sharedPackId = null;
        remainingPartners[0].updatedAt = new Date().toISOString();
        store.put(remainingPartners[0]);
      }
    }

    store.delete(clientId);
    await txDone(tx);
  }

  async function getAllAppointments() {
    const db = await openDB();
    const tx = db.transaction(STORE_APPOINTMENTS, 'readonly');
    const list = await reqToPromise(tx.objectStore(STORE_APPOINTMENTS).getAll());
    return list.sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      return dateCmp !== 0 ? dateCmp : a.time.localeCompare(b.time);
    });
  }

  async function getAppointmentsByDate(dateISO) {
    const db = await openDB();
    const tx = db.transaction(STORE_APPOINTMENTS, 'readonly');
    const index = tx.objectStore(STORE_APPOINTMENTS).index('by_date');
    const list = await reqToPromise(index.getAll(dateISO));
    return list.sort((a, b) => a.time.localeCompare(b.time));
  }

  function addDaysISO(dateISO, daysToAdd) {
    const [y, m, d] = String(dateISO).split('-').map(Number);
    const dt = new Date(y, m - 1, d + daysToAdd);
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  function getAppointmentTimestamp(dateISO, timeHHMM) {
    const dParts = String(dateISO || '').split('-').map(Number);
    const tParts = String(timeHHMM || '00:00').split(':').map(Number);
    if (dParts.length !== 3) return Number.POSITIVE_INFINITY;
    return new Date(
      dParts[0],
      dParts[1] - 1,
      dParts[2],
      tParts[0] || 0,
      tParts[1] || 0,
      0,
      0
    ).getTime();
  }

  async function createAppointment({ clientId, date, time, notes }) {
    const res = await createRecurringAppointments({
      clientId,
      startDate: date,
      time,
      notes,
      count: 1
    });
    return { appointment: res.appointments[0], client: res.client };
  }

  async function createRecurringAppointments({ clientId, startDate, time, notes, count }) {
    const totalSessions = Math.max(1, Math.floor(Number(count) || 1));
    const db = await openDB();
    const tx = db.transaction([STORE_CLIENTS, STORE_APPOINTMENTS], 'readwrite');
    const clientStore = tx.objectStore(STORE_CLIENTS);
    const apptStore = tx.objectStore(STORE_APPOINTMENTS);

    const client = await reqToPromise(clientStore.get(clientId));
    if (!client) {
      throw new Error('Cliente selecionado não encontrado.');
    }

    const now = new Date().toISOString();
    const seriesId = totalSessions > 1 ? generateId('ser') : null;
    const cleanNotes = String(notes || '').trim();
    const appointments = [];

    for (let i = 0; i < totalSessions; i++) {
      const dateStr = i === 0 ? String(startDate) : addDaysISO(startDate, i * 7);
      const appointment = {
        id: generateId('apt'),
        clientId: client.id,
        clientName: client.name,
        date: dateStr,
        time: String(time),
        duration: 1,
        notes: cleanNotes,
        seriesId,
        deducted: false,
        deductedAt: null,
        createdAt: now
      };
      appointments.push(appointment);
      apptStore.put(appointment);
    }

    await txDone(tx);
    return { appointments, client };
  }

  /**
   * Automatically deducts 1 hour for every appointment whose scheduled date & time
   * has arrived (<= now) and that has not been deducted yet (deducted === false).
   * Runs inside a single atomic IndexedDB transaction for strict idempotency.
   */
  async function processDueAppointments(referenceTimeMs) {
    const nowMs = typeof referenceTimeMs === 'number' ? referenceTimeMs : Date.now();
    const db = await openDB();
    const tx = db.transaction([STORE_CLIENTS, STORE_APPOINTMENTS], 'readwrite');
    const clientStore = tx.objectStore(STORE_CLIENTS);
    const apptStore = tx.objectStore(STORE_APPOINTMENTS);

    const allAppts = await reqToPromise(apptStore.getAll());
    const dueAppts = allAppts.filter(
      (a) => a.deducted === false && getAppointmentTimestamp(a.date, a.time) <= nowMs
    );

    if (dueAppts.length === 0) {
      await txDone(tx);
      return { processedCount: 0 };
    }

    const nowISO = new Date(nowMs).toISOString();
    const allClients = await reqToPromise(clientStore.getAll());
    const clientById = new Map(allClients.map((c) => [c.id, c]));
    const packMembers = new Map();
    for (const c of allClients) {
      if (c.sharedPackId) {
        if (!packMembers.has(c.sharedPackId)) packMembers.set(c.sharedPackId, []);
        packMembers.get(c.sharedPackId).push(c);
      }
    }

    const modifiedClients = new Set();

    for (const appt of dueAppts) {
      appt.deducted = true;
      appt.deductedAt = nowISO;
      apptStore.put(appt);

      if (appt.clientId) {
        const client = clientById.get(appt.clientId);
        if (client) {
          const deduct = Number(appt.duration || 1);
          const targets = (client.sharedPackId && packMembers.get(client.sharedPackId))
            ? packMembers.get(client.sharedPackId)
            : [client];

          for (const member of targets) {
            member.hours = roundHours(Number(member.hours || 0) - deduct);
            member.updatedAt = nowISO;
            modifiedClients.add(member);
          }
        }
      }
    }

    for (const client of modifiedClients) {
      clientStore.put(client);
    }

    await txDone(tx);
    return { processedCount: dueAppts.length };
  }

  async function deleteAppointment(appointmentId, refundHour) {
    const db = await openDB();
    const tx = db.transaction([STORE_CLIENTS, STORE_APPOINTMENTS], 'readwrite');
    const clientStore = tx.objectStore(STORE_CLIENTS);
    const apptStore = tx.objectStore(STORE_APPOINTMENTS);

    const appt = await reqToPromise(apptStore.get(appointmentId));
    if (!appt) {
      return { deleted: false, refunded: false, client: null };
    }

    apptStore.delete(appointmentId);

    let refunded = false;
    let updatedClient = null;

    if (refundHour && appt.deducted !== false && appt.clientId) {
      const allClients = await reqToPromise(clientStore.getAll());
      const client = allClients.find((c) => c.id === appt.clientId);
      if (client) {
        const now = new Date().toISOString();
        const newHours = roundHours(Number(client.hours || 0) + 1);
        client.hours = newHours;
        client.updatedAt = now;
        clientStore.put(client);

        if (client.sharedPackId) {
          for (const other of allClients) {
            if (other.id !== client.id && other.sharedPackId === client.sharedPackId) {
              other.hours = newHours;
              other.updatedAt = now;
              clientStore.put(other);
            }
          }
        }

        refunded = true;
        updatedClient = client;
      }
    }

    await txDone(tx);
    return { deleted: true, refunded, client: updatedClient };
  }

  async function deleteAppointmentSeriesFromDate(appointmentId, refundHours) {
    const db = await openDB();
    const tx = db.transaction([STORE_CLIENTS, STORE_APPOINTMENTS], 'readwrite');
    const clientStore = tx.objectStore(STORE_CLIENTS);
    const apptStore = tx.objectStore(STORE_APPOINTMENTS);

    const target = await reqToPromise(apptStore.get(appointmentId));
    if (!target) {
      return { deletedCount: 0, refundedCount: 0, client: null };
    }

    const allAppts = await reqToPromise(apptStore.getAll());
    const toDelete = target.seriesId
      ? allAppts.filter((a) => a.seriesId === target.seriesId && a.date >= target.date)
      : [target];

    for (const item of toDelete) {
      apptStore.delete(item.id);
    }

    const alreadyDeductedCount = toDelete.filter((item) => item.deducted !== false).length;
    let refundedCount = 0;
    let updatedClient = null;
    if (refundHours && target.clientId && alreadyDeductedCount > 0) {
      const allClients = await reqToPromise(clientStore.getAll());
      const client = allClients.find((c) => c.id === target.clientId);
      if (client) {
        const now = new Date().toISOString();
        const newHours = roundHours(Number(client.hours || 0) + alreadyDeductedCount);
        client.hours = newHours;
        client.updatedAt = now;
        clientStore.put(client);

        if (client.sharedPackId) {
          for (const other of allClients) {
            if (other.id !== client.id && other.sharedPackId === client.sharedPackId) {
              other.hours = newHours;
              other.updatedAt = now;
              clientStore.put(other);
            }
          }
        }

        refundedCount = alreadyDeductedCount;
        updatedClient = client;
      }
    }

    await txDone(tx);
    return { deletedCount: toDelete.length, refundedCount, client: updatedClient };
  }

  async function exportAll() {
    const [clients, appointments] = await Promise.all([
      getAllClients(),
      getAllAppointments()
    ]);

    return {
      app: 'BalanceTheGym',
      version: 1,
      exportedAt: new Date().toISOString(),
      clients,
      appointments
    };
  }

  function validateBackup(input) {
    let parsed;
    if (typeof input === 'string') {
      try {
        parsed = JSON.parse(input);
      } catch (_err) {
        return { valid: false, error: 'O arquivo não contém um JSON válido.' };
      }
    } else if (input && typeof input === 'object') {
      parsed = input;
    } else {
      return { valid: false, error: 'Formato de backup inválido.' };
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.clients)) {
      return { valid: false, error: 'O JSON precisa conter uma lista válida de clientes ("clients").' };
    }

    const now = new Date().toISOString();
    const clients = parsed.clients
      .filter((c) => c && typeof c === 'object' && String(c.name || c.nombre || '').trim())
      .map((c) => ({
        id: String(c.id || generateId('cli')),
        name: String(c.name || c.nombre).trim(),
        phone: String(c.phone || c.telefono || '').trim(),
        hours: roundHours(c.hours !== undefined ? c.hours : c.horas),
        language: normalizeLanguage(c.language || c.idioma),
        sharedPackId: c.sharedPackId ? String(c.sharedPackId) : null,
        createdAt: c.createdAt || now,
        updatedAt: c.updatedAt || now
      }));

    const rawAppointments = Array.isArray(parsed.appointments) ? parsed.appointments : [];
    const appointments = rawAppointments
      .filter((a) => a && typeof a === 'object' && a.date && a.time)
      .map((a) => ({
        id: String(a.id || generateId('apt')),
        clientId: String(a.clientId || ''),
        clientName: String(a.clientName || 'Cliente').trim(),
        date: String(a.date),
        time: String(a.time),
        duration: 1,
        notes: String(a.notes || '').trim(),
        seriesId: a.seriesId ? String(a.seriesId) : null,
        // Preserve explicit boolean; legacy backups created before deferred deduction are treated as already deducted
        deducted: typeof a.deducted === 'boolean' ? a.deducted : true,
        deductedAt: a.deductedAt || null,
        createdAt: a.createdAt || now
      }));

    return { valid: true, clients, appointments };
  }

  async function importAll(clients, appointments) {
    const db = await openDB();
    const tx = db.transaction([STORE_CLIENTS, STORE_APPOINTMENTS], 'readwrite');
    const clientStore = tx.objectStore(STORE_CLIENTS);
    const apptStore = tx.objectStore(STORE_APPOINTMENTS);

    clientStore.clear();
    apptStore.clear();

    for (const client of clients) {
      clientStore.put(client);
    }

    for (const appt of appointments) {
      apptStore.put(appt);
    }

    await txDone(tx);
    return { clientsCount: clients.length, appointmentsCount: appointments.length };
  }

  global.BTG = global.BTG || {};
  global.BTG.db = {
    openDB,
    roundHours,
    normalizeLanguage,
    getAllClients,
    getClient,
    getSharedPartner,
    saveClient,
    adjustClientHours,
    setClientHours,
    deleteClient,
    getAllAppointments,
    getAppointmentsByDate,
    addDaysISO,
    getAppointmentTimestamp,
    createAppointment,
    createRecurringAppointments,
    processDueAppointments,
    deleteAppointment,
    deleteAppointmentSeriesFromDate,
    exportAll,
    validateBackup,
    importAll
  };
})(window);
