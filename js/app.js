import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, BUCKET } from './config.js';
import { startApp } from './ui.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
startApp(supabase, BUCKET).catch(() => {
  const notice = document.getElementById('connectionNotice');
  notice.hidden = false;
  notice.textContent = 'Não foi possível abrir o enxoval. Atualize a página para tentar novamente.';
});
