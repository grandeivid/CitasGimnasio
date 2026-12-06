(function (global) {
  'use strict';

  const LANGUAGE_META = {
    de: { code: 'de', label: 'Alemão', short: 'DE' },
    en: { code: 'en', label: 'Inglês', short: 'EN' },
    es: { code: 'es', label: 'Espanhol', short: 'ES' },
    pt: { code: 'pt', label: 'Português', short: 'PT' }
  };

  const SMS_TEMPLATES = {
    es: 'Recuerda que tienes una cita con el gimnasio el día [DD/MM] a las [HH:MM]. ¡Nos vemos en el gym!',
    pt: 'Lembre-se de que você tem um horário marcado na academia no dia [DD/MM] às [HH:MM]. Nos vemos no treino!',
    en: 'Reminder: you have a gym appointment on [DD/MM] at [HH:MM]. See you at the gym!',
    de: 'Erinnerung: Du hast einen Termin im Fitnessstudio am [DD/MM] um [HH:MM] Uhr. Bis bald im Gym!'
  };

  function getLanguageLabel(code) {
    return (LANGUAGE_META[code] && LANGUAGE_META[code].label) || 'Português';
  }

  function formatDateDDMM(dateISO) {
    if (!dateISO || typeof dateISO !== 'string') return '';
    const parts = dateISO.split('-');
    if (parts.length !== 3) return dateISO;
    return `${parts[2]}/${parts[1]}`;
  }

  function sanitizePhone(phone) {
    const raw = String(phone || '').trim();
    const hasPlus = raw.startsWith('+');
    const digits = raw.replace(/\D/g, '');
    return hasPlus ? `+${digits}` : digits;
  }

  function buildMessage(languageCode, dateISO, timeHHMM) {
    const template = SMS_TEMPLATES[languageCode] || SMS_TEMPLATES.pt;
    const ddmm = formatDateDDMM(dateISO);
    const hhmm = String(timeHHMM || '').slice(0, 5);
    return template
      .replace('[DD/MM]', ddmm)
      .replace('[HH:MM]', hhmm);
  }

  /**
   * Builds iOS-compatible native Messages URL: sms:[telefone]&body=[mensagem]
   */
  function buildIosSmsUrl(phone, message) {
    const cleanPhone = sanitizePhone(phone);
    const encodedBody = encodeURIComponent(message);
    return `sms:${cleanPhone}&body=${encodedBody}`;
  }

  global.BTG = global.BTG || {};
  global.BTG.sms = {
    LANGUAGE_META,
    getLanguageLabel,
    formatDateDDMM,
    sanitizePhone,
    buildMessage,
    buildIosSmsUrl
  };
})(window);
