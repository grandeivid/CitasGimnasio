(function (global) {
  'use strict';

  const MONTHS_FULL = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  const MONTHS_SHORT = [
    'jan', 'fev', 'mar', 'abr', 'mai', 'jun',
    'jul', 'ago', 'set', 'out', 'nov', 'dez'
  ];

  const WEEKDAYS_PLURAL_PT = [
    'domingos', 'segundas-feiras', 'terças-feiras', 'quartas-feiras',
    'quintas-feiras', 'sextas-feiras', 'sábados'
  ];

  let toastTimer = null;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatHours(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0 h';
    const formatted = Number.isInteger(num)
      ? String(num)
      : num.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
    return `${formatted} h`;
  }

  function toISODate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseISODate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function formatShortDatePT(iso) {
    const d = parseISODate(iso);
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  }

  function formatShortDateWithYearPT(iso) {
    const d = parseISODate(iso);
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatLongDatePT(iso) {
    const d = parseISODate(iso);
    return `${d.getDate()} de ${MONTHS_FULL[d.getMonth()].toLowerCase()}`;
  }

  function formatEndTime(timeHHMM, durationHours) {
    const parts = String(timeHHMM || '09:00').split(':').map(Number);
    const totalMinutes = (parts[0] || 0) * 60 + (parts[1] || 0) + Math.round((durationHours || 1) * 60);
    const endH = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const endM = String(totalMinutes % 60).padStart(2, '0');
    return `${endH}:${endM}`;
  }

  function showToast(message, variant) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast is-visible';
    if (variant) el.classList.add(`is-${variant}`);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 2800);
  }

  function openModal(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return;
    el.classList.add('hidden');
    const anyOpen = document.querySelector('.modal-backdrop:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function updateHeaderDateAndStatus() {
    const today = new Date();
    const textEl = document.getElementById('header-date-text');
    const dotEl = document.getElementById('connection-dot');
    if (textEl) {
      textEl.textContent = `${today.getDate()} ${MONTHS_SHORT[today.getMonth()]}`;
    }
    if (dotEl) {
      const offline = !navigator.onLine;
      dotEl.classList.toggle('is-offline', offline);
      dotEl.parentElement.title = offline ? 'Modo offline ativo' : 'Conectado · Dados salvos localmente';
    }
  }

  function switchView(viewName) {
    const views = {
      home: 'view-home',
      clients: 'view-clients',
      calendar: 'view-calendar',
      backup: 'view-backup'
    };

    Object.entries(views).forEach(([key, id]) => {
      const panel = document.getElementById(id);
      if (panel) panel.classList.toggle('is-active', key === viewName);
    });

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.getAttribute('data-nav') === viewName;
      btn.classList.toggle('is-active', active);
      if (active) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderHome(clients, appointments) {
    const todayISO = toISODate(new Date());
    const nowTime = `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;

    const todayAppts = appointments.filter((a) => a.date === todayISO);
    const seenPacks = new Set();
    let totalHours = 0;
    for (const c of clients) {
      if (c.sharedPackId) {
        if (seenPacks.has(c.sharedPackId)) continue;
        seenPacks.add(c.sharedPackId);
      }
      totalHours += Number(c.hours || 0);
    }

    const todayCountEl = document.getElementById('home-today-count');
    const todayNextEl = document.getElementById('home-today-next');
    const clientsCountEl = document.getElementById('home-clients-count');
    const hoursTotalEl = document.getElementById('home-hours-total');

    todayCountEl.textContent = todayAppts.length === 1 ? '1 sessão' : `${todayAppts.length} sessões`;

    const nextToday = todayAppts.find((a) => a.time >= nowTime) || todayAppts[0];
    todayNextEl.textContent = nextToday ? `Próxima ${nextToday.time}` : 'Agenda livre hoje';

    clientsCountEl.textContent = clients.length === 1 ? '1 cliente' : `${clients.length} clientes`;
    hoursTotalEl.textContent = `${formatHours(totalHours)} em saldo`;

    // Find next upcoming appointment (today >= now OR future date)
    const clientMap = new Map(clients.map((c) => [c.id, c]));
    const upcoming = appointments.find((a) => (a.date === todayISO && a.time >= nowTime) || a.date > todayISO)
      || todayAppts[todayAppts.length - 1]
      || null;

    const nextContainer = document.getElementById('home-next-session');
    if (!upcoming) {
      nextContainer.innerHTML = `
        <div class="empty-state">
          <p class="empty-state-title">Nenhuma sessão agendada</p>
          <p class="empty-state-desc">Selecione um dia no calendário para agendar seu próximo treino.</p>
          <button type="button" class="btn btn-primary btn-sm" data-nav="calendar">Abrir calendário</button>
        </div>
      `;
      return;
    }

    const client = clientMap.get(upcoming.clientId);
    const langLabel = client ? global.BTG.sms.getLanguageLabel(client.language) : 'Português';
    const balanceInfo = client ? `Saldo: ${formatHours(client.hours)}` : 'Cliente removido';
    const dateTag = upcoming.date === todayISO ? 'Hoje' : formatShortDatePT(upcoming.date);
    const endTime = formatEndTime(upcoming.time, upcoming.duration || 1);

    nextContainer.innerHTML = `
      <article class="card">
        <div class="section-header-row">
          <div class="session-time-row">
            <span class="session-time tabular-nums">${escapeHtml(upcoming.time)} – ${escapeHtml(endTime)}</span>
            <span class="badge badge-primary">${escapeHtml(langLabel)}</span>
          </div>
          <span class="mono-sm tabular-nums" style="color: var(--on-surface-variant);">${escapeHtml(dateTag)} · 1 h</span>
        </div>
        <div class="section-header-row">
          <div class="page-header-col">
            <h3 class="title-md">${escapeHtml(client ? client.name : upcoming.clientName)}</h3>
            <p class="body-muted">${upcoming.notes ? `${escapeHtml(upcoming.notes)} · ` : ''}${escapeHtml(balanceInfo)}</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-jump-date="${escapeHtml(upcoming.date)}">Gerenciar</button>
        </div>
      </article>
    `;
  }

  function renderSharedPartnerSelect(clients, editingClientId) {
    const selectEl = document.getElementById('client-shared-with');
    const hintEl = document.getElementById('client-shared-hint');
    if (!selectEl) return;

    const editingClient = editingClientId
      ? clients.find((c) => c.id === editingClientId)
      : null;
    const currentPartner = editingClient
      ? global.BTG.db.getSharedPartner(clients, editingClient)
      : null;

    const eligible = clients.filter((c) => {
      if (editingClient && c.id === editingClient.id) return false;
      if (!c.sharedPackId) return true;
      return Boolean(currentPartner && c.id === currentPartner.id);
    });

    let optionsHtml = '<option value="">Não compartilhar (pacote individual)</option>';
    optionsHtml += eligible.map((c) => {
      const tag = currentPartner && c.id === currentPartner.id ? ' · atual' : '';
      return `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(formatHours(c.hours))}${tag})</option>`;
    }).join('');

    selectEl.innerHTML = optionsHtml;
    selectEl.value = currentPartner ? currentPartner.id : '';

    if (hintEl) {
      hintEl.classList.toggle('hidden', !selectEl.value);
    }
  }

  function renderClients(clients, searchQuery) {
    const subtitle = document.getElementById('clients-count-subtitle');
    subtitle.textContent = clients.length === 1
      ? '1 cliente cadastrado'
      : `${clients.length} clientes cadastrados`;

    const query = String(searchQuery || '').trim().toLowerCase();
    const filtered = query
      ? clients.filter((c) =>
          c.name.toLowerCase().includes(query) ||
          c.phone.toLowerCase().includes(query)
        )
      : clients;

    const listEl = document.getElementById('clients-list');

    if (clients.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <p class="empty-state-title">Nenhum cliente cadastrado</p>
          <p class="empty-state-desc">Preencha o formulário acima para adicionar seu primeiro aluno e controlar o pacote de horas.</p>
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <p class="empty-state-title">Nenhum resultado encontrado</p>
          <p class="empty-state-desc">Tente buscar por outro nome ou número de telefone.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered.map((client) => {
      const hours = Number(client.hours || 0);
      const langLabel = global.BTG.sms.getLanguageLabel(client.language);
      const partner = global.BTG.db.getSharedPartner(clients, client);
      let balanceClass = '';
      let statusNote = '';

      if (hours <= 0) {
        balanceClass = 'is-empty';
        statusNote = hours < 0 ? 'Saldo negativo · Renovar pacote' : 'Sem saldo · Renovar pacote';
      } else if (hours <= 2) {
        balanceClass = 'is-warning';
        statusNote = 'Saldo baixo · Renovar em breve';
      }

      const sharedBadgeHtml = partner ? `
        <div class="shared-pack-pill">
          <span class="icon icon-sm" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
          </span>
          <span>Pacote compartilhado com ${escapeHtml(partner.name)}</span>
        </div>
      ` : '';

      return `
        <article class="card" data-client-card="${escapeHtml(client.id)}">
          <header class="client-card-header">
            <div class="client-meta">
              <h3 class="client-name">${escapeHtml(client.name)}</h3>
              <p class="client-phone tabular-nums">${escapeHtml(client.phone)}</p>
            </div>
            <span class="badge badge-primary">${escapeHtml(langLabel)}</span>
          </header>

          ${sharedBadgeHtml}

          <div class="balance-box ${balanceClass}">
            <div class="balance-left">
              <span class="balance-caption">${partner ? 'Saldo compartilhado' : 'Horas disponíveis'}</span>
              ${statusNote ? `<span class="balance-status-note">${escapeHtml(statusNote)}</span>` : ''}
            </div>
            <span class="balance-value tabular-nums">${escapeHtml(formatHours(hours))}</span>
          </div>

          <div class="client-quick-bonuses">
            <button type="button" class="btn btn-bonus btn-xs" data-action="add-hours" data-id="${escapeHtml(client.id)}" data-delta="10">+10h</button>
            <button type="button" class="btn btn-bonus btn-xs" data-action="add-hours" data-id="${escapeHtml(client.id)}" data-delta="20">+20h</button>
            <button type="button" class="btn btn-secondary btn-xs" data-action="edit-balance" data-id="${escapeHtml(client.id)}">Ajustar saldo</button>
          </div>

          <footer class="client-card-footer">
            <div class="client-actions-right">
              <button type="button" class="btn btn-secondary btn-xs" data-action="edit-client" data-id="${escapeHtml(client.id)}">
                <span class="icon icon-sm" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </span>
                <span>Editar</span>
              </button>
              <button type="button" class="btn btn-destructive btn-xs" data-action="delete-client" data-id="${escapeHtml(client.id)}">
                <span class="icon icon-sm" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </span>
                <span>Excluir</span>
              </button>
            </div>
          </footer>
        </article>
      `;
    }).join('');
  }

  function renderCalendar(viewYear, viewMonth, selectedDateISO, appointments, clients) {
    const monthLabel = document.getElementById('cal-month-label');
    monthLabel.textContent = `${MONTHS_FULL[viewMonth]} ${viewYear}`;

    // Map appointment counts by ISO date
    const countsByDate = new Map();
    for (const appt of appointments) {
      countsByDate.set(appt.date, (countsByDate.get(appt.date) || 0) + 1);
    }

    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Monday-first offset: Monday=0 ... Sunday=6
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const todayISO = toISODate(new Date());

    const gridEl = document.getElementById('calendar-grid');
    let html = '';

    for (let i = 0; i < startOffset; i++) {
      html += '<span class="cal-cell-empty" aria-hidden="true"></span>';
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dow = new Date(viewYear, viewMonth, day).getDay();
      const isWeekend = dow === 0 || dow === 6;
      const isToday = iso === todayISO;
      const isSelected = iso === selectedDateISO;
      const count = countsByDate.get(iso) || 0;
      const dotsCount = Math.min(count, 3);

      const classes = ['cal-day-btn', 'tabular-nums'];
      if (isWeekend) classes.push('is-weekend');
      if (isToday) classes.push('is-today');
      if (isSelected) classes.push('is-selected');

      const dotsHtml = dotsCount > 0
        ? `<span class="cal-dots" aria-hidden="true">${'<span class="cal-dot"></span>'.repeat(dotsCount)}</span>`
        : '<span class="cal-dots" aria-hidden="true"></span>';

      html += `
        <button type="button" class="${classes.join(' ')}" data-cal-date="${iso}" aria-label="${day} de ${MONTHS_FULL[viewMonth]}, ${count} agendamentos" ${isSelected ? 'aria-pressed="true"' : ''}>
          <span>${day}</span>
          ${dotsHtml}
        </button>
      `;
    }

    gridEl.innerHTML = html;

    // Populate booking client select
    const selectEl = document.getElementById('appt-client');
    const formEl = document.getElementById('appointment-form');
    const noClientsEl = document.getElementById('cal-no-clients-notice');
    const prevSelectedClient = selectEl.value;

    if (clients.length === 0) {
      formEl.classList.add('hidden');
      noClientsEl.classList.remove('hidden');
    } else {
      formEl.classList.remove('hidden');
      noClientsEl.classList.add('hidden');
      selectEl.innerHTML = clients.map((c) => {
        const h = Number(c.hours || 0);
        const sharedTag = c.sharedPackId ? ' · comp.' : '';
        const suffix = h <= 0 ? `${formatHours(h)} · sem saldo${sharedTag}` : `${formatHours(h)}${sharedTag}`;
        return `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(suffix)})</option>`;
      }).join('');

      if (prevSelectedClient && clients.some((c) => c.id === prevSelectedClient)) {
        selectEl.value = prevSelectedClient;
      }
    }

    updateBookingFormSummary(clients, selectedDateISO);

    // Day headings & daily list
    const dayAppts = appointments
      .filter((a) => a.date === selectedDateISO)
      .sort((a, b) => a.time.localeCompare(b.time));

    document.getElementById('cal-assign-heading').textContent = `Agendar · ${formatShortDatePT(selectedDateISO)}`;
    document.getElementById('cal-sessions-heading').textContent = `Sessões de ${formatLongDatePT(selectedDateISO)}`;
    document.getElementById('cal-day-total').textContent = `${dayAppts.length} h agendadas`;

    const clientMap = new Map(clients.map((c) => [c.id, c]));
    const sessionsListEl = document.getElementById('cal-sessions-list');

    if (dayAppts.length === 0) {
      sessionsListEl.innerHTML = `
        <div class="empty-state">
          <p class="empty-state-title">Nenhuma sessão neste dia</p>
          <p class="empty-state-desc">Use o formulário acima para agendar um treino em ${escapeHtml(formatLongDatePT(selectedDateISO))}.</p>
        </div>
      `;
      return;
    }

    sessionsListEl.innerHTML = dayAppts.map((appt) => {
      const client = clientMap.get(appt.clientId);
      const displayName = client ? client.name : appt.clientName;
      const langLabel = client ? global.BTG.sms.getLanguageLabel(client.language) : null;
      const endTime = formatEndTime(appt.time, appt.duration || 1);
      const isDeducted = appt.deducted !== false;
      const statusBadge = isDeducted
        ? '<span class="badge badge-success">Descontada (-1 h)</span>'
        : '<span class="badge badge-neutral">Agendada</span>';

      return `
        <article class="session-card">
          <div class="session-info">
            <div class="session-time-row">
              <span class="session-time tabular-nums">${escapeHtml(appt.time)} – ${escapeHtml(endTime)}</span>
              ${langLabel ? `<span class="badge badge-primary">${escapeHtml(langLabel)}</span>` : ''}
              ${statusBadge}
            </div>
            <h3 class="title-md">${escapeHtml(displayName)}</h3>
            ${appt.notes ? `<p class="session-note">${escapeHtml(appt.notes)}</p>` : ''}
          </div>
          <div class="session-actions">
            ${client ? `
              <button type="button" class="btn-icon is-primary-soft" data-action="resend-sms" data-appt-id="${escapeHtml(appt.id)}" aria-label="Enviar lembrete por SMS" title="Enviar SMS">
                <span class="icon icon-sm" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                </span>
              </button>
            ` : ''}
            <button type="button" class="btn-icon is-danger" data-action="cancel-appt" data-appt-id="${escapeHtml(appt.id)}" aria-label="Cancelar agendamento" title="Cancelar sessão">
              <span class="icon icon-sm" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </span>
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  function getBookingCountFromUI() {
    const toggle = document.getElementById('appt-recurring-toggle');
    if (!toggle || !toggle.checked) return 1;
    const weeksInput = document.getElementById('appt-recurring-weeks');
    const raw = Math.floor(Number(weeksInput ? weeksInput.value : 2));
    if (!Number.isFinite(raw) || raw < 2) return 2;
    return Math.min(raw, 52);
  }

  function updateBookingFormSummary(clients, selectedDateISO) {
    const selectEl = document.getElementById('appt-client');
    const toggleEl = document.getElementById('appt-recurring-toggle');
    const optionsEl = document.getElementById('appt-recurring-options');
    const allBtn = document.getElementById('btn-recurring-all-balance');
    const previewEl = document.getElementById('appt-recurring-preview');
    const deductEl = document.getElementById('appt-deduct-display');
    const submitBtn = document.getElementById('btn-save-appointment');
    const timeEl = document.getElementById('appt-time');
    const alertEl = document.getElementById('appt-zero-balance-alert');
    const alertTextEl = document.getElementById('appt-zero-balance-text');

    if (!selectEl) return;

    const selected = clients.find((c) => c.id === selectEl.value);
    const isRecurring = Boolean(toggleEl && toggleEl.checked);
    const count = getBookingCountFromUI();

    if (optionsEl) {
      optionsEl.classList.toggle('hidden', !isRecurring);
    }

    if (allBtn) {
      const fullHours = selected ? Math.floor(Number(selected.hours || 0)) : 0;
      if (fullHours >= 2) {
        const clamped = Math.min(fullHours, 52);
        allBtn.disabled = false;
        allBtn.textContent = `Usar todo o saldo (${clamped} sem.)`;
        allBtn.setAttribute('data-all-weeks', String(clamped));
      } else {
        allBtn.disabled = true;
        allBtn.textContent = 'Saldo insuficiente';
        allBtn.removeAttribute('data-all-weeks');
      }
    }

    if (deductEl) {
      deductEl.value = 'No dia/horário';
    }

    if (submitBtn) {
      if (count === 52) {
        submitBtn.textContent = 'Agendar 1 ano · 52 sessões';
      } else if (count > 1) {
        submitBtn.textContent = `Agendar ${count} sessões`;
      } else {
        submitBtn.textContent = 'Salvar agendamento';
      }
    }

    document.querySelectorAll('[data-recurring-weeks]').forEach((btn) => {
      const presetVal = Number(btn.getAttribute('data-recurring-weeks'));
      btn.classList.toggle('is-active-preset', isRecurring && count === presetVal);
    });

    if (previewEl && isRecurring && selectedDateISO) {
      const startDt = parseISODate(selectedDateISO);
      const weekdayLabel = WEEKDAYS_PLURAL_PT[startDt.getDay()];
      const endISO = global.BTG.db.addDaysISO(selectedDateISO, (count - 1) * 7);
      const endDt = parseISODate(endISO);
      const spansYears = startDt.getFullYear() !== endDt.getFullYear();
      const startStr = spansYears ? formatShortDateWithYearPT(selectedDateISO) : formatShortDatePT(selectedDateISO);
      const endStr = spansYears ? formatShortDateWithYearPT(endISO) : formatShortDatePT(endISO);
      const timeVal = (timeEl && timeEl.value) ? timeEl.value : '09:00';
      const durationTag = count === 52 ? ' (1 ano)' : '';
      previewEl.textContent = `${count} ${weekdayLabel}${durationTag} às ${timeVal} · ${startStr} até ${endStr} · 1 h descontada em cada data`;
    }

    if (!alertEl || !alertTextEl) return;
    if (!selected) {
      alertEl.classList.add('hidden');
      return;
    }

    const currentH = Number(selected.hours || 0);
    if (currentH > 0) {
      alertEl.classList.add('hidden');
      return;
    }

    alertTextEl.textContent = `Atenção: ${selected.name} está com saldo de ${formatHours(currentH)}. Você pode agendar normalmente — 1 h será descontada automaticamente no dia e horário da sessão (lembre-se de renovar o pacote).`;
    alertEl.classList.remove('hidden');
  }

  function renderBackupStats(clients, appointments) {
    const cEl = document.getElementById('backup-clients-count');
    const aEl = document.getElementById('backup-appts-count');
    if (cEl) {
      cEl.textContent = clients.length === 1 ? '1 registro' : `${clients.length} registros`;
    }
    if (aEl) {
      aEl.textContent = appointments.length === 1 ? '1 sessão' : `${appointments.length} sessões`;
    }
  }

  global.BTG = global.BTG || {};
  global.BTG.ui = {
    escapeHtml,
    formatHours,
    toISODate,
    parseISODate,
    formatShortDatePT,
    formatLongDatePT,
    showToast,
    openModal,
    closeModal,
    updateHeaderDateAndStatus,
    switchView,
    renderHome,
    renderSharedPartnerSelect,
    renderClients,
    renderCalendar,
    getBookingCountFromUI,
    updateBookingFormSummary,
    renderBackupStats
  };
})(window);
