// Small formatting helpers (Maltese wording). Pure.

/** "issa", "5 min ilu", "3 sigħat ilu", "ilbieraħ", "12/3/26" for a time in ms. */
export function ago(ms, now = Date.now()) {
  const d = Math.max(0, now - Number(ms || 0));
  const min = Math.round(d / 60000);
  if (min < 1) return 'issa';
  if (min < 60) return `${min} min ilu`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'siegħa ilu' : `${h} sigħat ilu`;
  const days = Math.round(h / 24);
  if (days === 1) return 'ilbieraħ';
  if (days < 7) return `${days} ijiem ilu`;
  const t = new Date(ms);
  return `${t.getDate()}/${t.getMonth() + 1}/${String(t.getFullYear()).slice(2)}`;
}
