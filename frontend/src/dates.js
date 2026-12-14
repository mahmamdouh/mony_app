export const pad = (n) => String(n).padStart(2, '0');

/** Local YYYY-MM-DD (never UTC, so late-evening events stay on the right day). */
export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const fromKey = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

export const addDays = (d, n) => {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
};

export const eventDay = (ev) => ev.datetime.slice(0, 10);
export const eventTime = (ev) => ev.datetime.slice(11, 16);
