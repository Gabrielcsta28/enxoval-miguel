// Keep the same identifiers as the original checklist, including accents and quantities.
export function slug(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function seedItems(checklist) {
  let position = 0;
  return Object.entries(checklist).flatMap(([category, labels]) => labels.map((label) => {
    const [name, ...parts] = label.split(' — ');
    const hint = parts.join(' — ');
    const quantity = hint.match(/^(?:(?:mínimo|apenas|cerca de)\s+)?(\d+)/i);
    return {
      item_id: slug(category + '-' + label), category, name,
      details: quantity ? hint.replace(/^(?:(?:mínimo|apenas|cerca de)\s+)?\d+(?:\s+a\s+\d+)?\s*/i, '') : hint,
      target_quantity: quantity ? Number(quantity[1]) : 1,
      position: position++, archived: false
    };
  }));
}

export function acquiredQuantity(item, status) {
  // A legacy check represents the complete target, rather than a single unit.
  if (!status) return 0;
  return status.quantity == null
    ? (status.checked ? item.target_quantity : 0)
    : Math.max(0, Number(status.quantity) || 0);
}

export function progressFor(items, statuses) {
  let acquired = 0, target = 0, covered = 0, complete = 0;
  for (const item of items) {
    const quantity = acquiredQuantity(item, statuses.get(item.item_id));
    acquired += quantity;
    target += item.target_quantity;
    covered += Math.min(quantity, item.target_quantity);
    if (quantity >= item.target_quantity) complete++;
  }
  return { acquired, target, complete, total: items.length, percent: target ? Math.round(100 * covered / target) : 0 };
}

export function validateItem(values) {
  const name = String(values.name || '').trim();
  const category = String(values.category || '').trim();
  const details = String(values.details || '').trim();
  const target = Number(values.target_quantity);
  if (!name || name.length > 160) throw new Error('Informe um nome de até 160 caracteres.');
  if (!category || category.length > 160) throw new Error('Informe uma categoria de até 160 caracteres.');
  if (details.length > 500) throw new Error('Use até 500 caracteres nas observações.');
  if (!Number.isInteger(target) || target < 1 || target > 100000) {
    throw new Error('A quantidade desejada deve ser um número inteiro entre 1 e 100.000.');
  }
  return { name, category, details, target_quantity: target };
}

export function dateKey(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

export function monthCells(year, month) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return { key: dateKey(date), day: date.getDate(), inMonth: date.getMonth() === month };
  });
}

export function toLocalDateTime(iso) {
  const date = new Date(iso);
  return dateKey(date) + 'T' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
}

export function isSetupError(error) {
  return ['42P01', '42703', 'PGRST202', 'PGRST204', 'PGRST205'].includes(error?.code);
}
