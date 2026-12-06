export function convertOffer(amount, from, to, rates) {
  if (amount === null || amount === undefined || amount === '' || !Number.isFinite(Number(amount))) return null;
  if (from === to || !Number.isFinite(rates?.[from]) || rates[from] <= 0 || !Number.isFinite(rates?.[to]) || rates[to] <= 0) return null;
  return Number(amount) / rates[from] * rates[to];
}
