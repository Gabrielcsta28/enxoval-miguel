import { CHECKLIST } from './data.js';
import { seedItems, acquiredQuantity, progressFor, validateItem, dateKey, monthCells, toLocalDateTime, isSetupError } from './model.js';

export async function startApp(sb, bucket = 'ultrassom') {
  const $ = (selector) => document.querySelector(selector);
  const field = (form, name) => form.elements.namedItem(name);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const button = (label, cls, action) => {
    const node = el('button', cls, label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  let items = seedItems(CHECKLIST), session = null, editor = false, schemaReady = false;
  let medications = [], appointments = [], authEpoch = 0, publicEpoch = 0, toastTimer;
  let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let selectedDay = null;
  const statuses = new Map(), itemNodes = new Map(), groupNodes = new Map(), busyItems = new Set();
  const tabs = [...document.querySelectorAll('[role=tab]')];
  const canEdit = () => editor && schemaReady;
  const toast = (message, error = false) => {
    clearTimeout(toastTimer);
    $('#toast').textContent = message;
    $('#toast').className = 'show' + (error ? ' error' : '');
    toastTimer = setTimeout(() => { $('#toast').className = ''; }, 4200);
  };
  const notice = (id, message = '') => { $(id).textContent = message; $(id).hidden = !message; };
  const expect = (result, message) => {
    if (result.error) {
      if (isSetupError(result.error)) throw new Error('A configuração das novas funções no Supabase ainda precisa ser concluída.');
      throw new Error(message);
    }
    return result.data;
  };
  const fmtDate = (date) => new Date(date + 'T12:00:00').toLocaleDateString('pt-BR');
  const showTab = (tab, updateHash = true) => {
    if (!tab || (tab.hasAttribute('data-private') && !editor)) tab = tabs[0];
    tabs.forEach((entry) => {
      const active = entry === tab;
      entry.setAttribute('aria-selected', String(active));
      entry.tabIndex = active ? 0 : -1;
      document.getElementById(entry.getAttribute('aria-controls')).hidden = !active;
    });
    if (updateHash) {
      try { history.replaceState(null, '', '#' + tab.dataset.hash); } catch { /* Standalone file preview. */ }
    }
  };
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => showTab(tab));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const visible = tabs.filter((entry) => !entry.hidden);
      const index = visible.indexOf(tab);
      const next = event.key === 'Home' ? visible[0] : event.key === 'End' ? visible.at(-1)
        : visible[(index + (event.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length];
      showTab(next); next.focus();
    });
  });
  window.addEventListener('hashchange', () => showTab(tabs.find((tab) => '#' + tab.dataset.hash === location.hash)));

  const progressNode = (label, cls = '') => {
    const track = el('div', 'progress ' + cls);
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', label);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.append(el('div', 'bar'));
    return track;
  };
  const paintProgress = (node, percent, text) => {
    node.firstElementChild.style.width = percent + '%';
    node.setAttribute('aria-valuenow', String(percent));
    node.setAttribute('aria-valuetext', text);
  };
  function renderChecklist() {
    const fragment = document.createDocumentFragment();
    const query = $('#searchItems').value.trim().toLocaleLowerCase('pt-BR');
    const groups = new Map();
    for (const item of items) {
      if (query && !(item.name + ' ' + item.category + ' ' + item.details).toLocaleLowerCase('pt-BR').includes(query)) continue;
      if (!groups.has(item.category)) groups.set(item.category, []);
      groups.get(item.category).push(item);
    }
    itemNodes.clear(); groupNodes.clear();
    for (const [category, groupItems] of groups) {
      const card = el('article', 'month');
      const heading = el('div', 'group-header');
      const title = el('div');
      title.append(el('h3', '', category));
      const caption = el('span', 'group-caption');
      title.append(caption);
      const percent = el('span', 'group-percent');
      heading.append(title, percent);
      const track = progressNode('Progresso de ' + category, 'group-progress');
      card.append(heading, track);
      groupNodes.set(category, { items: groupItems, caption, percent, track });
      for (const item of groupItems) {
        const row = el('div', 'checklist-item');
        row.dataset.itemId = item.item_id;
        const titleRow = el('div', 'item-title-row');
        titleRow.append(el('span', 'item-name', item.name));
        const edit = button('Editar', 'item-edit editor-only', () => openItem(item));
        edit.setAttribute('aria-label', 'Editar ' + item.name);
        titleRow.append(edit); row.append(titleRow);
        if (item.details) row.append(el('p', 'item-details', item.details));
        const progressRow = el('div', 'item-progress-row');
        const track = progressNode('Quantidade recebida de ' + item.name, 'item-progress');
        const label = el('span', 'quantity-label');
        const stepper = el('div', 'quantity-stepper editor-only');
        const minus = button('−', '', () => setQuantity(item, acquiredQuantity(item, statuses.get(item.item_id)) - 1));
        minus.setAttribute('aria-label', 'Diminuir quantidade de ' + item.name);
        const input = el('input');
        input.type = 'number'; input.min = '0'; input.max = '100000'; input.step = '1'; input.inputMode = 'numeric';
        input.setAttribute('aria-label', 'Quantidade recebida de ' + item.name);
        input.addEventListener('change', () => setQuantity(item, input.value === '' ? NaN : Number(input.value)));
        const plus = button('+', '', () => setQuantity(item, acquiredQuantity(item, statuses.get(item.item_id)) + 1));
        plus.setAttribute('aria-label', 'Aumentar quantidade de ' + item.name);
        stepper.append(minus, input, plus);
        progressRow.append(track, label, stepper); row.append(progressRow); card.append(row);
        itemNodes.set(item.item_id, { row, track, label, minus, input, plus, edit });
      }
      fragment.append(card);
    }
    if (!groups.size) fragment.append(el('p', 'empty-state', query ? 'Nenhum peixinho por aqui. Tente buscar outro item.' : 'A lista está pronta para receber os primeiros preparativos.'));
    $('#list').replaceChildren(fragment);
    const categories = [...new Set(items.map((item) => item.category))];
    $('#categoryOptions').replaceChildren(...categories.map((category) => {
      const option = el('option'); option.value = category; return option;
    }));
    paint();
  }
  function paint() {
    const total = progressFor(items, statuses);
    $('#count').textContent = total.acquired + ' de ' + total.target + ' unidades reunidas para a chegada do Miguel';
    $('#overallPercent').replaceChildren(document.createTextNode(String(total.percent)), el('small', '', '%'));
    $('#completedCount').textContent = total.complete + ' de ' + total.total + ' itens com a meta completa';
    $('#bar').style.width = total.percent + '%';
    $('#overallProgress').setAttribute('aria-valuenow', String(total.percent));
    $('#overallProgress').setAttribute('aria-valuetext', total.acquired + ' de ' + total.target + ' unidades');
    for (const item of items) {
      const nodes = itemNodes.get(item.item_id);
      if (!nodes) continue;
      const quantity = acquiredQuantity(item, statuses.get(item.item_id));
      const percent = Math.min(100, Math.round(100 * quantity / item.target_quantity));
      nodes.row.classList.toggle('is-complete', quantity >= item.target_quantity);
      nodes.label.textContent = quantity + ' de ' + item.target_quantity;
      nodes.input.value = String(quantity);
      paintProgress(nodes.track, percent, quantity + ' de ' + item.target_quantity);
      const disabled = !canEdit() || busyItems.has(item.item_id);
      nodes.minus.disabled = disabled || quantity === 0;
      nodes.plus.disabled = disabled || quantity >= 100000;
      nodes.input.disabled = disabled; nodes.edit.disabled = disabled;
    }
    for (const nodes of groupNodes.values()) {
      const total = progressFor(nodes.items, statuses);
      nodes.caption.textContent = total.complete + ' de ' + total.total + ' itens completos';
      nodes.percent.textContent = total.percent + '%';
      paintProgress(nodes.track, total.percent, total.acquired + ' de ' + total.target + ' unidades');
    }
    $('#addItemBtn').disabled = !canEdit();
    $('#resetBtn').disabled = !canEdit() || busyItems.size > 0;
  }
  async function loadPublic() {
    const epoch = ++publicEpoch;
    try {
      const [catalog, status] = await Promise.all([
        sb.from('checklist_items').select('*').eq('archived', false).order('position').order('name'),
        sb.from('checklist_status').select('item_id,checked,quantity')
      ]);
      if (epoch !== publicEpoch) return;
      schemaReady = !catalog.error && !status.error;
      if (catalog.error && !isSetupError(catalog.error)) throw new Error('Não foi possível carregar a lista. Tente novamente em instantes.');
      items = catalog.error ? seedItems(CHECKLIST) : catalog.data;
      let rows = status.data;
      if (status.error && isSetupError(status.error)) {
        rows = expect(await sb.from('checklist_status').select('item_id,checked'), 'Não foi possível carregar as quantidades.');
      } else expect(status, 'Não foi possível carregar as quantidades.');
      if (epoch !== publicEpoch) return;
      statuses.clear(); rows.forEach((row) => statuses.set(row.item_id, row));
      notice('#connectionNotice');
      renderChecklist();
      if (session && !schemaReady) notice('#setupNotice', 'As novas funções precisam ser configuradas no Supabase antes de editar esta versão.');
    } catch (error) {
      if (epoch === publicEpoch) notice('#connectionNotice', error.message);
    }
  }
  async function setQuantity(item, quantity) {
    if (!canEdit() || busyItems.has(item.item_id)) return paint();
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000) {
      toast('Informe uma quantidade inteira entre 0 e 100.000.', true); return paint();
    }
    const previous = statuses.get(item.item_id);
    // Discard a public refresh that began before this edit.
    publicEpoch++;
    const next = { item_id: item.item_id, quantity, checked: quantity >= item.target_quantity, updated_at: new Date().toISOString() };
    busyItems.add(item.item_id); statuses.set(item.item_id, next); paint();
    try {
      expect(await sb.from('checklist_status').upsert(next), 'Não foi possível salvar a quantidade. Tente novamente.');
    } catch (error) {
      if (statuses.get(item.item_id) === next) {
        if (previous) statuses.set(item.item_id, previous); else statuses.delete(item.item_id);
      }
      toast(error.message, true);
    } finally { busyItems.delete(item.item_id); paint(); }
  }
  async function resetList() {
    if (!canEdit() || busyItems.size || !confirm('Zerar as quantidades de todos os itens? Os itens continuarão na lista.')) return;
    items.forEach((item) => busyItems.add(item.item_id)); paint();
    try {
      const rows = items.map((item) => ({ item_id: item.item_id, quantity: 0, checked: false, updated_at: new Date().toISOString() }));
      expect(await sb.from('checklist_status').upsert(rows), 'Não foi possível zerar as quantidades.');
      rows.forEach((row) => statuses.set(row.item_id, row));
      toast('Quantidades zeradas.');
    } catch (error) { toast(error.message, true); }
    finally { busyItems.clear(); paint(); }
  }
  function openItem(item = null) {
    if (!canEdit()) return;
    const form = $('#itemForm'); form.reset(); clearFormError(form);
    field(form, 'item_id').value = item?.item_id || '';
    for (const key of ['name', 'category', 'details']) field(form, key).value = item?.[key] || '';
    field(form, 'target_quantity').value = item?.target_quantity || 1;
    $('#itemDialogTitle').textContent = item ? 'Editar item' : 'Adicionar item';
    $('#archiveItemBtn').hidden = !item;
    $('#itemDialog').showModal();
  }
  async function saveItem(form) {
    if (!canEdit()) throw new Error('Entre com uma conta autorizada para editar.');
    const values = validateItem(Object.fromEntries(new FormData(form)));
    const id = field(form, 'item_id').value || 'custom-' + crypto.randomUUID();
    const old = items.find((item) => item.item_id === id);
    expect(await sb.rpc('save_checklist_item', {
      p_item: { ...values, item_id: id, position: old?.position ?? Math.max(-1, ...items.map((item) => item.position)) + 1 }
    }), 'Não foi possível salvar o item.');
    await loadPublic(); $('#itemDialog').close(); toast('Item salvo. As quantidades foram preservadas.');
  }
  $('#archiveItemBtn').addEventListener('click', async () => {
    if (!canEdit() || !confirm('Remover este item da lista? O histórico das quantidades será preservado.')) return;
    await runForm($('#itemForm'), async () => {
      expect(await sb.from('checklist_items').update({ archived: true }).eq('item_id', field($('#itemForm'), 'item_id').value), 'Não foi possível remover o item.');
      await loadPublic(); $('#itemDialog').close(); toast('Item removido da lista.');
    });
  });

  const photoUrl = (path) => sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  function updateCard(update) {
    const card = el('article', 'update');
    card.append(el('h3', '', 'Semana ' + update.week));
    const meta = el('div', 'meta');
    if (update.exam_date) meta.append(el('span', 'chip', '📅 ' + fmtDate(update.exam_date)));
    if (update.size_cm != null) meta.append(el('span', 'chip', '📏 ' + String(update.size_cm).replace('.', ',') + ' cm'));
    if (update.weight_g != null) meta.append(el('span', 'chip', '⚖ ' + update.weight_g + ' g'));
    card.append(meta);
    if (update.notes) card.append(el('p', '', update.notes));
    if (update.photo_paths?.length) {
      const photos = el('div', 'photos');
      update.photo_paths.forEach((path, index) => {
        const link = el('a'); link.href = photoUrl(path); link.target = '_blank'; link.rel = 'noopener';
        const image = el('img'); image.src = link.href; image.loading = 'lazy';
        image.alt = 'Ultrassom da semana ' + update.week + ', foto ' + (index + 1);
        link.append(image); photos.append(link);
      });
      card.append(photos);
    }
    if (editor) card.append(button('Excluir atualização', 'text-btn', async () => {
      if (!canEdit() || !confirm('Excluir a atualização da semana ' + update.week + '?')) return;
      try {
        expect(await sb.from('pregnancy_updates').delete().eq('id', update.id), 'Não foi possível excluir a atualização.');
        if (update.photo_paths?.length) {
          const cleanup = await sb.storage.from(bucket).remove(update.photo_paths);
          if (cleanup.error) toast('Atualização excluída. Algumas fotos ainda precisam ser removidas do armazenamento.', true);
        }
        await loadUpdates();
      } catch (error) { toast(error.message, true); }
    }));
    return card;
  }
  async function loadUpdates() {
    try {
      const data = expect(await sb.from('pregnancy_updates').select('*').order('week', { ascending: false }).order('created_at', { ascending: false }), 'Não foi possível carregar as atualizações da gestação.');
      $('#timeline').replaceChildren(...(data.length ? data.map(updateCard) : [el('p', 'empty-state', 'Em breve, as primeiras descobertas da nossa aventura. ♡')]));
    } catch (error) { $('#timeline').replaceChildren(el('p', 'empty-state', error.message)); }
  }
  async function compress(file) {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .85));
    if (!blob) throw new Error('Não foi possível preparar a foto.');
    return blob;
  }
  async function saveUpdate(form) {
    if (!canEdit()) throw new Error('Entre com uma conta autorizada para editar.');
    const uploaded = [];
    try {
      const files = [...field(form, 'photos').files];
      if (files.length > 6) throw new Error('Envie até 6 fotos por atualização.');
      for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Use fotos JPEG, PNG ou WebP.');
        const path = 'semana-' + field(form, 'week').value + '/' + crypto.randomUUID() + '.jpg';
        expect(await sb.storage.from(bucket).upload(path, await compress(file), { contentType: 'image/jpeg' }), 'Não foi possível enviar a foto.');
        uploaded.push(path);
      }
      const number = (name) => field(form, name).value === '' ? null : Number(field(form, name).value);
      expect(await sb.from('pregnancy_updates').insert({
        week: number('week'), exam_date: field(form, 'exam_date').value || null,
        size_cm: number('size_cm'), weight_g: number('weight_g'),
        notes: field(form, 'notes').value.trim() || null, photo_paths: uploaded
      }), 'Não foi possível salvar a atualização.');
      form.reset(); toast('Mais uma descoberta guardada!'); await loadUpdates();
    } catch (error) {
      if (uploaded.length) await sb.storage.from(bucket).remove(uploaded);
      throw error;
    }
  }

  function clearFormError(form) {
    const node = form.querySelector('[data-form-error]');
    if (node) { node.hidden = true; node.textContent = ''; }
  }
  async function runForm(form, action) {
    const submit = form.querySelector('[type=submit]');
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    clearFormError(form);
    try { await action(); }
    catch (error) {
      const node = form.querySelector('[data-form-error]');
      if (node) { node.textContent = error.message; node.hidden = false; }
      else toast(error.message, true);
    } finally { if (submit) submit.disabled = false; }
  }
  function openMedication(medication = null) {
    if (!canEdit()) return;
    const form = $('#medicationForm'); form.reset(); clearFormError(form);
    for (const key of ['id', 'name', 'dosage', 'schedule', 'prescribed_by', 'starts_on', 'ends_on', 'notes']) field(form, key).value = medication?.[key] || '';
    field(form, 'person').value = medication?.person || 'mother';
    field(form, 'active').checked = medication?.active ?? true;
    $('#medicationDialogTitle').textContent = medication ? 'Editar remédio' : 'Adicionar remédio';
    $('#deleteMedicationBtn').hidden = !medication; $('#medicationDialog').showModal();
  }
  function renderMedications() {
    if (!editor) return;
    $('#medicationList').replaceChildren(...['mother', 'baby'].map((person) => {
      const column = el('div', 'medication-column');
      column.append(el('h3', '', person === 'mother' ? 'Cuidados da mamãe' : 'Cuidados do bebê'));
      const rows = medications.filter((medication) => medication.person === person);
      if (!rows.length) column.append(el('p', 'empty-state', 'Nenhum remédio registrado por aqui.'));
      rows.forEach((medication) => {
        const card = el('article', 'medication-card');
        const heading = el('div', 'card-heading');
        heading.append(el('h4', '', medication.name), el('span', 'status-pill' + (medication.active ? '' : ' inactive'), medication.active ? 'Em uso' : 'Encerrado'));
        card.append(heading);
        const info = el('dl', 'medication-info');
        const entries = [
          ['Dose', medication.dosage], ['Horários', medication.schedule], ['Profissional', medication.prescribed_by],
          ['Início', medication.starts_on ? fmtDate(medication.starts_on) : ''],
          ['Término', medication.ends_on ? fmtDate(medication.ends_on) : '']
        ];
        entries.forEach(([label, value]) => { if (value) info.append(el('dt', '', label), el('dd', '', value)); });
        card.append(info);
        if (medication.notes) card.append(el('p', '', medication.notes));
        card.append(button('Editar registro', 'text-btn', () => openMedication(medication)));
        column.append(card);
      });
      return column;
    }));
  }
  async function saveMedication(form) {
    if (!canEdit()) throw new Error('Entre com uma conta autorizada para editar.');
    const values = Object.fromEntries(new FormData(form));
    const payload = {
      person: values.person, name: values.name.trim(), dosage: values.dosage.trim(),
      schedule: values.schedule.trim(), prescribed_by: values.prescribed_by.trim(),
      starts_on: values.starts_on || null, ends_on: values.ends_on || null,
      notes: values.notes.trim(), active: field(form, 'active').checked
    };
    if (!payload.name) throw new Error('Informe o nome do medicamento.');
    if (payload.starts_on && payload.ends_on && payload.ends_on < payload.starts_on) throw new Error('O término deve ser igual ou posterior ao início.');
    const query = sb.from('medications');
    expect(await (values.id ? query.update(payload).eq('id', values.id) : query.insert(payload)), 'Não foi possível salvar o remédio.');
    await loadPrivate(authEpoch); $('#medicationDialog').close(); form.reset(); toast('Registro salvo.');
  }

  function renderCalendar() {
    if (!editor) return;
    const year = calendarMonth.getFullYear(), month = calendarMonth.getMonth();
    $('#calendarTitle').textContent = calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const counts = new Map();
    appointments.forEach((appointment) => {
      const key = dateKey(new Date(appointment.scheduled_at));
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    $('#calendarGrid').replaceChildren(...monthCells(year, month).map((day) => {
      const node = button(String(day.day), 'calendar-day' + (!day.inMonth ? ' outside' : '') + (day.key === dateKey(new Date()) ? ' today' : '') + (day.key === selectedDay ? ' selected' : ''), () => {
        selectedDay = day.key;
        calendarMonth = new Date(day.key + 'T12:00:00'); calendarMonth.setDate(1);
        renderCalendar();
      });
      node.dataset.date = day.key;
      node.setAttribute('aria-pressed', String(selectedDay === day.key));
      node.setAttribute('aria-label', new Date(day.key + 'T12:00:00').toLocaleDateString('pt-BR', { dateStyle: 'full' }) + (counts.has(day.key) ? ', ' + counts.get(day.key) + ' compromisso(s)' : ''));
      if (day.key === dateKey(new Date())) node.setAttribute('aria-current', 'date');
      if (counts.has(day.key)) { node.append(el('i', 'event-dot')); if (counts.get(day.key) > 1) node.append(el('small', '', String(counts.get(day.key)))); }
      return node;
    }));
    $('#agendaTitle').textContent = selectedDay ? 'Compromissos de ' + fmtDate(selectedDay) : 'Compromissos do mês';
    $('#showMonthBtn').hidden = !selectedDay;
    const visible = appointments.filter((appointment) => {
      const date = new Date(appointment.scheduled_at);
      return selectedDay ? dateKey(date) === selectedDay : date.getFullYear() === year && date.getMonth() === month;
    });
    $('#appointmentList').replaceChildren(...(visible.length ? visible.map((appointment) => {
      const card = el('article', 'appointment-card');
      const date = new Date(appointment.scheduled_at);
      card.append(el('span', 'appointment-date', date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) + ' · ' + date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })), el('h4', '', appointment.title));
      const tags = el('div', 'meta');
      tags.append(el('span', 'chip', appointment.person === 'mother' ? 'Mamãe' : 'Bebê'), el('span', 'chip', { consultation: 'Consulta', exam: 'Exame', other: 'Outro' }[appointment.kind]));
      card.append(tags);
      if (appointment.location) card.append(el('p', '', 'Local: ' + appointment.location));
      if (appointment.provider) card.append(el('p', '', 'Profissional: ' + appointment.provider));
      if (appointment.notes) card.append(el('p', '', appointment.notes));
      card.append(button('Editar compromisso', 'text-btn', () => openAppointment(appointment)));
      return card;
    }) : [el('p', 'empty-state', selectedDay ? 'Um dia tranquilo. Nenhum compromisso registrado.' : 'Nenhum compromisso neste mês. Que tal adicionar o próximo encontro?')]));
  }
  function openAppointment(appointment = null) {
    if (!canEdit()) return;
    const form = $('#appointmentForm'); form.reset(); clearFormError(form);
    for (const key of ['id', 'title', 'location', 'provider', 'notes']) field(form, key).value = appointment?.[key] || '';
    field(form, 'person').value = appointment?.person || 'mother';
    field(form, 'kind').value = appointment?.kind || 'consultation';
    const today = new Date();
    const baseDate = selectedDay || (calendarMonth.getFullYear() === today.getFullYear() && calendarMonth.getMonth() === today.getMonth() ? dateKey(today) : dateKey(calendarMonth));
    field(form, 'scheduled_at').value = appointment ? toLocalDateTime(appointment.scheduled_at) : baseDate + 'T09:00';
    $('#appointmentDialogTitle').textContent = appointment ? 'Editar compromisso' : 'Novo compromisso';
    $('#deleteAppointmentBtn').hidden = !appointment; $('#appointmentDialog').showModal();
  }
  async function saveAppointment(form) {
    if (!canEdit()) throw new Error('Entre com uma conta autorizada para editar.');
    const values = Object.fromEntries(new FormData(form));
    if (!values.title.trim() || !values.scheduled_at) throw new Error('Informe título, data e horário.');
    const scheduled = new Date(values.scheduled_at);
    if (Number.isNaN(scheduled.getTime())) throw new Error('Informe uma data válida.');
    const payload = {
      title: values.title.trim(), person: values.person, kind: values.kind,
      scheduled_at: scheduled.toISOString(), location: values.location.trim(),
      provider: values.provider.trim(), notes: values.notes.trim()
    };
    const query = sb.from('appointments');
    expect(await (values.id ? query.update(payload).eq('id', values.id) : query.insert(payload)), 'Não foi possível salvar o compromisso.');
    calendarMonth = new Date(scheduled.getFullYear(), scheduled.getMonth(), 1);
    selectedDay = dateKey(scheduled);
    await loadPrivate(authEpoch); $('#appointmentDialog').close(); form.reset(); toast('Compromisso salvo.');
  }
  async function loadPrivate(epoch) {
    if (!editor || !session) return;
    try {
      const [meds, events] = await Promise.all([
        sb.from('medications').select('*').order('active', { ascending: false }).order('name'),
        sb.from('appointments').select('*').order('scheduled_at')
      ]);
      if (epoch !== authEpoch || !editor || !session) return;
      medications = expect(meds, 'Não foi possível carregar os remédios.');
      appointments = expect(events, 'Não foi possível carregar os compromissos.');
      renderMedications(); renderCalendar();
    } catch (error) { if (epoch === authEpoch) toast(error.message, true); }
  }
  function clearPrivate() {
    medications = []; appointments = []; selectedDay = null;
    for (const id of ['#medicationList', '#calendarGrid', '#appointmentList']) $(id).replaceChildren();
    $('#agendaTitle').textContent = 'Compromissos do mês';
    $('#calendarTitle').textContent = '';
    for (const id of ['#itemForm', '#medicationForm', '#appointmentForm', '#updateForm']) $(id).reset();
    document.querySelectorAll('.editor-dialog[open]').forEach((dialog) => dialog.close());
  }
  function updateAccess() {
    document.body.classList.toggle('is-editor', editor);
    $('#authBtn').textContent = session ? 'Sair do modo edição' : 'Entrar para editar';
    tabs.filter((tab) => tab.hasAttribute('data-private')).forEach((tab) => { tab.hidden = !editor; });
    const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
    showTab(active && (!active.hasAttribute('data-private') || editor) ? active : tabs[0]);
    paint();
  }
  sb.auth.onAuthStateChange((event, nextSession) => {
    if (session?.user?.id && nextSession?.user?.id === session.user.id
      && ['TOKEN_REFRESHED', 'SIGNED_IN'].includes(event)) {
      session = nextSession;
      return;
    }
    const epoch = ++authEpoch;
    session = nextSession; editor = false; clearPrivate(); updateAccess(); notice('#setupNotice');
    // Never await another Supabase request inside the synchronous auth callback.
    setTimeout(async () => {
      if (epoch !== authEpoch) return;
      if (session) {
        let permission;
        try { permission = await sb.rpc('is_site_editor'); }
        catch { permission = { error: { code: 'NETWORK_ERROR' } }; }
        if (epoch !== authEpoch || !session) return;
        editor = !permission.error && permission.data === true;
        if (!editor) notice('#setupNotice', permission.error && isSetupError(permission.error)
          ? 'Conclua a configuração dos editores no Supabase para habilitar as novas funções.'
          : 'Esta conta não está autorizada a editar. A visualização pública continua disponível.');
        else if (!schemaReady) notice('#setupNotice', 'Conclua a configuração das novas tabelas no Supabase para editar esta versão.');
        updateAccess();
        if (editor) await loadPrivate(epoch);
      }
      await loadUpdates();
    }, 0);
  });
  $('#authBtn').addEventListener('click', async () => {
    if (session) {
      const result = await sb.auth.signOut();
      if (result.error) toast('Não foi possível sair. Tente novamente.', true); else toast('Você saiu do modo edição.');
    } else $('#loginDialog').showModal();
  });
  $('#cancelLogin').addEventListener('click', () => $('#loginDialog').close());
  $('#loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget, submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true; $('#loginError').hidden = true;
    try {
      const result = await sb.auth.signInWithPassword({ email: field(form, 'email').value.trim(), password: field(form, 'password').value });
      if (result.error) { $('#loginError').textContent = 'Não foi possível entrar. Confira o e-mail e a senha.'; $('#loginError').hidden = false; }
      else { form.reset(); $('#loginDialog').close(); }
    } catch { $('#loginError').textContent = 'Não foi possível conectar. Tente novamente.'; $('#loginError').hidden = false; }
    finally { submit.disabled = false; }
  });
  for (const [formId, action] of [['#itemForm', saveItem], ['#medicationForm', saveMedication], ['#appointmentForm', saveAppointment], ['#updateForm', saveUpdate]]) {
    $(formId).addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      runForm(form, () => action(form));
    });
  }
  document.querySelectorAll('[data-close-dialog]').forEach((node) => node.addEventListener('click', () => node.closest('dialog').close()));
  for (const [buttonId, formId, table, dialogId] of [
    ['#deleteMedicationBtn', '#medicationForm', 'medications', '#medicationDialog'],
    ['#deleteAppointmentBtn', '#appointmentForm', 'appointments', '#appointmentDialog']
  ]) $(buttonId).addEventListener('click', () => {
    if (!canEdit() || !confirm('Excluir este registro?')) return;
    const form = $(formId);
    runForm(form, async () => {
      expect(await sb.from(table).delete().eq('id', field(form, 'id').value), 'Não foi possível excluir o registro.');
      await loadPrivate(authEpoch); $(dialogId).close(); form.reset(); toast('Registro excluído.');
    });
  });
  $('#addItemBtn').addEventListener('click', () => openItem());
  $('#addMedicationBtn').addEventListener('click', () => openMedication());
  $('#addAppointmentBtn').addEventListener('click', () => openAppointment());
  $('#searchItems').addEventListener('input', renderChecklist);
  $('#resetBtn').addEventListener('click', resetList);
  $('#printBtn').addEventListener('click', () => window.print());
  for (const [id, direction] of [['#prevMonth', -1], ['#nextMonth', 1]]) $(id).addEventListener('click', () => {
    if (!editor) return;
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + direction, 1);
    selectedDay = null; renderCalendar();
  });
  $('#todayBtn').addEventListener('click', () => {
    if (!editor) return;
    const today = new Date(); calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    selectedDay = dateKey(today); renderCalendar();
  });
  $('#showMonthBtn').addEventListener('click', () => { if (editor) { selectedDay = null; renderCalendar(); } });
  $('#shareBtn').addEventListener('click', () => {
    const total = progressFor(items, statuses);
    const pending = items.filter((item) => acquiredQuantity(item, statuses.get(item.item_id)) < item.target_quantity).slice(0, 8)
      .map((item) => '• ' + item.name + ': faltam ' + (item.target_quantity - acquiredQuantity(item, statuses.get(item.item_id)))).join('\n');
    const text = '🎣 Enxoval do Miguel\n🐟 ' + total.acquired + ' de ' + total.target + ' unidades reunidas (' + total.percent + '%).\n\nPróximos preparativos:\n'
      + (pending || 'Tudo pronto para a nossa aventura! ♡') + '\n\nLista completa: ' + location.href.split('#')[0];
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !busyItems.size && !document.querySelector('dialog[open]')) {
      loadPublic(); if (editor) loadPrivate(authEpoch);
    }
  });
  renderChecklist();
  showTab(tabs.find((tab) => '#' + tab.dataset.hash === location.hash));
  await Promise.all([loadPublic(), loadUpdates()]);
  document.body.dataset.ready = 'true';
}
