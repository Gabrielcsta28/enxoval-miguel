import { readFile, writeFile } from 'node:fs/promises';
import { CHECKLIST } from '../js/data.js';
import { seedItems } from '../js/model.js';
const template = await readFile(new URL('../supabase/migration-template.sql', import.meta.url), 'utf8');
const seed = seedItems(CHECKLIST);
const quote = (value) => "'" + String(value).replaceAll("'", "''") + "'";
const rows = seed.map((item) => '(' + [item.item_id, item.category, item.name, item.details].map(quote).join(',')
  + ',' + item.target_quantity + ',' + item.position + ')').join(',\n');
const seedSql = 'insert into public.checklist_items(item_id,category,name,details,target_quantity,position)\nvalues\n'
  + rows + '\non conflict (item_id) do nothing;';
await writeFile(new URL('../supabase/20261206_pescaria.sql', import.meta.url), template.replace('-- SEED_CHECKLIST', seedSql));
console.log('Migração gerada com ' + seed.length + ' itens e identificadores originais.');
