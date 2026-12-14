(function (global) {
  'use strict';

  const db = global.BTG.db;
  const sms = global.BTG.sms;
  const ui = global.BTG.ui;

  const state = {
    currentView: 'home',
    clients: [],
    appointments: [],
    searchQuery: '',
    selectedDateISO: ui.toISODate(new Date()),
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),

    // Pending modal contexts
    pendingBooking: null,
    pendingCancelApptId: null,
    pendingDeleteClientId: null,
    pendingBalanceClientId: null,
    pendingImportData: null
  };

  async function refreshAll() {
    const [clients, appointments] = await Promise.all([
      db.getAllClients(),
      db.getAllAppointments()
    ]);
    state.clients = clients;
    state.appointments = appointments;

    ui.renderHome(state.clients, state.appointments);
    ui.renderClients(state.clients, state.searchQuery);
    const editingId = document.getElementById('client-id') ? document.getElementById('client-id').value : '';
    ui.renderSharedPartnerSelect(state.clients, editingId || null);
    ui.renderCalendar(
      state.calYear,
      state.calMonth,
      state.selectedDateISO,
      state.appointments,
      state.clients
    );
    ui.renderBackupStats(state.clients, state.appointments);
  }

  function resetClientForm() {
    document.getElementById('client-form').reset();
    document.getElementById('client-id').value = '';
    document.getElementById('client-hours').value = '10';
    const ptRadio = document.querySelector('input[name="client-language"][value="pt"]');
    if (ptRadio) ptRadio.checked = true;
    ui.renderSharedPartnerSelect(state.clients, null);
    document.getElementById('client-form-title').textContent = 'Novo cliente';
    document.getElementById('btn-save-client').textContent = 'Salvar cliente';
    document.getElementById('btn-cancel-client-edit').classList.add('hidden');
  }

  function populateClientFormForEdit(clientId) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;

    document.getElementById('client-id').value = client.id;
    document.getElementById('client-name').value = client.name;
    document.getElementById('client-phone').value = client.phone;
    document.getElementById('client-hours').value = String(client.hours);
    const radio = document.querySelector(`input[name="client-language"][value="${client.language}"]`);
    if (radio) radio.checked = true;
    ui.renderSharedPartnerSelect(state.clients, client.id);

    document.getElementById('client-form-title').textContent = 'Editar cliente';
    document.getElementById('btn-save-client').textContent = 'Salvar alterações';
    document.getElementById('btn-cancel-client-edit').classList.remove('hidden');

    document.getElementById('client-form-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('client-name').focus();
  }

  function openSmsModalForAppointment(client, appointment) {
    const message = sms.buildMessage(client.language, appointment.date, appointment.time);
    const smsUrl = sms.buildIosSmsUrl(client.phone, message);

    document.getElementById('sms-modal-client-name').textContent = client.name;
    document.getElementById('sms-modal-lang').textContent = sms.getLanguageLabel(client.language);
    document.getElementById('sms-modal-phone').textContent = client.phone;
    document.getElementById('sms-modal-message').textContent = message;

    const link = document.getElementById('sms-modal-confirm-link');
    link.setAttribute('href', smsUrl);

    ui.openModal('modal-sms');
  }

  let isProcessingDue = false;

  async function syncDueDeductions(shouldRefreshIfChanged) {
    if (isProcessingDue) return 0;
    isProcessingDue = true;
    try {
      const result = await db.processDueAppointments();
      if (result.processedCount > 0 && shouldRefreshIfChanged) {
        await refreshAll();
      }
      return result.processedCount;
    } catch (_err) {
      return 0;
    } finally {
      isProcessingDue = false;
    }
  }

  async function executeBooking(bookingPayload) {
    try {
      const count = Math.max(1, Math.floor(Number(bookingPayload.count) || 1));
      const { appointments, client } = await db.createRecurringAppointments({
        clientId: bookingPayload.clientId,
        startDate: bookingPayload.date,
        time: bookingPayload.time,
        notes: bookingPayload.notes,
        count
      });

      // Immediately reconcile if any booked appointment is already at or past current time
      const processedNow = await syncDueDeductions(false);

      document.getElementById('appt-notes').value = '';
      const recurringToggle = document.getElementById('appt-recurring-toggle');
      if (recurringToggle) recurringToggle.checked = false;

      await refreshAll();

      const updatedClient = state.clients.find((c) => c.id === client.id) || client;
      const remaining = ui.formatHours(updatedClient.hours);

      if (processedNow > 0) {
        const msg = count > 1
          ? `${count} sessões agendadas (${processedNow} já descontada). Saldo: ${remaining}`
          : `Sessão registrada (-1 h descontada). Saldo: ${remaining}`;
        ui.showToast(msg, updatedClient.hours < 0 ? 'warning' : 'success');
      } else {
        const msg = count > 1
          ? `${count} sessões agendadas! Desconto automático no dia e horário de cada uma.`
          : 'Sessão agendada! 1 h será descontada automaticamente no dia e horário.';
        ui.showToast(msg, 'success');
      }

      // Only prompt to send SMS for single-session bookings (no SMS when recurring option is checked)
      if (count === 1) {
        openSmsModalForAppointment(updatedClient, appointments[0]);
      }
    } catch (err) {
      ui.showToast(err.message || 'Erro ao salvar agendamento.', 'error');
    }
  }

  function bindNavigation() {
    document.addEventListener('click', (event) => {
      const navTrigger = event.target.closest('[data-nav]');
      if (navTrigger) {
        const targetView = navTrigger.getAttribute('data-nav');
        state.currentView = targetView;
        ui.switchView(targetView);
        syncDueDeductions(true);
        return;
      }

      const jumpDateBtn = event.target.closest('[data-jump-date]');
      if (jumpDateBtn) {
        const iso = jumpDateBtn.getAttribute('data-jump-date');
        const parsed = ui.parseISODate(iso);
        state.selectedDateISO = iso;
        state.calYear = parsed.getFullYear();
        state.calMonth = parsed.getMonth();
        state.currentView = 'calendar';
        ui.switchView('calendar');
        ui.renderCalendar(
          state.calYear,
          state.calMonth,
          state.selectedDateISO,
          state.appointments,
          state.clients
        );
        return;
      }

      const closeModalBtn = event.target.closest('[data-close-modal]');
      if (closeModalBtn) {
        ui.closeModal(closeModalBtn.getAttribute('data-close-modal'));
        return;
      }

      // Close modal when tapping backdrop outside sheet
      if (event.target.classList.contains('modal-backdrop')) {
        ui.closeModal(event.target.id);
      }
    });

    // Close SMS modal after clicking the native sms: link
    document.getElementById('sms-modal-confirm-link').addEventListener('click', () => {
      setTimeout(() => ui.closeModal('modal-sms'), 150);
    });
  }

  function bindClientEvents() {
    document.getElementById('btn-new-client').addEventListener('click', () => {
      resetClientForm();
      document.getElementById('client-form-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
      document.getElementById('client-name').focus();
    });

    document.getElementById('btn-cancel-client-edit').addEventListener('click', () => {
      resetClientForm();
    });

    const sharedWithSelect = document.getElementById('client-shared-with');
    if (sharedWithSelect) {
      sharedWithSelect.addEventListener('change', () => {
        const partnerId = sharedWithSelect.value;
        const hintEl = document.getElementById('client-shared-hint');
        if (hintEl) hintEl.classList.toggle('hidden', !partnerId);

        if (partnerId) {
          const partner = state.clients.find((c) => c.id === partnerId);
          const editingId = document.getElementById('client-id').value;
          const editingClient = editingId ? state.clients.find((c) => c.id === editingId) : null;
          const alreadyLinked = Boolean(editingClient && partner && editingClient.sharedPackId && editingClient.sharedPackId === partner.sharedPackId);
          // When linking to a partner with an existing pack, pre-fill their balance so it isn't accidentally overwritten
          if (partner && !alreadyLinked) {
            document.getElementById('client-hours').value = String(partner.hours);
          }
        }
      });
    }

    document.getElementById('client-form').addEventListener('submit', async (event) => {
      event.preventDefault();

      const id = document.getElementById('client-id').value;
      const name = document.getElementById('client-name').value.trim();
      const phone = document.getElementById('client-phone').value.trim();
      const rawHours = document.getElementById('client-hours').value.trim().replace(',', '.');
      const hours = Number(rawHours);
      const checkedLang = document.querySelector('input[name="client-language"]:checked');
      const language = checkedLang ? checkedLang.value : 'pt';
      const sharedWithClientId = sharedWithSelect ? sharedWithSelect.value : '';

      if (!name) {
        ui.showToast('Informe o nome completo do cliente.', 'error');
        document.getElementById('client-name').focus();
        return;
      }

      if (!phone || phone.replace(/\D/g, '').length < 6) {
        ui.showToast('Informe um telefone válido com DDI (ex.: +41, +34, +55).', 'error');
        document.getElementById('client-phone').focus();
        return;
      }

      if (rawHours === '' || !Number.isFinite(hours)) {
        ui.showToast('Informe um saldo de horas válido.', 'error');
        document.getElementById('client-hours').focus();
        return;
      }

      try {
        await db.saveClient({ id: id || null, name, phone, hours, language, sharedWithClientId: sharedWithClientId || null });
        resetClientForm();
        await refreshAll();
        ui.showToast(id ? 'Cliente atualizado com sucesso!' : 'Cliente cadastrado com sucesso!', 'success');
      } catch (err) {
        ui.showToast(err.message || 'Erro ao salvar cliente.', 'error');
      }
    });

    document.getElementById('client-search').addEventListener('input', (event) => {
      state.searchQuery = event.target.value;
      ui.renderClients(state.clients, state.searchQuery);
    });

    document.getElementById('clients-list').addEventListener('click', async (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn) return;

      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');

      if (action === 'add-hours') {
        const delta = Number(btn.getAttribute('data-delta'));
        try {
          const updated = await db.adjustClientHours(id, delta);
          await refreshAll();
          const partner = db.getSharedPartner(state.clients, updated);
          const targetLabel = partner ? `${updated.name} e ${partner.name}` : updated.name;
          ui.showToast(`+${delta} h adicionadas a ${targetLabel} (saldo: ${ui.formatHours(updated.hours)})`, 'success');
        } catch (err) {
          ui.showToast(err.message || 'Erro ao somar horas.', 'error');
        }
        return;
      }

      if (action === 'edit-balance') {
        const client = state.clients.find((c) => c.id === id);
        if (!client) return;
        state.pendingBalanceClientId = id;
        const partner = db.getSharedPartner(state.clients, client);
        document.getElementById('modal-balance-client-name').textContent = partner
          ? `${client.name} · Pacote compartilhado com ${partner.name}`
          : client.name;
        document.getElementById('modal-balance-input').value = String(client.hours);
        ui.openModal('modal-balance');
        setTimeout(() => document.getElementById('modal-balance-input').focus(), 120);
        return;
      }

      if (action === 'edit-client') {
        populateClientFormForEdit(id);
        return;
      }

      if (action === 'delete-client') {
        const client = state.clients.find((c) => c.id === id);
        if (!client) return;
        state.pendingDeleteClientId = id;
        const partner = db.getSharedPartner(state.clients, client);
        document.getElementById('modal-del-client-body').textContent = partner
          ? `Tem certeza que deseja excluir "${client.name}"? ${partner.name} manterá o saldo restante (${ui.formatHours(client.hours)}) como pacote individual.`
          : `Tem certeza que deseja excluir "${client.name}"? Esta ação não pode ser desfeita.`;
        ui.openModal('modal-delete-client');
      }
    });

    // Quick Balance Modal handlers
    document.getElementById('modal-balance-add-10').addEventListener('click', () => {
      const input = document.getElementById('modal-balance-input');
      const current = Number(String(input.value).replace(',', '.')) || 0;
      input.value = String(db.roundHours(current + 10));
    });

    document.getElementById('modal-balance-add-20').addEventListener('click', () => {
      const input = document.getElementById('modal-balance-input');
      const current = Number(String(input.value).replace(',', '.')) || 0;
      input.value = String(db.roundHours(current + 20));
    });

    document.getElementById('balance-modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!state.pendingBalanceClientId) return;

      const raw = document.getElementById('modal-balance-input').value.trim().replace(',', '.');
      const newHours = Number(raw);
      if (raw === '' || !Number.isFinite(newHours)) {
        ui.showToast('Informe um valor numérico válido.', 'error');
        return;
      }

      try {
        const updated = await db.setClientHours(state.pendingBalanceClientId, newHours);
        state.pendingBalanceClientId = null;
        ui.closeModal('modal-balance');
        await refreshAll();
        ui.showToast(`Saldo de ${updated.name} atualizado para ${ui.formatHours(updated.hours)}`, 'success');
      } catch (err) {
        ui.showToast(err.message || 'Erro ao atualizar saldo.', 'error');
      }
    });

    // Delete Client Confirmation
    document.getElementById('btn-confirm-delete-client').addEventListener('click', async () => {
      if (!state.pendingDeleteClientId) return;
      try {
        await db.deleteClient(state.pendingDeleteClientId);
        if (document.getElementById('client-id').value === state.pendingDeleteClientId) {
          resetClientForm();
        }
        state.pendingDeleteClientId = null;
        ui.closeModal('modal-delete-client');
        await refreshAll();
        ui.showToast('Cliente excluído.', 'success');
      } catch (err) {
        ui.showToast(err.message || 'Erro ao excluir cliente.', 'error');
      }
    });
  }

  function bindCalendarEvents() {
    document.getElementById('btn-cal-prev').addEventListener('click', () => {
      state.calMonth -= 1;
      if (state.calMonth < 0) {
        state.calMonth = 11;
        state.calYear -= 1;
      }
      ui.renderCalendar(
        state.calYear,
        state.calMonth,
        state.selectedDateISO,
        state.appointments,
        state.clients
      );
    });

    document.getElementById('btn-cal-next').addEventListener('click', () => {
      state.calMonth += 1;
      if (state.calMonth > 11) {
        state.calMonth = 0;
        state.calYear += 1;
      }
      ui.renderCalendar(
        state.calYear,
        state.calMonth,
        state.selectedDateISO,
        state.appointments,
        state.clients
      );
    });

    document.getElementById('btn-cal-today').addEventListener('click', () => {
      const now = new Date();
      state.calYear = now.getFullYear();
      state.calMonth = now.getMonth();
      state.selectedDateISO = ui.toISODate(now);
      ui.renderCalendar(
        state.calYear,
        state.calMonth,
        state.selectedDateISO,
        state.appointments,
        state.clients
      );
    });

    document.getElementById('calendar-grid').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-cal-date]');
      if (!btn) return;
      state.selectedDateISO = btn.getAttribute('data-cal-date');
      ui.renderCalendar(
        state.calYear,
        state.calMonth,
        state.selectedDateISO,
        state.appointments,
        state.clients
      );
    });

    const recurringToggle = document.getElementById('appt-recurring-toggle');
    const weeksInput = document.getElementById('appt-recurring-weeks');
    const allBalanceBtn = document.getElementById('btn-recurring-all-balance');

    function syncDefaultWeeksFromClient() {
      if (!weeksInput) return;
      const clientId = document.getElementById('appt-client').value;
      const client = state.clients.find((c) => c.id === clientId);
      const fullHours = client ? Math.floor(Number(client.hours || 0)) : 0;
      weeksInput.value = String(fullHours >= 2 ? Math.min(fullHours, 52) : 10);
    }

    document.getElementById('appt-client').addEventListener('change', () => {
      if (recurringToggle && recurringToggle.checked) {
        syncDefaultWeeksFromClient();
      }
      ui.updateBookingFormSummary(state.clients, state.selectedDateISO);
    });

    document.getElementById('appt-time').addEventListener('input', () => {
      ui.updateBookingFormSummary(state.clients, state.selectedDateISO);
    });

    if (recurringToggle) {
      recurringToggle.addEventListener('change', () => {
        if (recurringToggle.checked) {
          syncDefaultWeeksFromClient();
        }
        ui.updateBookingFormSummary(state.clients, state.selectedDateISO);
      });
    }

    if (weeksInput) {
      weeksInput.addEventListener('input', () => {
        ui.updateBookingFormSummary(state.clients, state.selectedDateISO);
      });
    }

    if (allBalanceBtn) {
      allBalanceBtn.addEventListener('click', () => {
        const val = allBalanceBtn.getAttribute('data-all-weeks');
        if (val && weeksInput) {
          weeksInput.value = val;
          ui.updateBookingFormSummary(state.clients, state.selectedDateISO);
        }
      });
    }

    document.querySelectorAll('[data-recurring-weeks]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (weeksInput) {
          weeksInput.value = btn.getAttribute('data-recurring-weeks');
          ui.updateBookingFormSummary(state.clients, state.selectedDateISO);
        }
      });
    });

    document.getElementById('appointment-form').addEventListener('submit', async (event) => {
      event.preventDefault();

      const clientId = document.getElementById('appt-client').value;
      const time = document.getElementById('appt-time').value;
      const notes = document.getElementById('appt-notes').value.trim();

      const client = state.clients.find((c) => c.id === clientId);
      if (!client) {
        ui.showToast('Selecione um cliente válido.', 'error');
        return;
      }

      if (!time) {
        ui.showToast('Selecione o horário do agendamento.', 'error');
        return;
      }

      const isRecurring = recurringToggle.checked;
      let count = 1;
      if (isRecurring) {
        const rawWeeks = Math.floor(Number(weeksInput.value));
        if (!Number.isFinite(rawWeeks) || rawWeeks < 2 || rawWeeks > 52) {
          ui.showToast('Informe entre 2 e 52 semanas para agendamento recorrente.', 'error');
          weeksInput.focus();
          return;
        }
        count = rawWeeks;
      }

      const payload = {
        clientId: client.id,
        date: state.selectedDateISO,
        time,
        notes,
        count
      };

      // Warn when client currently has 0 or negative hours, while still allowing booking
      const currentH = Number(client.hours || 0);
      if (currentH <= 0) {
        state.pendingBooking = payload;
        document.getElementById('modal-zero-title').textContent =
          currentH < 0 ? 'Cliente com saldo negativo' : 'Cliente sem saldo de horas';
        document.getElementById('modal-zero-body').textContent =
          `${client.name} possui atualmente ${ui.formatHours(currentH)} disponíveis. Deseja agendar mesmo assim? As horas serão descontadas automaticamente no dia e horário da sessão — lembre-se de avisar para renovar o pacote.`;
        ui.openModal('modal-zero-balance');
        return;
      }

      await executeBooking(payload);
    });

    document.getElementById('btn-confirm-zero-booking').addEventListener('click', async () => {
      if (!state.pendingBooking) return;
      const payload = state.pendingBooking;
      state.pendingBooking = null;
      ui.closeModal('modal-zero-balance');
      await executeBooking(payload);
    });

    // Session card actions (resend SMS or cancel appointment)
    document.getElementById('cal-sessions-list').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn) return;

      const action = btn.getAttribute('data-action');
      const apptId = btn.getAttribute('data-appt-id');
      const appt = state.appointments.find((a) => a.id === apptId);
      if (!appt) return;

      const client = state.clients.find((c) => c.id === appt.clientId);

      if (action === 'resend-sms') {
        if (!client) {
          ui.showToast('Cliente não encontrado no cadastro.', 'error');
          return;
        }
        openSmsModalForAppointment(client, appt);
        return;
      }

      if (action === 'cancel-appt') {
        state.pendingCancelApptId = appt.id;
        const ddmm = sms.formatDateDDMM(appt.date);
        const clientName = client ? client.name : appt.clientName;
        const refundBtn = document.getElementById('btn-cancel-appt-refund');
        const noRefundBtn = document.getElementById('btn-cancel-appt-no-refund');
        const seriesBtn = document.getElementById('btn-cancel-series-refund');
        const wasDeducted = appt.deducted !== false;

        const futureSeriesAppts = appt.seriesId
          ? state.appointments.filter((a) => a.seriesId === appt.seriesId && a.date >= appt.date)
          : [appt];
        const futureSeriesCount = futureSeriesAppts.length;
        const seriesDeductedCount = futureSeriesAppts.filter((a) => a.deducted !== false).length;

        if (wasDeducted && client) {
          document.getElementById('modal-cancel-appt-body').textContent =
            `Sessão com ${clientName} em ${ddmm} às ${appt.time} (1 h já descontada). Deseja devolver 1 hora ao saldo disponível do cliente?`;
          refundBtn.classList.remove('hidden');
          noRefundBtn.textContent = 'Cancelar sem devolver hora';
        } else if (!wasDeducted) {
          document.getElementById('modal-cancel-appt-body').textContent =
            `Sessão agendada com ${clientName} em ${ddmm} às ${appt.time}. Como ainda não chegou o horário, nenhuma hora foi descontada do saldo.`;
          refundBtn.classList.add('hidden');
          noRefundBtn.textContent = 'Cancelar agendamento';
        } else {
          document.getElementById('modal-cancel-appt-body').textContent =
            `Deseja remover a sessão de ${clientName} em ${ddmm} às ${appt.time}?`;
          refundBtn.classList.add('hidden');
          noRefundBtn.textContent = 'Remover agendamento';
        }

        if (seriesBtn) {
          if (futureSeriesCount > 1) {
            seriesBtn.textContent = client && seriesDeductedCount > 0
              ? `Cancelar esta e próximas (${futureSeriesCount} sessões · +${seriesDeductedCount} h)`
              : `Cancelar esta e próximas (${futureSeriesCount} sessões)`;
            seriesBtn.classList.remove('hidden');
          } else {
            seriesBtn.classList.add('hidden');
          }
        }

        ui.openModal('modal-cancel-appt');
      }
    });

    async function handleCancelAppointment(refundHour) {
      if (!state.pendingCancelApptId) return;
      const apptId = state.pendingCancelApptId;
      state.pendingCancelApptId = null;
      ui.closeModal('modal-cancel-appt');

      try {
        const result = await db.deleteAppointment(apptId, refundHour);
        await refreshAll();
        if (result.refunded && result.client) {
          ui.showToast(`Agendamento cancelado e +1 h devolvida a ${result.client.name}.`, 'success');
        } else {
          ui.showToast('Agendamento cancelado.', 'success');
        }
      } catch (err) {
        ui.showToast(err.message || 'Erro ao cancelar agendamento.', 'error');
      }
    }

    document.getElementById('btn-cancel-appt-refund').addEventListener('click', () => {
      handleCancelAppointment(true);
    });

    document.getElementById('btn-cancel-series-refund').addEventListener('click', async () => {
      if (!state.pendingCancelApptId) return;
      const apptId = state.pendingCancelApptId;
      state.pendingCancelApptId = null;
      ui.closeModal('modal-cancel-appt');

      try {
        const result = await db.deleteAppointmentSeriesFromDate(apptId, true);
        await refreshAll();
        if (result.refundedCount > 0 && result.client) {
          ui.showToast(
            `${result.deletedCount} sessões canceladas e +${result.refundedCount} h devolvidas a ${result.client.name}.`,
            'success'
          );
        } else {
          ui.showToast(`${result.deletedCount} sessões canceladas.`, 'success');
        }
      } catch (err) {
        ui.showToast(err.message || 'Erro ao cancelar série de agendamentos.', 'error');
      }
    });

    document.getElementById('btn-cancel-appt-no-refund').addEventListener('click', () => {
      handleCancelAppointment(false);
    });
  }

  function bindBackupEvents() {
    const exportFeedback = document.getElementById('export-feedback');
    const importFeedback = document.getElementById('import-feedback');
    const fileInput = document.getElementById('import-file-input');
    const fileNameLabel = document.getElementById('import-file-name');
    const jsonTextarea = document.getElementById('import-json-text');

    function showImportFeedback(msg, isError) {
      importFeedback.textContent = msg;
      importFeedback.className = `alert-banner ${isError ? 'is-error' : 'is-success'}`;
    }

    document.getElementById('btn-export-json').addEventListener('click', async () => {
      try {
        const data = await db.exportAll();
        const jsonString = JSON.stringify(data, null, 2);
        const dateStamp = ui.toISODate(new Date());
        const fileName = `balancethegym-backup-${dateStamp}.json`;

        const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);

        exportFeedback.textContent = `Arquivo "${fileName}" gerado com sucesso (${data.clients.length} clientes e ${data.appointments.length} sessões).`;
        exportFeedback.classList.remove('hidden');
        ui.showToast('Backup JSON exportado!', 'success');
      } catch (err) {
        ui.showToast(err.message || 'Erro ao exportar backup.', 'error');
      }
    });

    document.getElementById('btn-copy-json').addEventListener('click', async () => {
      try {
        const data = await db.exportAll();
        const jsonString = JSON.stringify(data, null, 2);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(jsonString);
          exportFeedback.textContent = 'Conteúdo JSON copiado para a área de transferência.';
          exportFeedback.classList.remove('hidden');
          ui.showToast('JSON copiado!', 'success');
        } else {
          jsonTextarea.value = jsonString;
          jsonTextarea.select();
          ui.showToast('JSON preenchido no campo abaixo para cópia manual.', 'warning');
        }
      } catch (err) {
        ui.showToast('Não foi possível copiar automaticamente.', 'error');
      }
    });

    fileInput.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      fileNameLabel.textContent = file.name;
      const reader = new FileReader();
      reader.onload = (ev) => {
        jsonTextarea.value = String(ev.target.result || '');
        importFeedback.classList.add('hidden');
      };
      reader.onerror = () => {
        showImportFeedback('Não foi possível ler o arquivo selecionado.', true);
      };
      reader.readAsText(file, 'UTF-8');
    });

    document.getElementById('btn-import-json').addEventListener('click', () => {
      const raw = jsonTextarea.value.trim();
      if (!raw) {
        showImportFeedback('Selecione um arquivo .json ou cole o código de backup primeiro.', true);
        return;
      }

      const check = db.validateBackup(raw);
      if (!check.valid) {
        showImportFeedback(check.error, true);
        return;
      }

      state.pendingImportData = {
        clients: check.clients,
        appointments: check.appointments
      };

      const cText = check.clients.length === 1 ? '1 cliente' : `${check.clients.length} clientes`;
      const aText = check.appointments.length === 1 ? '1 agendamento' : `${check.appointments.length} agendamentos`;

      document.getElementById('modal-import-body').textContent =
        `Backup válido encontrado com ${cText} e ${aText}. Os dados atuais neste aparelho serão substituídos.`;
      ui.openModal('modal-confirm-import');
    });

    document.getElementById('btn-confirm-import').addEventListener('click', async () => {
      if (!state.pendingImportData) return;
      const payload = state.pendingImportData;
      state.pendingImportData = null;
      ui.closeModal('modal-confirm-import');

      try {
        const res = await db.importAll(payload.clients, payload.appointments);
        await syncDueDeductions(false);
        fileInput.value = '';
        fileNameLabel.textContent = 'Nenhum arquivo selecionado';
        jsonTextarea.value = '';
        await refreshAll();
        showImportFeedback(
          `Dados restaurados com sucesso: ${res.clientsCount} clientes e ${res.appointmentsCount} agendamentos.`,
          false
        );
        ui.showToast('Backup restaurado com sucesso!', 'success');
      } catch (err) {
        showImportFeedback(err.message || 'Erro ao restaurar dados.', true);
      }
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {});
    }
  }

  async function init() {
    ui.updateHeaderDateAndStatus();
    window.addEventListener('online', ui.updateHeaderDateAndStatus);
    window.addEventListener('offline', ui.updateHeaderDateAndStatus);

    bindNavigation();
    bindClientEvents();
    bindCalendarEvents();
    bindBackupEvents();

    try {
      await db.openDB();
      await syncDueDeductions(false);
      await refreshAll();
    } catch (err) {
      ui.showToast('Erro ao inicializar banco de dados local.', 'error');
    }

    // Automatically check for due appointments every 30s and whenever the PWA returns to foreground
    setInterval(() => syncDueDeductions(true), 30000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        ui.updateHeaderDateAndStatus();
        syncDueDeductions(true);
      }
    });
    window.addEventListener('focus', () => syncDueDeductions(true));
    window.addEventListener('pageshow', () => syncDueDeductions(true));

    registerServiceWorker();
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
